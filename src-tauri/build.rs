fn main() {
    println!("cargo:rerun-if-changed=src/video.c");
    cc::Build::new().file("src/video.c").compile("video");
    tauri_build::build()
}
