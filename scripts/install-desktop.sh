#!/bin/sh
set -eu
data="${XDG_DATA_HOME:-$HOME/.local/share}"
name=io.github.jrtilak.insta360
bin="$data/$name/insta360-linux"
icon="$data/icons/hicolor/scalable/apps/$name.svg"
install -Dm755 src-tauri/target/release/insta360-linux "$bin"
install -Dm644 public/link.svg "$icon"
mkdir -p "$data/applications"
cat > "$data/applications/$name.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Insta360 Link
Comment=Control your Insta360 Link camera
Exec="$bin"
Icon=$name
Terminal=false
Categories=AudioVideo;Video;
Keywords=webcam;camera;tracking;
StartupWMClass=insta360-linux
DESKTOP
