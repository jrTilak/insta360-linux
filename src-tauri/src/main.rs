mod camera;
use camera::{cameras, open, Change, Device, Format, Preview, Result, Settings};
use std::sync::{Arc, Mutex};
use tauri::{ipc::Response, State};

#[derive(Default)]
struct Session {
    preview: Mutex<Option<(u32, Preview)>>,
    controls: Arc<Mutex<()>>,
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
    let controls = Arc::clone(&state.controls);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = controls.lock().map_err(|_| "Controls unavailable")?;
        let camera = open(&id)?;
        if let Some(ms) = changes.iter().map(Change::settle_ms).max() {
            camera.apply(changes)?;
            // An immediate read can return the previous state. Keep USB waits
            // off both the UI thread and the video frame worker.
            std::thread::sleep(std::time::Duration::from_millis(ms));
        }
        Ok(camera.settings())
    })
    .await
    .map_err(|e| e.to_string())?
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
