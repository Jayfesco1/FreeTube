#!/bin/sh
export DISPLAY=:99
Xvfb :99 -screen 0 1920x1080x24 &
sleep 1
openbox &
x11vnc -display :99 -forever -shared -nopw -quiet &
websockify --web /usr/share/novnc 6080 localhost:5900 &
cd /app
exec node_modules/.bin/electron . --no-sandbox --disable-gpu 2>&1
