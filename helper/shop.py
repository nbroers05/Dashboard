"""Vinted shop back end inside the dashboard helper (since dashboard 1.17.0; replaces the separate Vinted Shop app).

The shop's data stays where Claude's /vinted runs write it: vinted-assistant/shop/*.json (next to this repo, found
with a relative path, or VINTED_DIR). Nothing from the shop is ever written into this repo.

  dashboard on this PC  -> helper /shop/state and /shop/<action> (instant)
  dashboard elsewhere,  -> Supabase rows `_vinted.cmd.<id>` = {type, ...}; this module handles them with act()
  Vinted phone app         exactly like a click, then deletes them. Types: note, pause, price, todo, model, run,
                           expense, newitem.
  PC -> other devices   -> one row `_vinted.state` in dashboard_settings, pushed on every change and at least every
                           2 minutes (the "PC online" heartbeat).
  photos                -> the phone uploads to the private storage bucket `vinted-inbox` at <user id>/<folder>/<file>;
                           a `newitem` command downloads them into vinted-assistant/inbox/<folder>/ and deletes them online.

Supabase login works like the dashboard (sync.js): password = PBKDF2-SHA256(passphrase, "dashboard-supabase-v1:<url>",
600,000 rounds). Only that derived password is stored, encrypted with Windows DPAPI, in %LOCALAPPDATA%\\VintedShopApp
(the same folder the old app used, so the existing link and the shop's API key keep working).
"""
import base64
import ctypes
import ctypes.wintypes as wt
import hashlib
import json
import os
import re
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent                    # dashboard/helper
ROOT = Path(os.environ.get("VINTED_DIR") or HERE.parent.parent / "vinted-assistant").resolve()
SHOP = ROOT / "shop"
SCRIPTS = ROOT / "app"                                    # run.ps1, runcheck.py, relist.py stay there
PROJECT = ROOT.parent                                     # folder Claude runs in
DATA = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "VintedShopApp"
KEY_FILE = DATA / "api-key.txt"
PW_FILE = DATA / "sync.bin"
MODELS = ("auto", "haiku", "sonnet")
LOCK = threading.RLock()
OLD_APP_PORT = 8771                                       # the retired Vinted Shop app; never sync twice


def available():
    return SHOP.is_dir()


def now():
    return datetime.now().isoformat(timespec="seconds")


