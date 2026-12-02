#!/bin/bash
# Desktop (Xvfb + fluxbox), VNC (x11vnc, loopback only) and noVNC (websockify :6080), plus one long-lived Chromium
# that the browse_web tool attaches to over CDP, so a human can log in by hand and the bot reuses that session.
export DISPLAY=:1

# A stopped container keeps its filesystem, so a stale lock from the last run would stop Xvfb from starting.
rm -f /tmp/.X1-lock /tmp/.X11-unix/X1
Xvfb :1 -screen 0 1280x800x24 &
for _ in $(seq 1 50); do [ -S /tmp/.X11-unix/X1 ] && break; sleep 0.2; done

fluxbox &
x11vnc -display :1 -forever -shared -nopw -localhost -rfbport 5900 -quiet &
websockify --web /usr/share/novnc 6080 127.0.0.1:5900 &

CHROME=$(node -e "console.log(require('playwright').chromium.executablePath())")
while true; do
  "$CHROME" --no-sandbox --remote-debugging-port=9222 --user-data-dir=/root/chrome-profile \
    --no-first-run --hide-crash-restore-bubble --window-size=1280,800 --window-position=0,0 about:blank
  sleep 1
done
