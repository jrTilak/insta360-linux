use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    ffi::c_void,
    fs::{self, File, OpenOptions},
    io,
    os::{fd::AsRawFd, unix::fs::OpenOptionsExt},
    path::Path,
};

pub type Result<T> = std::result::Result<T, String>;

extern "C" {
    fn video_control(fd: i32, id: u32, out: *mut i32) -> i32;
    fn video_menu_item(fd: i32, id: u32, index: u32) -> i32;
    fn video_set(fd: i32, id: u32, value: i32) -> i32;
    fn video_xu(fd: i32, unit: u8, selector: u8, request: u8, size: u16, data: *mut u8) -> i32;
    fn video_size(fd: i32, index: u32, out: *mut u32) -> i32;
    fn video_fps(fd: i32, index: u32, width: u32, height: u32) -> i32;
    fn video_start(fd: i32, width: u32, height: u32, fps: u32, out: *mut *mut c_void) -> i32;
    fn video_read(stream: *mut c_void, buffer: *mut u8, capacity: usize) -> i32;
    fn video_stop(stream: *mut c_void);
}

fn check(code: i32) -> Result<i32> {
    if code < 0 {
        Err(io::Error::from_raw_os_error(-code).to_string())
    } else {
        Ok(code)
    }
}

#[derive(Serialize)]
pub struct Device {
    pub id: String,
    name: String,
    key: String,
}

fn attribute(path: &Path, name: &str) -> String {
    fs::read_to_string(path.join(name))
        .unwrap_or_default()
        .trim()
        .to_owned()
}

fn is_link(vendor: &str, product: &str) -> bool {
    vendor == "2e1a" && product.to_ascii_lowercase().contains("link")
}

pub fn cameras() -> Vec<Device> {
    let mut cameras = Vec::new();
    for entry in fs::read_dir("/sys/class/video4linux")
        .into_iter()
        .flatten()
        .flatten()
    {
        let path = entry.path();
        let usb = path.join("device/..");
        let name = attribute(&usb, "product");
        if attribute(&path, "index") != "0" || !is_link(&attribute(&usb, "idVendor"), &name) {
            continue;
        }
        let serial = attribute(&usb, "serial");
        let key = format!("{}-{}", attribute(&usb, "idProduct"), serial);
        cameras.push(Device {
            id: entry.file_name().to_string_lossy().into_owned(),
            name,
            key,
        });
    }
    cameras.sort_by(|a, b| a.id.cmp(&b.id));
    cameras
}

pub struct Camera(File);

pub fn open(id: &str) -> Result<Camera> {
    if !cameras().iter().any(|camera| camera.id == id) {
        return Err("Insta360 Link disconnected".into());
    }
    OpenOptions::new()
        .read(true)
        .write(true)
        .custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW)
        .open(Path::new("/dev").join(id))
        .map(Camera)
        .map_err(|err| err.to_string())
}

#[derive(Serialize, Deserialize, PartialEq, Clone, Copy, Debug)]
pub struct Format {
    width: u32,
    height: u32,
    fps: u32,
}

#[derive(Serialize, Debug)]
pub struct Control {
    min: i32,
    max: i32,
    step: i32,
    default: i32,
    choices: Vec<i32>,
    value: i32,
}

impl Control {
    fn accepts(&self, value: i32) -> bool {
        (self.choices.is_empty() || self.choices.contains(&value))
            && (self.min..=self.max).contains(&value)
            && (i64::from(value) - i64::from(self.min)) % i64::from(self.step) == 0
    }
}

// Only expose the V4L2 controls used by the application.
const USER: u32 = 0x00980900;
const CAM: u32 = 0x009a0900;
const CONTROLS: &[(&str, u32)] = &[
    ("brightness", USER),
    ("contrast", USER + 1),
    ("saturation", USER + 2),
    ("whiteAuto", USER + 12),
    ("gainAuto", USER + 18),
    ("gain", USER + 19),
    ("flicker", USER + 24),
    ("temperature", USER + 26),
    ("sharpness", USER + 27),
    ("backlight", USER + 28),
    ("exposureAuto", CAM + 1),
    ("exposure", CAM + 2),
    ("pan", CAM + 8),
    ("tilt", CAM + 9),
    ("focus", CAM + 10),
    ("focusAuto", CAM + 12),
    ("zoom", CAM + 13),
];

#[derive(Serialize)]
pub struct Settings {
    controls: BTreeMap<&'static str, Control>,
    mode: Option<u8>,
    framing: Option<u8>,
    target: Option<u8>,
    reset: bool,
}

#[derive(Deserialize)]
pub struct Change {
    name: String,
    value: i32,
}

fn mode_bytes(value: i32) -> Result<[u8; 2]> {
    match value {
        0 => Ok([0, 0]),
        1 => Ok([1, 0]),
        4 => Ok([4, 1]),
        5 => Ok([5, 3]),
        6 => Ok([6, 16]),
        _ => Err("Unsupported mode".into()),
    }
}

impl Camera {
    fn fd(&self) -> i32 {
        self.0.as_raw_fd()
    }

    pub fn formats(&self) -> Vec<Format> {
        let mut formats = vec![];
        for i in 0..64 {
            let mut size = [0; 2];
            if unsafe { video_size(self.fd(), i, size.as_mut_ptr()) } < 0 {
                break;
            }
            let [width, height] = size;
            for j in 0..64 {
                let fps = unsafe { video_fps(self.fd(), j, width, height) };
                if fps <= 0 {
                    break;
                }
                formats.push(Format {
                    width,
                    height,
                    fps: fps as u32,
                });
            }
        }
        formats
    }

