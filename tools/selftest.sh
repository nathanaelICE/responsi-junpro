#!/usr/bin/env bash
# Headless UI self-test.
#   Serves app/ on http://127.0.0.1:8770 (reuses a server already running there), loads
#   index.html?selftest in headless Edge (or Chrome), which runs app/selftest.js: it drives the
#   panels through sheet items A1-A4 and a series RLC, and checks the status line and readouts.
#   Prints the check lines and PASS/FAIL; saves tools/out/selftest.png and selftest-dom.html.
# Usage: bash tools/selftest.sh        (exit code 0 = PASS)
set -u
cd "$(dirname "$0")/.."
ROOT=$(pwd)
OUT="$ROOT/tools/out"
PORT=8770
URL="http://127.0.0.1:$PORT/index.html?selftest=1"
mkdir -p "$OUT"

winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else echo "$1"; fi; }

PY=""
for c in "${USERPROFILE:-}/miniconda3/python.exe" "$HOME/miniconda3/python.exe" python python3; do
  if [ -n "$c" ] && command -v "$c" >/dev/null 2>&1; then PY="$c"; break; fi
done

BROWSER=""
for c in \
  "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
  "/c/Program Files/Microsoft/Edge/Application/msedge.exe" \
  "/c/Program Files/Google/Chrome/Application/chrome.exe" \
  "${LOCALAPPDATA:-/nonexistent}/Google/Chrome/Application/chrome.exe" \
  microsoft-edge msedge google-chrome chromium chromium-browser; do
  if [ -x "$c" ] || command -v "$c" >/dev/null 2>&1; then BROWSER="$c"; break; fi
done
if [ -z "$BROWSER" ]; then echo "SELFTEST FAIL: no Edge or Chrome found"; exit 2; fi

up() { curl -s -f -o /dev/null --noproxy '*' --max-time 3 "http://127.0.0.1:$PORT/index.html"; }
# Only a server this script started is ever stopped; one already running (e.g. the user's) is reused.
SERVER_PID=""
cleanup() { if [ -n "$SERVER_PID" ]; then kill "$SERVER_PID" 2>/dev/null; fi; }
trap cleanup EXIT
if up; then
  echo "server: reusing the one already on port $PORT (left running)"
else
  if [ -z "$PY" ]; then echo "SELFTEST FAIL: no python to serve app/"; exit 2; fi
  "$PY" -m http.server "$PORT" --bind 127.0.0.1 -d "$(winpath "$ROOT/app")" >"$OUT/server.log" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 40); do up && break; sleep 0.25; done
  if ! up; then echo "SELFTEST FAIL: server did not start on port $PORT (see tools/out/server.log)"; exit 2; fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    SERVER_PID=""  # ours exited (port taken meanwhile): someone else serves it, leave that one alone
    echo "server: another server answered on port $PORT; reusing it (left running)"
  else
    echo "server: started for this run (stopped at the end)"
  fi
fi

PROFILE="$OUT/profile"
rm -rf "$PROFILE"
FLAGS=(--headless=new --disable-gpu --no-first-run --no-default-browser-check --disable-extensions
       --user-data-dir="$(winpath "$PROFILE")" --window-size=1600,1350 --hide-scrollbars --virtual-time-budget=15000)

echo "browser: $BROWSER"
timeout 120 "$BROWSER" "${FLAGS[@]}" --dump-dom "$URL" >"$OUT/selftest-dom.html" 2>"$OUT/browser.log"
timeout 120 "$BROWSER" "${FLAGS[@]}" --screenshot="$(winpath "$OUT/selftest.png")" "$URL" >>"$OUT/browser.log" 2>&1

RESULT=$(sed -n '/<pre id="selftest-out"/,/<\/pre>/p' "$OUT/selftest-dom.html" \
  | sed -e 's/<[^>]*>//g' -e 's/&lt;/</g' -e 's/&gt;/>/g' -e 's/&quot;/"/g' -e 's/&amp;/\&/g')
if [ -z "$RESULT" ]; then
  echo "SELFTEST FAIL: no result in the page (see tools/out/selftest-dom.html and browser.log)"
  exit 1
fi
echo "$RESULT"
[ -f "$OUT/selftest.png" ] && echo "screenshot: tools/out/selftest.png"
echo "$RESULT" | grep -q '^SELFTEST PASS' && exit 0
exit 1
