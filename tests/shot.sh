# Screenshots of the dashboard with made-up data (?demo), in headless Edge.
#   . tests/shot.sh; shot today "style=painted" 1350,2400; shot eve "style=painted&part=evening#mydata" 1350,2400
# PORT = where `python -m http.server` runs (default 8000), OUT = folder for the pictures (outside this repo).
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
[ -f "$EDGE" ] || EDGE="/c/Program Files/Google/Chrome/Application/chrome.exe"
OUT="${OUT:-$TEMP/dash-shots}"; mkdir -p "$OUT"
shot() {
  "$EDGE" --headless=new --user-data-dir="$OUT/profile" --hide-scrollbars --disable-http-cache --disk-cache-size=1 --use-angle=swiftshader --enable-unsafe-swiftshader \
    --window-size="$3" --virtual-time-budget="${WAIT:-9000}" --screenshot="$OUT/$1.png" \
    "http://127.0.0.1:${PORT:-8000}/?demo&r=$RANDOM&$2" >/dev/null 2>&1
}