    fn control(&self, id: u32) -> Result<Control> {
        let mut out = [0; 5];
        check(unsafe { video_control(self.fd(), id, out.as_mut_ptr()) })?;
        let [min, max, step, default, value] = out;
        // Query menu entries individually. UVC menus often have holes.
        let mut choices = Vec::new();
        if id == USER + 24 || id == CAM + 1 {
            for item in 0..=3 {
                if unsafe { video_menu_item(self.fd(), id, item) } == 0 {
                    choices.push(item as i32)
                }
            }
            if choices.is_empty() {
                return Err("No available menu choices".into());
            }
        }
        Ok(Control {
            choices,
            min,
            max,
            step: step.max(1),
            default,
            value,
        })
    }

    fn xu(&self, unit: u8, selector: u8, request: u8, buf: &mut [u8]) -> Result<()> {
        check(unsafe {
            video_xu(
                self.fd(),
                unit,
                selector,
                request,
                buf.len() as u16,
                buf.as_mut_ptr(),
            )
        })?;
        Ok(())
    }

    fn length(&self, unit: u8, selector: u8) -> Result<usize> {
        let mut len = [0; 2];
        self.xu(unit, selector, 0x85, &mut len)?;
        match u16::from_le_bytes(len) {
            n @ 1..=1024 => Ok(n as usize),
            _ => Err("Unsupported camera control length".into()),
        }
    }

    fn read(&self, unit: u8, selector: u8) -> Result<Vec<u8>> {
        let mut buf = vec![0; self.length(unit, selector)?];
        self.xu(unit, selector, 0x81, &mut buf)?;
        Ok(buf)
    }

    fn write(&self, selector: u8, bytes: &[u8]) -> Result<()> {
        let mut buf = vec![0; self.length(9, selector)?];
        if buf.len() < bytes.len() {
            return Err("Unsupported camera control".into());
        }
        buf[..bytes.len()].copy_from_slice(bytes);
        self.xu(9, selector, 1, &mut buf)
    }

    pub fn settings(&self) -> Settings {
        Settings {
            controls: CONTROLS
                .iter()
                .filter_map(|&(name, id)| self.control(id).ok().map(|ctrl| (name, ctrl)))
                .collect(),
            mode: self.read(9, 2).ok().map(|b| b[0]),
            framing: self.read(9, 19).ok().map(|b| b[0]),
            target: self.read(10, 1).ok().and_then(|b| b.get(4).copied()),
            reset: self.length(9, 14).is_ok(),
        }
    }

    pub fn apply(&self, change: Change) -> Result<()> {
        let v = change.value;
        match change.name.as_str() {
            "mode" => self.write(2, &mode_bytes(v)?),
            "framing" if (1..=3).contains(&v) => self.write(19, &[v as u8]),
            "target" if (0..=1).contains(&v) => {
                let mut buf = self.read(10, 1)?;
                *buf.get_mut(4).ok_or("Group tracking unavailable")? = v as u8;
                self.xu(10, 1, 1, &mut buf)
            }
            "reset" => self.write(14, &[1]),
            name => {
                let (_, id) = CONTROLS
                    .iter()
                    .find(|(key, _)| *key == name)
                    .ok_or("Unsupported control")?;
                if !self.control(*id)?.accepts(v) {
                    return Err(format!("Invalid {name} value"));
                }
                check(unsafe { video_set(self.fd(), *id, v) })?;
                Ok(())
            }
        }
    }
}

pub struct Preview {
    _camera: Camera,
    stream: *mut c_void,
    buffer: Vec<u8>,
}

// The stream is exclusively owned, only used while holding the preview mutex,
// and closed before the associated file descriptor is dropped.
unsafe impl Send for Preview {}

impl Preview {
    pub fn start(camera: Camera, format: Format) -> Result<Self> {
        if !camera.formats().contains(&format) {
            return Err("Preview format unavailable".into());
        }
        let mut stream = std::ptr::null_mut();
        check(unsafe {
            video_start(
                camera.fd(),
                format.width,
                format.height,
                format.fps,
                &mut stream,
            )
        })?;
        Ok(Self {
            _camera: camera,
            stream,
            buffer: vec![0; 16 * 1024 * 1024],
        })
    }
    pub fn next(&mut self) -> Result<Vec<u8>> {
        let size =
            check(unsafe { video_read(self.stream, self.buffer.as_mut_ptr(), self.buffer.len()) })?;
        Ok(self.buffer[..size as usize].to_vec())
    }
}
impl Drop for Preview {
    fn drop(&mut self) {
        unsafe { video_stop(self.stream) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_link_cameras() {
        assert!(is_link("2e1a", "Insta360 Link 2"));
        assert!(!is_link("0408", "ACER HD User Facing"));
        assert!(!is_link("2e1a", "Insta360 X4"));
        assert!(open("../video2").is_err());
    }
    #[test]
    fn mode_protocol() {
        for (id, bytes) in [
            (0, [0, 0]),
            (1, [1, 0]),
            (4, [4, 1]),
            (5, [5, 3]),
            (6, [6, 16]),
        ] {
            assert_eq!(mode_bytes(id).unwrap(), bytes);
        }
        assert!(mode_bytes(3).is_err());
    }
    #[test]
    fn validates_hardware_range_and_step() {
        let pan = Control {
            choices: vec![],
            min: -3600,
            max: 3600,
            step: 3600,
            default: 0,
            value: 0,
        };
        assert!(pan.accepts(-3600) && pan.accepts(0) && pan.accepts(3600));
        assert!(!pan.accepts(100) && !pan.accepts(7200));
    }
}