# ---------- files ----------
def read_json(name, default):
    try:
        return json.loads((SHOP / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(name, data):
    path = SHOP / name
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def read_activity():
    out = []
    try:
        for line in (SHOP / "activity.jsonl").read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except ValueError:
                    pass
    except OSError:
        pass
    return out


def log(type_, text, why="", who="noah", **extra):
    entry = {"t": now(), "type": type_, "who": who, "text": text, "why": why, **extra}
    with open(SHOP / "activity.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")


def key_ok():
    """Runs must bill the shop's own API key; never fall back to Noah's Claude plan."""
    try:
        return KEY_FILE.read_text(encoding="utf-8").strip().startswith("sk-ant-")
    except OSError:
        return False


def save_key(key):
    key = str(key or "").strip()
    if not re.fullmatch(r"sk-ant-[A-Za-z0-9_\-]{20,300}", key):
        return "That doesn't look like an Anthropic API key (it starts with sk-ant-)."
    DATA.mkdir(parents=True, exist_ok=True)
    KEY_FILE.write_text(key + "\n", encoding="utf-8")
    log("control", "Saved a new API key for shop runs")
    return None


def inbox_folders():
    inbox = ROOT / "inbox"
    return sorted(p.name for p in inbox.iterdir() if p.is_dir() and not p.name.startswith("_")) if inbox.exists() else []


def state():
    with LOCK:
        return {
            "now": now(),
            "activity": read_activity()[-300:],
            "items": read_json("items.json", []),
            "expenses": read_json("expenses.json", []),
            "todos": read_json("todos.json", []),
            "control": read_json("control.json", {}),
            "apiKeyOk": key_ok(),
            "inbox": inbox_folders(),
            "sync": status(),
            "local": True,
        }


def photo(rel):
    """Cover photo from inbox/ready/done: returns (content type, bytes) or None."""
    target = (ROOT / Path(*[p for p in rel.split("/") if p])).resolve()
    if ROOT in target.parents and target.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp") and target.is_file():
        return ("image/png" if target.suffix.lower() == ".png" else "image/jpeg"), target.read_bytes()
    return None


def start_run(model, remote=False):
    """A shop run in a terminal (run.ps1), billed to the shop's API key. remote = nobody at the PC."""
    ps = ["powershell", "-NoExit", "-ExecutionPolicy", "Bypass", "-File", str(SCRIPTS / "run.ps1"), "-Model", model]
    if remote:
        ps.append("-Remote")
    try:
        subprocess.Popen(["wt", "-w", "new", "--title", "Vinted shop run", "-d", str(PROJECT), *ps],
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError:
        subprocess.Popen(["cmd", "/c", "start", "Vinted shop run", *ps], cwd=str(PROJECT))


def open_link(url):
    """Open a Vinted link in Noah's normal Chrome profile (where he's logged in)."""
    if not (isinstance(url, str) and url.startswith("https://www.vinted.nl/")):
        return 400, {"error": "only vinted.nl links"}
    for exe in (Path(os.environ.get("PROGRAMFILES", r"C:\Program Files")) / "Google/Chrome/Application/chrome.exe",
                Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")) / "Google/Chrome/Application/chrome.exe",
                Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe"):
        if exe.is_file():
            subprocess.Popen([str(exe), "--profile-directory=Default", url])
            return 200, {"ok": True}
    os.startfile(url)
    return 200, {"ok": True}


# ---------- actions (dashboard on this PC, other devices and the phone app all end up here) ----------
SOURCES = {"phone": " (from phone)", "dashboard": " (from the dashboard, away from the PC)"}


def act(name, body, via="pc"):
    """One action. name = pause, note, price, todo, expense, model, run. Returns (http code, response)."""
    tag = SOURCES.get(via, "")
    remote = via != "pc"
    with LOCK:
        ctl = read_json("control.json", {})
        ctl.setdefault("notes", [])
        ctl.setdefault("priceChanges", [])

        if name == "pause":
            ctl["paused"] = bool(body.get("paused"))
            ctl["pausedAt"] = now() if ctl["paused"] else None
            write_json("control.json", ctl)
            log("control", ("Paused the shop" if ctl["paused"] else "Reopened the shop") + tag,
                "Claude won't act on Vinted until it's reopened." if ctl["paused"] else "")
            return 200, {"ok": True}

        if name == "note":
            text = str(body.get("text", "")).strip()[:2000]
            if not text:
                return 400, {"error": "Write a note first."}
            ctl["notes"].append({"id": uuid.uuid4().hex[:8], "t": now(), "text": text, "read": False})
            write_json("control.json", ctl)
            log("note", "Left Claude a note" + tag, text)
            return 200, {"ok": True}

        if name == "price":
            items = read_json("items.json", [])
            item = next((i for i in items if i.get("id") == body.get("item")), None)
            try:
                to = round(float(body.get("to")), 2)
            except (TypeError, ValueError):
                return 400, {"error": "Enter a price."}
            if not item or to <= 0:
                return 400, {"error": "Unknown item or price."}
            ctl["priceChanges"] = [p for p in ctl["priceChanges"] if p.get("applied") or p.get("item") != item["id"]]
            ctl["priceChanges"].append({"id": uuid.uuid4().hex[:8], "item": item["id"], "title": item.get("title"),
                                        "from": item.get("price"), "to": to, "t": now(), "applied": False})
            write_json("control.json", ctl)
            log("price", f"Asked for {item.get('title')} at €{to:g}" + tag, "Claude applies it on the next run.", item=item["id"])
            return 200, {"ok": True}

        if name == "todo":
            todos = read_json("todos.json", [])
            todo = next((t for t in todos if t.get("id") == body.get("id")), None)
            if not todo:
                return 404, {"error": "That to-do is gone."}
            if "decision" in body:
                todo["decision"] = "approved" if body["decision"] == "approved" else "rejected"
                todo["done"] = True
                log("buy", f"{todo['decision'].capitalize()}: {todo.get('text')}" + tag,
                    "Claude confirms the total with you at the PC before paying." if todo["decision"] == "approved" else "")
            else:
                todo["done"] = bool(body.get("done", True))
                if todo["done"]:
                    todo["doneAt"] = now()
                    log("ship" if todo.get("kind") == "ship" else "control", f"Done: {todo.get('text')}" + tag)
                    if todo.get("kind") == "ship" and todo.get("item"):
                        items = read_json("items.json", [])
                        for i in items:
                            if i.get("id") == todo["item"] and i.get("status") == "sold":
                                i["status"] = "shipped"
                                i["shipped"] = now()
                        write_json("items.json", items)
            write_json("todos.json", todos)
            return 200, {"ok": True}

        if name == "expense":
            expenses = read_json("expenses.json", [])
            for e in expenses:
                e.setdefault("id", uuid.uuid4().hex[:8])
            if body.get("remove"):
                gone = next((e for e in expenses if e["id"] == body["remove"]), None)
                if not gone:
                    return 404, {"error": "That cost is gone."}
                expenses.remove(gone)
                write_json("expenses.json", expenses)
                log("control", f"Removed cost: {gone.get('what')} €{float(gone.get('amount', 0)):g}" + tag)
                return 200, {"ok": True}
            what = str(body.get("what", "")).strip()[:200]
            try:
                amount = float(body.get("amount"))
            except (TypeError, ValueError):
                return 400, {"error": "Enter an amount."}
            if not what or amount <= 0:
                return 400, {"error": "Enter what it was and an amount above €0."}
            if body.get("vat"):
                amount *= 1.21
                what += " (incl. 21% VAT)"
            date = str(body.get("date") or now()[:10])[:10]
            expenses.append({"id": uuid.uuid4().hex[:8], "date": date, "what": what, "amount": round(amount, 2)})
            write_json("expenses.json", expenses)
            log("control", f"Added cost: {what} €{round(amount, 2):g}" + tag)
            return 200, {"ok": True}

        if name == "model":
            if body.get("model") not in MODELS:
                return 400, {"error": "Unknown model."}
            ctl["runModel"] = body["model"]
            write_json("control.json", ctl)
            log("control", f"Runs now use {body['model']}" + tag)
            return 200, {"ok": True}

        if name == "run":
            if ctl.get("paused"):
                return 409, {"error": "The shop is paused. Reopen it first."}
            if not key_ok():
                return 409, {"error": "Add the shop's API key first (Shop › Control)."}
            model = ctl.get("runModel") if ctl.get("runModel") in MODELS else "auto"
            start_run(model, remote=remote)
            log("control", "Started a shop run" + tag,
                f"Model {model}, billed to the shop's API key." + (" Nobody at the PC: no purchases this run." if remote else ""))
            return 200, {"ok": True}

    return 404, {"error": "unknown action"}


# ---------- Supabase sync ----------
def _config():
    """Supabase url, key and email from the dashboard's public config.js (one place for them)."""
    text = (HERE.parent / "config.js").read_text(encoding="utf-8")
    block = text[text.index("supabase:"):]
    get = lambda k: re.search(k + r"\s*:\s*'([^']+)'", block).group(1)
    return get("url"), get("anonKey"), get("email")


URL, KEY, EMAIL = _config()
BUCKET = "vinted-inbox"
STATE_KEY = "_vinted.state"
CMD_PREFIX = "_vinted.cmd."
POLL = 20          # seconds between command checks
HEARTBEAT = 120    # push state at least this often
ITEM_FIELDS = ("id", "title", "status", "price", "soldPrice", "cost", "views", "likes", "url", "listed", "sold",
               "shipped", "brand", "size", "relist")
TYPES = ("note", "pause", "price", "todo", "model", "run", "expense")

_lock = threading.Lock()
_wake = threading.Event()
_s = {"access": None, "expires": 0, "uid": None, "last": "", "lastPush": 0, "error": None, "ok": None, "started": False}


class _Blob(ctypes.Structure):
    _fields_ = [("cbData", wt.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]


def _dpapi(data: bytes, protect: bool) -> bytes:
    src = _Blob(len(data), ctypes.cast(ctypes.create_string_buffer(data, len(data)), ctypes.POINTER(ctypes.c_char)))
    out = _Blob()
    fn = ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
    if not fn(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out)):
        raise OSError("DPAPI failed")
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out.pbData)


def _pw():
    try:
        return _dpapi(PW_FILE.read_bytes(), False).decode()
    except OSError:
        return None


def _call(method, path, body=None, headers=None, raw=False):
    h = {"apikey": KEY, **(headers or {})}
    data = None
    if body is not None:
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode("utf-8")
        h.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(URL + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            out = r.read()
            return r.status, (out if raw else (json.loads(out) if out else None))
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def _login(pw):
    code, j = _call("POST", "/auth/v1/token?grant_type=password", {"email": EMAIL, "password": pw})
    if code != 200:
        return "That passphrase is wrong." if code == 400 else f"Logging in failed (error {code})."
    _s.update(access=j["access_token"], expires=time.time() + j["expires_in"] - 60, uid=j["user"]["id"])
    return None


def _auth():
    if _s["access"] and time.time() < _s["expires"]:
        return {"Authorization": "Bearer " + _s["access"]}
    pw = _pw()
    if not pw:
        raise PermissionError("not linked")
    err = _login(pw)
    if err:
        raise PermissionError(err)
    return {"Authorization": "Bearer " + _s["access"]}


def _rest(method, path, body=None, prefer=None):
    h = _auth()
    if prefer:
        h["Prefer"] = prefer
    code, j = _call(method, "/rest/v1/" + path, body, h)
    if code == 401:
        _s["access"] = None
        h.update(_auth())
        code, j = _call(method, "/rest/v1/" + path, body, h)
    if not 200 <= code < 300:
        raise IOError(f"Supabase error {code}: {str(j)[:200]}")
    return j


def link(passphrase):
    if not str(passphrase or "").strip():
        return "Enter your dashboard passphrase."
    bits = hashlib.pbkdf2_hmac("sha256", passphrase.encode(), f"dashboard-supabase-v1:{URL}".encode(), 600000, 32)
    pw = base64.b64encode(bits).decode().rstrip("=")
    try:
        err = _login(pw)
    except OSError:
        return "No connection to Supabase."
    if err:
        return err
    DATA.mkdir(parents=True, exist_ok=True)
    PW_FILE.write_bytes(_dpapi(pw.encode(), True))
    log("control", "Linked the shop sync", "The PC now shares the shop with the phone app and the dashboard elsewhere.")
    _s["last"] = ""
    poke()
    return None


def unlink():
    try:
        PW_FILE.unlink()
    except OSError:
        pass
    _s.update(access=None, expires=0, ok=None, error=None)
    log("control", "Unlinked the shop sync")


def status():
    return {"linked": PW_FILE.exists(), "ok": _s["ok"], "error": _s["error"],
            "lastPush": datetime.fromtimestamp(_s["lastPush"]).isoformat(timespec="seconds") if _s["lastPush"] else None}


def poke():
    _wake.set()


def _payload():
    with LOCK:
        ctl = read_json("control.json", {})
        items = [{k: i.get(k) for k in ITEM_FIELDS if i.get(k) is not None} for i in read_json("items.json", [])]
        todos = read_json("todos.json", [])
        todos = [t for t in todos if not t.get("done")] + [t for t in todos if t.get("done")][-10:]
        p = {
            "version": "dashboard",
            "control": {k: ctl.get(k) for k in ("paused", "pausedAt", "lastRun", "runModel", "statsAt")}
                       | {"notes": ctl.get("notes", [])[-10:], "priceChanges": [x for x in ctl.get("priceChanges", []) if not x.get("applied")]},
            "items": items, "todos": todos, "expenses": read_json("expenses.json", []),
            "activity": read_activity()[-60:], "inbox": inbox_folders(), "apiKeyOk": key_ok(),
        }
    body = json.dumps(p, ensure_ascii=False)
    while len(body.encode()) > 60000 and p["activity"]:      # the row limit is 64 KB
        p["activity"] = p["activity"][len(p["activity"]) // 2:]
        body = json.dumps(p, ensure_ascii=False)
    return p, body


def _push(force=False):
    p, body = _payload()
    if not force and body == _s["last"] and time.time() - _s["lastPush"] < HEARTBEAT:
        return
    p["at"] = datetime.now().astimezone().isoformat(timespec="seconds")
    _rest("POST", "dashboard_settings?on_conflict=user_id,key", [{"key": STATE_KEY, "value": p}],
          "resolution=merge-duplicates,return=minimal")
    _s["last"], _s["lastPush"] = body, time.time()


def _newitem(cmd):
    folder = re.sub(r"[^a-z0-9-]", "", str(cmd.get("folder", "")).lower())[:60]
    files = [f for f in cmd.get("files", []) if re.fullmatch(r"\d{1,2}\.jpg", str(f))]
    if not folder or not files:
        return "bad item"
    dest = ROOT / "inbox" / folder
    dest.mkdir(parents=True, exist_ok=True)
    paths = []
    for f in files:
        path = f"{_s['uid']}/{folder}/{f}"
        code, data = _call("GET", f"/storage/v1/object/authenticated/{BUCKET}/{urllib.parse.quote(path)}", headers=_auth(), raw=True)
        if code != 200:
            raise IOError(f"photo {f}: error {code}")
        (dest / f).write_bytes(data)
        paths.append(path)
    notes = [f"Soort: {cmd['kind']}" if cmd.get("kind") else "", f"Maat: {cmd['size']}" if cmd.get("size") else "",
             f"Minimumprijs: €{cmd['minPrice']}" if cmd.get("minPrice") else "",
             "Foto's: " + ", ".join(f"{i + 1} {s}" for i, s in enumerate(cmd.get("shots", []))) if cmd.get("shots") else "",
             str(cmd.get("notes", "")).strip()]
    notes = "\n".join(n for n in notes if n)
    if notes:
        (dest / "notes.txt").write_text(notes + "\n", encoding="utf-8")
    _call("DELETE", f"/storage/v1/object/{BUCKET}", {"prefixes": paths}, _auth())
    log("photo", f"Received {len(files)} photos from the phone: {folder}", notes.replace("\n", " · "), item=folder)
    return None


def _commands():
    rows = _rest("GET", "dashboard_settings?select=key,value&key=like." + urllib.parse.quote(CMD_PREFIX + "*") + "&order=key")
    for row in rows or []:
        cmd = row.get("value") or {}
        try:
            if cmd.get("type") == "newitem":
                err = _newitem(cmd)
            elif cmd.get("type") in TYPES:
                code, res = act(cmd["type"], cmd, via="dashboard" if cmd.get("via") == "dashboard" else "phone")
                err = None if code == 200 else res.get("error", "failed")
            else:
                err = "unknown command"
            if err:
                log("control", f"Couldn't do a remote command ({cmd.get('type')})", err)
        except IOError as e:
            _s["error"] = str(e)
            continue     # keep the row; try again next round
        _rest("DELETE", "dashboard_settings?key=eq." + urllib.parse.quote(row["key"]))
        _s["last"] = ""  # something changed: push now


def _old_app_running():
    try:
        with socket.create_connection(("127.0.0.1", OLD_APP_PORT), timeout=0.5):
            return True
    except OSError:
        return False


def _loop():
    while True:
        try:
            if _old_app_running():
                _s.update(ok=None, error="The old Vinted Shop app is still running; it syncs instead.")
            elif PW_FILE.exists():
                _commands()
                _push()
                _s.update(ok=True, error=None)
            else:
                _s.update(ok=None, error=None)
        except PermissionError as e:
            _s.update(ok=False, error=str(e))
        except Exception as e:   # no internet etc.: try again later
            _s.update(ok=False, error=f"{type(e).__name__}: {e}"[:200])
        _wake.wait(POLL)
        _wake.clear()


def start():
    with _lock:
        if not _s["started"] and available():
            _s["started"] = True
            threading.Thread(target=_loop, daemon=True).start()
