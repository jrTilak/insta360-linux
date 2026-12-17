mod camera;
use camera::{cameras, open, Change, Device, Format, Preview, Result, Settings};
use std::sync::Mutex;
use tauri::{ipc::Response, State};

#[derive(Default)]
struct Session {
    preview: Mutex<Option<(u32, Preview)>>,
    controls: Mutex<()>,
}

#[tauri::command]
async fn devices() -> Vec<Device> {
    cameras()
}

#[tauri::command]
async fn formats(id: String) -> Result<Vec<Format>> {
    Ok(open(&id)?.formats())
}

#[tauri::command]
async fn settings(id: String, changes: Vec<Change>, state: State<'_, Session>) -> Result<Settings> {
    let _guard = state.controls.lock().map_err(|_| "Controls unavailable")?;
    let camera = open(&id)?;
    for change in changes {
        camera.apply(change)?;
    }
    Ok(camera.settings())
}

#[tauri::command]
async fn start(id: String, format: Format, token: u32, state: State<'_, Session>) -> Result<()> {
    let mut stream = state.preview.lock().map_err(|_| "Preview unavailable")?;
    *stream = None;
    *stream = Some((token, Preview::start(open(&id)?, format)?));
    Ok(())
}

#[tauri::command]
async fn frame(token: u32, state: State<'_, Session>) -> Result<Response> {
    let mut stream = state.preview.lock().map_err(|_| "Preview unavailable")?;
    match stream.as_mut() {
        Some((current, preview)) if *current == token => Ok(Response::new(preview.next()?)),
        _ => Err("Preview closed".into()),
    }
}

#[tauri::command]
async fn stop(token: Option<u32>, state: State<'_, Session>) -> Result<()> {
    let mut stream = state.preview.lock().map_err(|_| "Preview unavailable")?;
    if token.is_none() || stream.as_ref().map(|(t, _)| *t) == token {
        *stream = None;
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(Session::default())
        .invoke_handler(tauri::generate_handler![
            devices, formats, settings, start, frame, stop
        ])
        .run(tauri::generate_context!())
        .expect("Could not launch Insta360 Link");
}
