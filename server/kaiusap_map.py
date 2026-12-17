#!/usr/bin/env python3
"""Local server for the kaiusap session map.

Reads kaiusap only through `kaiusap who --json`, `kaiusap sessions --json` and
`kaiusap messages --preview [--since <time>] --json`, never through ~/.kaiusap/;
`--preview` adds the start of each body without marking it read. Runs nothing
else of kaiusap: no read, send, reply, iam, release, moot or pause.

Serves the page on 127.0.0.1 and pushes state to it over Server-Sent Events.
Polls only while at least one page is connected.

Three actions besides reading. POST /api/focus brings a session's terminal
window to the front (focus.py: Ghostty or Terminal.app, on macOS), for a
session kaiusap reports in an attached tmux session, or outside tmux in a
titled Ghostty split; given one of the session's surfaces, to that one (its
tmux session, its Terminal tab or Ghostty split, or its app); asked for the
app a session nothing has open in can be reopened in, to that app, on the
session (kaiusap's open_in_app). On Windows only the app works: the Claude
app opened through its claude:// link to the session. It never touches
kaiusap, and changes nothing in tmux: it only lists clients. POST /api/layout saves where the map's sessions sit
and which are pinned, one layout for desktops and one for phones, in
layouts.json in the server's state folder; pin changes go on to the other
open maps with the same layout. POST /api/settings/waves saves the ocean
waves' tuning sliders to settings.toml in the config folder, and only when
that file says `tuning = true`. None touches kaiusap.

Installed, it's the `kaiusap-map` command, with web/ beside this file; in the
repo it runs as `python3 server/kaiusap_map.py`, with web/ one folder up.
"""

__version__ = "0.6.0"

import argparse
import contextlib
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import tomllib
import webbrowser
from collections import deque
from datetime import datetime, timezone
from decimal import Decimal
from http import HTTPStatus
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote

try:
    from . import focus  # installed: beside this file in the kaiusap_map package
except ImportError:
    import focus  # in the repo: `python3 server/kaiusap_map.py` puts server/ on the path

HERE = Path(__file__).resolve().parent
INSTALLED = (HERE / "web").is_dir()
WEB_DIR = HERE / "web" if INSTALLED else HERE.parent / "web"


def build_commit():
    """The commit this copy of the map is: {"commit": short hash, "modified": bool}, or None when unknown. An
    installed copy carries it in _commit.txt, written when it was built (hatch_build.py); a clone asks git."""
    stamp = HERE / "_commit.txt"
    if stamp.is_file():
        h, _, mod = stamp.read_text(encoding="utf-8").strip().partition(" ")
        return {"commit": h, "modified": mod == "modified"} if re.fullmatch(r"[0-9a-f]{7,40}", h) else None
    if not (HERE.parent / ".git").exists():
        return None
    try:
        run = lambda *a: subprocess.run(["git", "-C", str(HERE.parent), *a], capture_output=True, text=True, timeout=5)
        h = run("rev-parse", "--short=7", "HEAD").stdout.strip()
        if not re.fullmatch(r"[0-9a-f]{7,40}", h):
            return None
        return {"commit": h, "modified": bool(run("status", "--porcelain", "--untracked-files=no").stdout.strip())}
    except (OSError, subprocess.SubprocessError):
        return None


BUILD = build_commit()  # once, at start: a release restarts the server
# Files under web/ are served by extension; anything else is 404.
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
    ".png": "image/png",
}

# The only kaiusap invocations this server may make. All are read-only and act
# as no handle; `messages --preview --since <time> --json` is
# the one form with a value, checked by allowed(). `--preview`
# adds the first two lines or 256 characters of each body and marks nothing read.
ALLOWED = {("who", "--json"), ("sessions", "--json"), ("messages", "--preview", "--json"),
           ("version", "--json")}
# The oldest kaiusap release with every field the map reads. A field added later
# arrives in a minor release (kaiusap adds JSON fields under schema 1), and
# this becomes that release. A fix the map relies on raises it too: 0.5.2 stopped
# reporting a pane a session only inherited TMUX_PANE from, which Show in terminal
# and the attach command would otherwise open. 0.7.0 added surfaces, which the
# panel, the right-click menu and Show in each read.
KAIUSAP_MIN = (0, 7, 0)
SEMVER = re.compile(r"^(\d+)\.(\d+)\.(\d+)")
ISO_TIME = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z\Z")
FULL_REFRESH = 300  # seconds between full `messages` listings
KAIUSAP_VERSION_EVERY = 60  # seconds between `version` checks, so an upgrade shows without a restart
KAIUSAP_TIMEOUT = 15
HEARTBEAT = 15


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def allowed(args):
    if args in ALLOWED:
        return True
    return (len(args) == 5 and args[:3] == ("messages", "--preview", "--since")
            and bool(ISO_TIME.match(args[3])) and args[4] == "--json")


def run_kaiusap(exe, *args):
    if not allowed(tuple(args)):
        raise RuntimeError(f"refusing to run kaiusap {' '.join(args)}")
    try:
        p = subprocess.run([exe, *args], capture_output=True, text=True,
                           timeout=KAIUSAP_TIMEOUT, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        raise RuntimeError(f"kaiusap {args[0]} took longer than {KAIUSAP_TIMEOUT} s")
    try:
        data = json.loads(p.stdout)
    except json.JSONDecodeError:
        err = (p.stderr or p.stdout).strip().splitlines()
        raise RuntimeError(f"kaiusap {args[0]} exited {p.returncode}: {err[-1] if err else 'no output'}")
    if "error" in data:
        raise RuntimeError(f"kaiusap {args[0]}: {data['error']}")
    return data


_roots = {}


def repo_root(cwd):
    """The git repository root holding cwd, else cwd itself. Cached."""
    if not cwd:
        return None
    if cwd not in _roots:
        root = cwd
        if os.path.isdir(cwd):
            try:
                p = subprocess.run(["git", "-C", cwd, "rev-parse", "--show-toplevel"],
                                   capture_output=True, text=True, timeout=3,
                                   stdin=subprocess.DEVNULL)
                if p.returncode == 0 and p.stdout.strip():
                    root = p.stdout.strip()
            except (OSError, subprocess.TimeoutExpired):
                pass
        _roots[cwd] = root
    return _roots[cwd]


def group_labels(roots):
    """Each root's island label: its last path part, or, where roots share
    that, as many trailing parts as it takes to tell them apart
    (scratch/work, oc2live/work)."""
    parts = {r: [p for p in r.split(os.sep) if p] or [r] for r in roots}
    labels = {}
    for r, ps in parts.items():
        k = 1
        while k < len(ps) and any(o != r and parts[o][-k:] == ps[-k:] for o in parts):
            k += 1
        labels[r] = "/".join(ps[-k:])
    return labels


def tilde(path):
    home = str(Path.home())
    if path and (path == home or path.startswith(home + os.sep)):
        return "~" + path[len(home):]
    return path


def self_command():
    """How the user runs this map, for the hints it prints."""
    return "kaiusap-map" if INSTALLED else f"python3 {tilde(str(Path(__file__).resolve()))}"


def kaiusap_too_old(exe):
    """None when this kaiusap is new enough for the map, else why not."""
    need = ".".join(map(str, KAIUSAP_MIN))
    try:
        have = run_kaiusap(exe, "version", "--json").get("version") or ""
    except (OSError, RuntimeError, ValueError):
        return f"the map needs kaiusap {need} or later, and kaiusap version didn't answer"
    m = SEMVER.match(have)
    if not m:
        return f"the map needs kaiusap {need} or later, and kaiusap reports version {have or 'none'!r}"
    if tuple(map(int, m.groups())) < KAIUSAP_MIN:
        return f"the map needs kaiusap {need} or later; this one is {have}"
    return None


def kaiusap_version(exe):
    """kaiusap's version and short commit for About, or None when it doesn't say."""
    if not exe:
        return None
    try:
        v = run_kaiusap(exe, "version", "--json")
    except (OSError, RuntimeError, ValueError):
        return None
    version, commit = v.get("version"), v.get("commit")
    if not isinstance(version, str) or not SEMVER.match(version):
        return None
    ok = isinstance(commit, str) and re.fullmatch(r"[0-9a-f]{7,40}", commit)
    return {"version": version, "commit": commit[:7] if ok else None, "dirty": bool(v.get("dirty"))}


def merge(who, sessions):
    """One node per handle; one per unnamed session. Fields from both verbs."""
    nodes = {}
    for h in who.get("handles", []):
        nodes[h["handle"]] = {
            "id": h["handle"], "handle": h["handle"], "provider": h["provider"],
            "session_id": h["session_id"], "session_key": h["session_key"],
            "cwd": h["cwd"], "name": h["name"], "reachable": h["reachable"],
            "detached": h["detached"], "why_not": h["why_not"],
            "reason_code": h["reason_code"], "unread": h["unread"],
            "where": None, "command": None, "tmux_panes": [], "trusted": None, "note": None, "context": None,
            "harness_maker": None, "harness_version": None, "activity": None, "formerly": None, "hosts": [],
            "surfaces": None, "open_in_app": None,
        }
    for s in sessions.get("sessions", []):
        # An agent a session spawned has a row of its own from kaiusap 0.6.0; it isn't a session (spawned_agents).
        if s.get("spawned_by"):
            continue
        key = s.get("handle") or s["session_key"]
        n = nodes.setdefault(key, {
            "id": key, "handle": s.get("handle"), "provider": s["provider"],
            "session_id": s["session_id"], "session_key": s["session_key"],
            "cwd": s["cwd"], "name": s.get("name"), "reachable": None,
            "detached": s.get("detached", False), "why_not": None,
            "reason_code": None, "unread": 0,
        })
        # sessions describes the session the handle points to; prefer its row
        # only when it is that session.
        if n["session_key"] != s["session_key"] and s.get("handle"):
            continue
        n.update({
            "where": s.get("where"), "command": s.get("command"),
            "tmux_panes": s.get("tmux_panes") or [], "trusted": s.get("trusted"),
            "note": s.get("note"),
            "context": s.get("context"), "harness_maker": s.get("harness_maker"),
            "harness_version": s.get("harness_version"), "activity": s.get("activity"),
            "formerly": s.get("formerly"),
            # The apps hosting the session; missing from an older kaiusap.
            "hosts": s.get("hosts") or [],
            # The processes running the session; None (an older kaiusap, Codex, or kaiusap can't tell) keeps
            # the map as it was, so null and [] stay apart.
            "surfaces": clean_surfaces(s),
            # The app to reopen a session nothing has open in: only beside surfaces [], as kaiusap gives it.
            "open_in_app": clean_open_in_app(s),
        })
        if not n.get("name"):
            n["name"] = s.get("name")
    out = []
    for n in nodes.values():
        n["group"] = repo_root(n["cwd"]) or "(unknown)"
        n["dir"] = tilde(n["cwd"])
        out.append(n)
    labels = group_labels({n["group"] for n in out if n["group"] != "(unknown)"})
    for n in out:
        n["group_label"] = labels.get(n["group"], "(unknown)")
    out.sort(key=lambda n: (n["group"], n["id"]))
    return out


# A surface's fields as kaiusap gives them, each None when unknown. The map sorts surfaces by
# process_started_at as text, so only kaiusap's own form (UTC to the second, with Z) is kept.
SURFACE_KINDS = {"app", "terminal", "background"}
STARTED_AT = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ")
TTY = re.compile(r"/dev/[A-Za-z0-9._/-]{1,64}")
# The line that goes to a surface without starting a process (claude attach, tmux attach): one line of text.
COMMAND = re.compile(r"[^\x00-\x1f\x7f]{1,500}")


def _text(v, limit=200):
    return v is None or (isinstance(v, str) and 0 < len(v) <= limit)


def _flag(v):
    return v is None or isinstance(v, bool)


def clean_pane(p):
    """A surface's own tmux pane, in the shape of a tmux_panes entry (the fields the page reads), or False when it
    isn't one. Not matched against the row's tmux_panes: kaiusap gives each surface its own, complete."""
    if not (isinstance(p, dict) and isinstance(p.get("tmux_session"), str) and _text(p["tmux_session"])
            and _flag(p.get("attached")) and _flag(p.get("trusted"))):
        return False
    return {"tmux_session": p["tmux_session"], "attached": p.get("attached"), "trusted": p.get("trusted")}


def clean_host(h):
    """A surface's own host app, in the shape of a hosts entry (the fields the page reads), or False when it isn't
    one. Not matched against the row's hosts, which can be empty while the session is open in an app."""
    keys = ("app_id", "name", "link", "link_opens")
    if not (isinstance(h, dict) and h.get("kind") == "app" and all(_text(h.get(k), 2048 if k == "link" else 200) for k in keys)):
        return False
    return {"kind": "app", **{k: h.get(k) for k in keys}}


def clean_open_in_app(row):
    """The row's `open_in_app`, the app a session nothing has open in can be reopened in, in the shape of a hosts
    entry, or None. kaiusap sets it only while `surfaces` is []: with a surface open, or kaiusap unable to tell,
    the map never offers it, whatever the row says. Its pid is null (nothing runs the session); its link may be."""
    h = row.get("open_in_app")
    if not isinstance(h, dict) or row.get("surfaces") != [] or not (h.get("pid") is None or (type(h["pid"]) is int and h["pid"] > 0)):
        return None
    return clean_host(h) or None


def clean_surfaces(row):
    """The row's `surfaces`, with only the expected keys and types: None when absent or not a list,
    else the well-formed entries (possibly none). An entry with a value of the wrong type is dropped,
    not half-kept. Its tmux_pane and host are checked for shape, and kept as the surface gives them."""
    raw = row.get("surfaces")
    if not isinstance(raw, list):
        return None
    out = []
    for e in raw[:32]:
        if not isinstance(e, dict) or e.get("kind") not in SURFACE_KINDS:
            continue
        pid, at, tty, cmd = e.get("pid"), e.get("process_started_at"), e.get("tty"), e.get("command")
        pane = None if e.get("tmux_pane") is None else clean_pane(e["tmux_pane"])
        host = None if e.get("host") is None else clean_host(e["host"])
        if ((pid is not None and (type(pid) is not int or pid <= 0))
                or (at is not None and not (isinstance(at, str) and STARTED_AT.fullmatch(at)))
                or (tty is not None and not (isinstance(tty, str) and TTY.fullmatch(tty)))
                or (cmd is not None and not (isinstance(cmd, str) and COMMAND.fullmatch(cmd)))
                or pane is False or host is False or (host is not None and e["kind"] != "app")):
            continue
        out.append({"kind": e["kind"], "pid": pid, "process_started_at": at, "tty": tty, "tmux_pane": pane, "host": host,
                    "command": cmd})
    return out


def spawned_agents(sessions):
    """The agents that sessions spawned, as kaiusap lists them from 0.6.0: the fields the page draws. Without the
    time each activity was read, which changes at every poll."""
    out = []
    for s in sessions.get("sessions", []):
        if not s.get("spawned_by"):
            continue
        row = {k: s.get(k) for k in ("session_key", "provider", "spawned_by", "kind", "label", "started_at", "ended_at", "end_status")}
        act = s.get("activity")
        row["activity"] = act and {"state": act.get("state"), "waiting_on": act.get("waiting_on") or []}
        out.append(row)
    return out


class Hub:
    """Latest state plus a version counter; clients wait on the condition."""

    def __init__(self, exe, interval, demo):
        self.exe, self.interval, self.demo = exe, interval, demo
        self.cond = threading.Condition()
        self.version = 0
        self.clients = 0
        self.nodes = []
        self.spawned = []    # the agents those sessions spawned
        self.error = None
        self.warnings = []
        self.updated = None
        self.messages = {}   # id -> row from `messages --json`
        self.as_of = None    # the last listing's as_of, passed back as --since
        self.full_at = 0.0   # monotonic time of the last full listing
        self.kaiusap = None  # {version, commit, dirty} from `kaiusap version --json`, for About
        self.kaiusap_at = None  # monotonic time it was last read
        self.payload = self._encode()
        # Example data keeps its layout in the browser only.
        self.layouts = None if demo else Layouts(self.cond, LAYOUT_FILE, lambda: [n["id"] for n in self.nodes])

    def _encode(self):
        return json.dumps({
            "schema": 1, "demo": self.demo, "updated": self.updated, "host": HOST,
            "version": __version__, "build": BUILD, "kaiusap": self.kaiusap,
            "error": self.error, "warnings": self.warnings, "nodes": self.nodes,
            "spawned": self.spawned,
            # Which ways back work on this machine: why a terminal can't come forward, why an app can't open a
            # session (both None on macOS), and whether an app is opened by its claude:// link alone (Windows).
            "focus_unavailable": focus.unavailable_reason(),
            "app_unavailable": focus.app_unavailable_reason(),
            "app_by_link": focus.app_by_link(),
            "messages": sorted(self.messages.values(), key=lambda m: (m["at"], m["id"])),
        })

    def poll_messages(self):
        """Messages after this poll: a full listing at first and every
        FULL_REFRESH s, else the rows changed since the last as_of, upserted by
        id. `--since` overlaps by 60 s, so rows repeat."""
        full = self.as_of is None or time.monotonic() - self.full_at > FULL_REFRESH
        if full:
            data = run_kaiusap(self.exe, "messages", "--preview", "--json")
            messages = {}
        else:
            data = run_kaiusap(self.exe, "messages", "--preview", "--since", self.as_of, "--json")
            messages = dict(self.messages)
        for m in data.get("messages", []):
            messages[m["id"]] = m
        if full:
            self.full_at = time.monotonic()
        self.as_of = data["as_of"]
        return messages, data.get("warnings") or []

    def poll_once(self):
        errors, warnings = [], []
        try:
            who = run_kaiusap(self.exe, "who", "--json")
            sessions = run_kaiusap(self.exe, "sessions", "--json")
            nodes, spawned = merge(who, sessions), spawned_agents(sessions)
            warnings += (who.get("warnings") or []) + (sessions.get("warnings") or [])
        except Exception as e:  # keep the last good nodes on failure
            nodes, spawned = self.nodes, self.spawned
            errors.append(str(e))
        try:
            messages, w = self.poll_messages()
            warnings += w
        except Exception as e:  # keep the last good messages on failure
            messages = self.messages
            errors.append(str(e))
        kaiusap = self.kaiusap
        if self.kaiusap_at is None or time.monotonic() - self.kaiusap_at > KAIUSAP_VERSION_EVERY:
            kaiusap = kaiusap_version(self.exe) or kaiusap
            self.kaiusap_at = time.monotonic()
        error = "; ".join(errors) or None
        with self.cond:
            # The first poll always counts as a change, so pages get a first state even when it's empty.
            changed = (self.version == 0 or (nodes, spawned, warnings, error, messages, kaiusap)
                       != (self.nodes, self.spawned, self.warnings, self.error, self.messages, self.kaiusap))
            self.updated = now_iso()
            self.nodes, self.spawned = nodes, spawned
            self.warnings, self.error, self.messages = warnings, error, messages
            self.kaiusap = kaiusap
            self.payload = self._encode()
            if changed:
                self.version += 1
                self.cond.notify_all()

    def poller(self):
        while True:
            with self.cond:
                while self.clients == 0:
                    self.cond.wait()
            self.poll_once()
            time.sleep(self.interval)

    def connect(self):
        with self.cond:
            self.clients += 1
            self.cond.notify_all()

    def disconnect(self):
        with self.cond:
            self.clients -= 1


# ---------- layouts ----------

LAYOUT_KEY = re.compile(r"[a-z]{1,16}")       # a layout's name: "desktop", "phone"
TAB_ID = re.compile(r"[A-Za-z0-9-]{1,64}")    # a page's own id, so it can skip its own changes
LAYOUT_KEYS = 8          # layouts kept at most
LAYOUT_MAX = 2000        # sessions per layout
LAYOUT_ID_MAX = 200      # characters in a session's id
LAYOUT_DAYS = 30         # entries unseen this long are dropped
LAYOUT_BODY = 512 * 1024 # bytes one save may send
LAYOUT_REACH = 1e6       # pixels from the centre a session's place may be
PIN_WRITE, FREE_WRITE = 2, 30  # seconds before a change is on disk: pins soon, settling places later


def layout_entry(v):
    """A clean {x, y, pinned} from a page's save, else None. x and y are pixels from the map's centre, at a zoom
    of 1, so a layout keeps its shape and spacing in any window."""
    if not isinstance(v, dict):
        return None
    x, y, pinned = v.get("x"), v.get("y"), v.get("pinned")
    for c in (x, y):
        # NaN fails the range check.
        if isinstance(c, bool) or not isinstance(c, (int, float)) or not -LAYOUT_REACH <= c <= LAYOUT_REACH:
            return None
    if not isinstance(pinned, bool):
        return None
    return {"x": round(float(x), 1), "y": round(float(y), 1), "pinned": pinned}


def legacy_entry(v):
    """A clean {x, y, pinned} from a layout saved before 0.5.5, when x and y were fractions of the window's
    map. Only a page can turn these into pixels, by its own map's size, so they're kept as they are until one does."""
    if not isinstance(v, dict):
        return None
    x, y, pinned = v.get("x"), v.get("y"), v.get("pinned")
    for c in (x, y):
        if isinstance(c, bool) or not isinstance(c, (int, float)) or not -10 <= c <= 10:
            return None
    if not isinstance(pinned, bool):
        return None
    return {"x": round(float(x), 4), "y": round(float(y), 4), "pinned": pinned}


def pin_change(old, new):
    """True when new pins, unpins or moves a pinned session: what other pages take on."""
    if old is None:
        return new["pinned"]
    return old["pinned"] != new["pinned"] or (new["pinned"] and (old["x"], old["y"]) != (new["x"], new["y"]))


class Layouts:
    """The map's layouts by name: each session's place and whether it's pinned. Pages send only what
    changed; pin changes are kept for the event streams, which pass them on to the other pages with
    the same layout. Written to disk atomically, soon after a pin change, later for settling places."""

    def __init__(self, cond, path, live_ids):
        self.cond = cond          # the hub's: a pin change wakes the event streams
        self.path = path
        self.live_ids = live_ids  # ids of the sessions on the map now, which count as seen
        self.legacy = {}          # layouts saved as fractions (schema 1), by name, until a page converts them
        self.layouts = self._load()
        self.seq = 0
        self.pushes = deque(maxlen=200)  # (seq, key, tab, entries) of recent pin changes
        self.wcond = threading.Condition()
        self.wlock = threading.Lock()  # one write at a time: the writer thread, or flush at shutdown
        self.due = None           # monotonic time the next write is due
        threading.Thread(target=self._writer, daemon=True).start()

    def _load(self):
        try:
            data = json.loads(self.path.read_text())
        except FileNotFoundError:
            return {}
        except (OSError, json.JSONDecodeError) as e:
            print(f"kaiusap-map: ignoring {self.path}: {e}", file=sys.stderr, flush=True)
            return {}
        if not isinstance(data, dict):
            return {}
        # Schema 1 kept places as fractions of the window's map (before 0.5.5), so a layout stretched to each
        # window's shape. Those layouts wait in legacy until a page converts one.
        if data.get("schema") == 1:
            self.legacy = self._read(data.get("layouts"), legacy_entry)
            return {}
        self.legacy = self._read(data.get("legacy"), legacy_entry)
        return self._read(data.get("layouts"), layout_entry)

    @staticmethod
    def _read(layouts, entry):
        out = {}
        for key, lay in (layouts.items() if isinstance(layouts, dict) else []):
            if not (isinstance(key, str) and LAYOUT_KEY.fullmatch(key) and isinstance(lay, dict)):
                continue
            out[key] = {}
            for sid, v in lay.items():
                e = entry(v)
                t = v.get("t") if isinstance(v, dict) else None
                if e and isinstance(sid, str) and len(sid) <= LAYOUT_ID_MAX and isinstance(t, (int, float)):
                    out[key][sid] = {**e, "t": t}
        return out

    def get(self, key):
        """The layout's sessions without their timestamps, and whether the layout exists yet. Hold cond."""
        lay = self.layouts.get(key)
        return {sid: {k: v[k] for k in ("x", "y", "pinned")} for sid, v in (lay or {}).items()}, lay is None

    def get_legacy(self, key):
        """The layout as it was saved before 0.5.5, in fractions, for a page to convert; None when there's none. Hold cond."""
        lay = self.legacy.get(key)
        return {sid: {k: v[k] for k in ("x", "y", "pinned")} for sid, v in lay.items()} if lay else None

    def save(self, key, tab, entries):
        """Merge one page's changed sessions. False when it would start a layout past LAYOUT_KEYS."""
        with self.cond:
            if key not in self.layouts and len(self.layouts) >= LAYOUT_KEYS:
                return False
            now = time.time()
            lay = self.layouts.setdefault(key, {})
            # The first save to a layout converted from fractions replaces the old one.
            self.legacy.pop(key, None)
            pins = {}
            for sid, e in entries.items():
                if pin_change(lay.get(sid), e):
                    pins[sid] = e
                lay[sid] = {**e, "t": now}
            self._prune(lay, now)
            if pins:
                self.seq += 1
                self.pushes.append((self.seq, key, tab, pins))
                self.cond.notify_all()
        self._schedule(PIN_WRITE if pins else FREE_WRITE)
        return True

    def _prune(self, lay, now):
        # A session still on the map counts as seen, though a settled one sends nothing.
        for sid in self.live_ids():
            if sid in lay:
                lay[sid]["t"] = now
        for sid in [s for s, v in lay.items() if now - v["t"] > LAYOUT_DAYS * 86400]:
            del lay[sid]
        if len(lay) > LAYOUT_MAX:
            for sid in sorted(lay, key=lambda s: lay[s]["t"])[:len(lay) - LAYOUT_MAX]:
                del lay[sid]

    def pushes_for(self, key, tab, seen):
        """Pin changes after seen for this layout from other pages, merged; None when some are no
        longer kept, so the page needs the whole layout. Hold cond."""
        if self.pushes and self.pushes[0][0] > seen + 1:
            return None
        out = {}
        for seq, k, t, entries in self.pushes:
            if seq > seen and k == key and t != tab:
                out.update(entries)
        return out

    def _schedule(self, delay):
        with self.wcond:
            due = time.monotonic() + delay
            if self.due is None or due < self.due:
                self.due = due
                self.wcond.notify()

    def _writer(self):
        while True:
            with self.wcond:
                while self.due is None or time.monotonic() < self.due:
                    self.wcond.wait(None if self.due is None else self.due - time.monotonic())
                self.due = None
            self._write()

    def flush(self):
        """Write now if a write is waiting; on shutdown."""
        with self.wcond:
            waiting, self.due = self.due is not None, None
        if waiting:
            self._write()

    def _write(self):
        with self.wlock:
            with self.cond:
                doc = {"schema": 2, "layouts": self.layouts}
                if self.legacy:
                    doc["legacy"] = self.legacy
                data = json.dumps(doc, separators=(",", ":"))
            tmp = self.path.with_name(self.path.name + ".tmp")
            try:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                tmp.write_text(data)
                os.replace(tmp, self.path)
            except OSError as e:
                print(f"kaiusap-map: couldn't save layouts to {self.path}: {e}", file=sys.stderr, flush=True)


# ---------- settings file ----------
# settings.toml in the config folder: the map's own settings, which the owner edits by hand. Today it holds only the
# ocean waves' tuning. [waves] tuning = true shows the tuning sliders in the page's View options, and lets them write
# their values back here; each [waves.<look>.<theme>] table overrides the page's built-in values for that look in
# that theme. Anything missing, or that doesn't check out, falls back to the built-in value (with a warning in the
# server's log), so a broken file never stops the map.

SETTINGS_THEMES = ("light", "dark")
# Each value's (min, max, step), as the page's sliders have them (TUNE in web/map.js).
WAVE_RANGES = {
    "water": {"every": (0.2, 2, 0.05), "speed": (40, 200, 5), "fade": (60, 600, 10), "strength": (0.2, 4, 0.05)},
    "rings": {"every": (0.2, 2, 0.05), "speed": (10, 120, 1), "fade": (60, 600, 5), "strength": (0.02, 1, 0.01)},
}
# The built-in values (TUNED in web/map.js).
WAVE_DEFAULTS = {
    "water": {"light": {"every": 1.7, "speed": 50, "fade": 250, "strength": 0.8},
              "dark": {"every": 1.7, "speed": 50, "fade": 250, "strength": 1.05}},
    "rings": {"light": {"every": 0.9, "speed": 45, "fade": 125, "strength": 0.07},
              "dark": {"every": 0.9, "speed": 45, "fade": 125, "strength": 0.36}},
}
SETTINGS_BODY = 4096  # bytes one save may send
SETTINGS_HEADER = ("# kaiusap-map settings. The map rewrites this file when its tuning sliders move\n"
                   "# ([waves] tuning = true), so comments added here don't survive that.\n\n")
_settings_lock = threading.Lock()
_settings_warned = set()


def settings_file():
    """$XDG_CONFIG_HOME/kaiusap-map/settings.toml, else ~/.config/kaiusap-map/settings.toml. Looked up on each
    call, so a test can point it elsewhere."""
    return Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "kaiusap-map" / "settings.toml"


def settings_warn(msg):
    # Each problem once per run: the page asks for the settings on every load.
    if msg not in _settings_warned:
        _settings_warned.add(msg)
        print(f"kaiusap-map: {settings_file()}: {msg}", file=sys.stderr, flush=True)


def load_settings_raw():
    """The file as tomllib reads it; {} when it's missing, and {} with a warning when it can't be read or parsed."""
    try:
        with open(settings_file(), "rb") as f:
            return tomllib.load(f)
    except FileNotFoundError:
        return {}
    except (OSError, tomllib.TOMLDecodeError, UnicodeDecodeError) as e:
        settings_warn(f"can't read it ({e}); using the built-in settings")
        return {}


def wave_value(look, key, v):
    """v as a number for that slider, or None when it isn't a number in its range."""
    lo, hi, _ = WAVE_RANGES[look][key]
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
        return None
    return v


def read_settings():
    """The settings the page uses: the built-in ones, with whatever checks out in the file over them."""
    raw = load_settings_raw()
    out = {"waves": {"tuning": False, **{look: {t: dict(v) for t, v in themes.items()} for look, themes in WAVE_DEFAULTS.items()}}}
    waves = raw.get("waves", {})
    if not isinstance(waves, dict):
        settings_warn("[waves] isn't a table; ignored")
        return out
    if "tuning" in waves:
        if isinstance(waves["tuning"], bool):
            out["waves"]["tuning"] = waves["tuning"]
        else:
            settings_warn("waves.tuning isn't true or false; ignored")
    for look, themes in waves.items():
        if look == "tuning":
            continue
        if look not in WAVE_RANGES or not isinstance(themes, dict):
            settings_warn(f"waves.{look} isn't a known look; ignored")
            continue
        for theme, values in themes.items():
            if theme not in SETTINGS_THEMES or not isinstance(values, dict):
                settings_warn(f"waves.{look}.{theme} isn't light or dark; ignored")
                continue
            for key, v in values.items():
                if key not in WAVE_RANGES[look]:
                    settings_warn(f"waves.{look}.{theme}.{key} isn't a known setting; ignored")
                elif wave_value(look, key, v) is None:
                    lo, hi, _ = WAVE_RANGES[look][key]
                    settings_warn(f"waves.{look}.{theme}.{key} = {v!r} isn't a number from {lo} to {hi}; ignored")
                else:
                    out["waves"][look][theme][key] = v
    return out


def on_step(v, step):
    """v rounded to the slider's step, written as briefly as it can be: 45 rather than 45.0, 0.3 rather than
    0.30000000000000004."""
    places = max(0, -Decimal(str(step)).as_tuple().exponent)
    r = round(round(v / step) * step, places)
    return int(r) if places == 0 else r


def toml_key(k):
    return k if re.fullmatch(r"[A-Za-z0-9_-]+", k) else json.dumps(k, ensure_ascii=False)


def toml_value(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and (v != v or v in (float("inf"), float("-inf"))):
        return "nan" if v != v else ("inf" if v > 0 else "-inf")
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, str):
        return json.dumps(v, ensure_ascii=False)
    if hasattr(v, "isoformat"):  # a date, time or date-time
        return v.isoformat()
    if isinstance(v, list):
        return "[" + ", ".join(toml_value(x) for x in v) + "]"
    if isinstance(v, dict):
        return "{" + ", ".join(f"{toml_key(k)} = {toml_value(x)}" for k, x in v.items()) + "}"
    raise TypeError(f"can't write {type(v).__name__} to TOML")


def toml_dumps(d, path=()):
    """d as TOML: its plain values, then each table under its own header. Enough for what tomllib reads back from
    a settings file; arrays of tables come back as inline tables."""
    plain = {k: v for k, v in d.items() if not isinstance(v, dict)}
    tables = {k: v for k, v in d.items() if isinstance(v, dict)}
    out = ""
    if path and (plain or not tables):
        out += f"[{'.'.join(toml_key(p) for p in path)}]\n"
    out += "".join(f"{toml_key(k)} = {toml_value(v)}\n" for k, v in plain.items())
    for k, v in tables.items():
        sub = toml_dumps(v, path + (k,))
        out += ("\n" if out else "") + sub
    return out


def save_wave_settings(look, theme, values):
    """Write one look and theme's values into the file, keeping everything else in it. Returns an HTTP status:
    403 unless the file, read now, has [waves] tuning = true; 500 when it can't be written."""
    with _settings_lock:
        raw = load_settings_raw()
        waves = raw.get("waves")
        if not isinstance(waves, dict) or waves.get("tuning") is not True:
            return HTTPStatus.FORBIDDEN
        themes = waves.get(look) if isinstance(waves.get(look), dict) else {}
        table = themes.get(theme) if isinstance(themes.get(theme), dict) else {}
        table.update({k: on_step(v, WAVE_RANGES[look][k][2]) for k, v in values.items()})
        themes[theme] = table
        waves[look] = themes
        try:
            write_settings(SETTINGS_HEADER + toml_dumps(raw))
        except (OSError, TypeError) as e:
            print(f"kaiusap-map: couldn't save the settings to {settings_file()}: {e}", file=sys.stderr, flush=True)
            return HTTPStatus.INTERNAL_SERVER_ERROR
        return HTTPStatus.OK


def write_settings(text):
    """Replace the file with text, atomically: a temporary file beside it, then a rename."""
    path = settings_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".settings-", suffix=".toml")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
        raise


# The file the map writes when there's none yet: [waves] tuning, then every other setting at its built-in value,
# commented out, so there's something to edit and the built-in values still reach you when they change.
SETTINGS_STARTER_HEADER = (
    "# kaiusap-map settings. The map wrote this file with its built-in values, commented out; to change one, remove\n"
    "# the # in front of it and of its table's header, edit it, then reload the map. A value left commented out, or\n"
    "# one the map can't use, falls back to the built-in one, which can change when the map is updated.\n"
    "#\n"
    "# [waves] tuning = true shows the waves' tuning sliders under Waves in View options. Moving one rewrites this\n"
    "# file, so comments added here don't survive that.\n"
    "#\n"
    "# Each [waves.<look>.<theme>] table tunes one look (water or rings) in one theme (light or dark):\n"
    "#   every     seconds between waves\n"
    "#   speed     map px a wave travels each second\n"
    "#   fade      map px a wave travels before it's gone\n"
    "#   strength  how strongly it's drawn\n\n")

# What older maps (0.3.10 to 0.5.6) wrote as the starter file, as tomllib reads it: every value set, at the built-in
# values of the time. A file that still reads exactly so was never edited, and is replaced by today's starter.
OLD_STARTER = {"waves": {"tuning": False,
                         "water": {"light": {"every": 1.7, "speed": 50, "fade": 150, "strength": 0.5},
                                   "dark": {"every": 1.7, "speed": 50, "fade": 150, "strength": 2.45}},
                         "rings": {"light": {"every": 0.9, "speed": 45, "fade": 125, "strength": 0.07},
                                   "dark": {"every": 0.9, "speed": 45, "fade": 125, "strength": 0.36}}}}


def settings_starter():
    """The starter file's text: the header, [waves] tuning = false, then each look and theme's table commented out."""
    body = toml_dumps({"waves": {"tuning": False}})
    for look, themes in WAVE_DEFAULTS.items():
        for theme, values in themes.items():
            table = toml_dumps({"waves": {look: {theme: values}}})
            body += "\n" + "".join(f"# {line}\n" for line in table.splitlines())
    return SETTINGS_STARTER_HEADER + body


def create_settings():
    """Write the starter file when there's no settings file yet, or replace one an older map wrote that was never
    edited. Returns (path, "created" or "updated") when it wrote one, else None; a file it can't write is a warning,
    never a reason not to start."""
    path = settings_file()
    with _settings_lock:
        if path.exists():
            try:
                with open(path, "rb") as f:
                    if tomllib.load(f) != OLD_STARTER:
                        return None
            except (OSError, tomllib.TOMLDecodeError, UnicodeDecodeError):
                return None
            done = "updated"
        else:
            done = "created"
        try:
            write_settings(settings_starter())
        except OSError as e:
            print(f"kaiusap-map: couldn't {done[:-1]} {path}: {e}", file=sys.stderr, flush=True)
            return None
    return path, done


def machine_name():
    """This machine's name for the summary title: its host name without .local, else its address."""
    name = socket.gethostname().strip()
    if name.lower().endswith(".local"):
        name = name[:-len(".local")]
    if name:
        return name
    try:
        return socket.gethostbyname(socket.gethostname())
    except OSError:
        return ""


HOST = machine_name()


def make_handler(hub, port, names=()):
    # names: the tailnet address and names, with --tailnet. Tailscale encrypts that
    # traffic and lets in only the tailnet's own devices, so plain HTTP is fine there.
    allowed_hosts = {f"{h}:{port}" for h in ("127.0.0.1", "localhost", *names)}
    allowed_origins = {f"http://{h}" for h in allowed_hosts}

    class Handler(BaseHTTPRequestHandler):
        server_version = "kaiusap-map"

        def log_message(self, fmt, *args):
            pass

        def handle(self):
            # A page that closes or reloads mid-reply is normal, not an error: drop it quietly. Windows reports it
            # as ConnectionAbortedError, macOS and Linux as BrokenPipeError or ConnectionResetError.
            try:
                super().handle()
            except ConnectionError:
                pass

        def end_headers(self):
            # No other page may show the map in a frame: a click tricked out of the user there would come from
            # the map's own page, so the Origin check would let it through. X-Frame-Options is for older browsers.
            self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
            self.send_header("X-Frame-Options", "DENY")
            super().end_headers()

        def do_GET(self):
            # Refuse other Host headers, so a DNS-rebinding page can't read this.
            if self.headers.get("Host") not in allowed_hosts:
                return self.send_error(HTTPStatus.FORBIDDEN)
            path = self.path.split("?", 1)[0]
            if path == "/api/state":
                return self.body(hub.payload.encode(), "application/json")
            if path == "/api/events":
                return self.events()
            if path == "/api/settings":
                return self.body(json.dumps(read_settings()).encode(), "application/json")
            self.static(path)

        def do_POST(self):
            # Same Host check, plus Origin: only the map page itself may ask, so another
            # site open in the browser can't raise windows (a cross-site POST carries its Origin).
            if (self.headers.get("Host") not in allowed_hosts
                    or self.headers.get("Origin") not in allowed_origins
                    or self.headers.get("Content-Type", "").split(";")[0] != "application/json"):
                return self.send_error(HTTPStatus.FORBIDDEN)
            if self.path == "/api/layout":
                return self.save_layout()
            if self.path == "/api/settings/waves":
                return self.save_waves()
            if self.path != "/api/focus":
                return self.send_error(HTTPStatus.NOT_FOUND)
            try:
                n = int(self.headers.get("Content-Length") or 0)
                req = json.loads(self.rfile.read(min(n, 4096)) or b"{}")
                node_id = str(req.get("id", ""))
                # The surface the page picked, if any: found again in the re-read row, never taken as sent.
                surface = focus.surface_ref(req.get("surface"))
                # Or the app to reopen a session nothing has open in, from the re-read row's open_in_app.
                in_app = req.get("open_in_app") is True
            except (ValueError, json.JSONDecodeError, AttributeError):
                return self.send_error(HTTPStatus.BAD_REQUEST)
            reason = None
            if hub.demo:
                ok, short, msg = False, "Example data", "Example data has no real terminals."
            else:
                # Only a session on the map, with its tmux panes re-read from
                # `kaiusap sessions --json` at click time (a rename may have happened).
                with hub.cond:
                    node = next((x for x in hub.nodes if x["id"] == node_id), None)
                try:
                    fresh = next((s for s in run_kaiusap(hub.exe, "sessions", "--json").get("sessions", [])
                                  if node and s.get("session_key") == node.get("session_key")), None)
                    if not fresh:
                        ok, short, msg = False, "Session closed", "kaiusap doesn't report that session as open any more."
                    elif in_app:
                        ok, short, msg, reason = focus.focus_open_in_app(fresh)
                    elif surface is None:
                        ok, short, msg = focus.focus_terminal(fresh)
                    else:
                        ok, short, msg, reason = focus.focus_surface(fresh, surface)
                except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as e:
                    ok, short, msg = False, "Failed", f"Couldn't reach the terminal: {e}"
            answer = {"ok": ok, "short": short, "message": msg, **({"reason": reason} if reason else {})}
            self.body(json.dumps(answer).encode(), "application/json")

        def save_layout(self):
            # {"key": "desktop", "tab": "<page id>", "units": "px", "nodes": {id: {x, y, pinned}}}: only the
            # sessions that changed. Anything outside that shape is refused whole, as is a save from a page older
            # than 0.5.5, which names no units and sends fractions.
            if not hub.layouts:
                return self.send_error(HTTPStatus.NOT_FOUND)
            try:
                n = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                return self.send_error(HTTPStatus.BAD_REQUEST)
            if not 0 < n <= LAYOUT_BODY:
                return self.send_error(HTTPStatus.REQUEST_ENTITY_TOO_LARGE if n > 0 else HTTPStatus.BAD_REQUEST)
            try:
                req = json.loads(self.rfile.read(n))
            except (ValueError, json.JSONDecodeError):
                return self.send_error(HTTPStatus.BAD_REQUEST)
            key, tab, entries = (req.get(k) for k in ("key", "tab", "nodes")) if isinstance(req, dict) else (None,) * 3
            if not (isinstance(key, str) and LAYOUT_KEY.fullmatch(key) and isinstance(tab, str)
                    and TAB_ID.fullmatch(tab) and isinstance(entries, dict) and len(entries) <= LAYOUT_MAX
                    and req.get("units") == "px"):
                return self.send_error(HTTPStatus.BAD_REQUEST)
            clean = {}
            for sid, v in entries.items():
                e = layout_entry(v)
                if e is None or len(sid) > LAYOUT_ID_MAX:
                    return self.send_error(HTTPStatus.BAD_REQUEST)
                clean[sid] = e
            if not hub.layouts.save(key, tab, clean):
                return self.send_error(HTTPStatus.BAD_REQUEST)
            self.body(b'{"ok": true}', "application/json")

        def save_waves(self):
            # {"look": "rings", "theme": "dark", "values": {"speed": 45, ...}}: some or all of one look and theme's
            # values. Anything else, or a value out of its slider's range, is refused whole.
            try:
                n = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                return self.send_error(HTTPStatus.BAD_REQUEST)
            if not 0 < n <= SETTINGS_BODY:
                return self.send_error(HTTPStatus.REQUEST_ENTITY_TOO_LARGE if n > 0 else HTTPStatus.BAD_REQUEST)
            try:
                req = json.loads(self.rfile.read(n))
            except (ValueError, json.JSONDecodeError):
                return self.send_error(HTTPStatus.BAD_REQUEST)
            look, theme, values = (req.get(k) for k in ("look", "theme", "values")) if isinstance(req, dict) else (None,) * 3
            if (look not in WAVE_RANGES or theme not in SETTINGS_THEMES or not isinstance(values, dict) or not values
                    or any(k not in WAVE_RANGES[look] or wave_value(look, k, v) is None for k, v in values.items())):
                return self.send_error(HTTPStatus.BAD_REQUEST)
            status = save_wave_settings(look, theme, values)
            if status != HTTPStatus.OK:
                return self.send_error(status)
            self.body(b'{"ok": true}', "application/json")

        def body(self, data, ctype):
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def static(self, path):
            name = unquote(path).lstrip("/") or "index.html"
            f = (WEB_DIR / name).resolve()
            ctype = TYPES.get(f.suffix)
            # Stay inside web/, and serve only known file types.
            if not ctype or not f.is_relative_to(WEB_DIR) or not f.is_file():
                return self.send_error(HTTPStatus.NOT_FOUND)
            self.body(f.read_bytes(), ctype)

        def events(self):
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            # A page that names its layout (?layout=desktop&tab=<its id>&units=px) gets that layout first, as a
            # "layout" event, then other pages' pin changes to it as they happen. A page older than 0.5.5 names
            # no units, as it reads places as fractions, so it gets none and keeps to its browser's own copy.
            q = parse_qs(self.path.partition("?")[2])
            key, tab, units = ((q.get(k) or [""])[0] for k in ("layout", "tab", "units"))
            lay = (hub.layouts if hub.layouts and LAYOUT_KEY.fullmatch(key) and TAB_ID.fullmatch(tab) and units == "px"
                   else None)
            hub.connect()
            try:
                # Version 0 is "not polled yet": wait for the first poll rather than looping on it.
                seen, lseen = 0, -1
                if lay:
                    with hub.cond:
                        entries, empty = lay.get(key)
                        legacy = lay.get_legacy(key) if empty else None
                        lseen = lay.seq
                    self.layout_event(key, entries, empty=empty, legacy=legacy)
                if hub.demo:
                    self.wfile.write(f"data: {hub.payload}\n\n".encode())
                    self.wfile.flush()
                    seen = hub.version
                while True:
                    with hub.cond:
                        if hub.version == seen and (not lay or lay.seq == lseen):
                            hub.cond.wait(HEARTBEAT)
                        version, payload = hub.version, hub.payload
                        pins = full = None
                        if lay and lay.seq != lseen:
                            pins = lay.pushes_for(key, tab, lseen)
                            if pins is None:
                                full = lay.get(key)[0]
                            lseen = lay.seq
                    sent = False
                    if full is not None:
                        self.layout_event(key, full, flush=False)
                        sent = True
                    elif pins:
                        self.layout_event(key, pins, push=True, flush=False)
                        sent = True
                    if version != seen and (version > 0 or hub.demo):
                        self.wfile.write(f"data: {payload}\n\n".encode())
                        seen = version
                    elif not sent:
                        self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
            except ConnectionError:
                pass
            finally:
                hub.disconnect()

        def layout_event(self, key, entries, empty=False, push=False, flush=True, legacy=None):
            # push: only the sessions whose pins changed elsewhere; else the whole layout. legacy: with an empty
            # layout, the one saved before 0.5.5 in fractions, for the page to convert and save.
            m = {"key": key, "nodes": entries, "empty": empty, "push": push}
            if legacy:
                m["legacy"] = legacy
            msg = json.dumps(m)
            self.wfile.write(f"event: layout\ndata: {msg}\n\n".encode())
            if flush:
                self.wfile.flush()

    return Handler


# ---------- background process: start, stop, status ----------

STATE_DIR = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local" / "state") / "kaiusap-map"
STATE_FILE = STATE_DIR / "server.json"
LOG_FILE = STATE_DIR / "server.log"
LAYOUT_FILE = STATE_DIR / "layouts.json"


def read_state():
    try:
        return json.loads(STATE_FILE.read_text())
    except (OSError, json.JSONDecodeError):
        return None


def is_ours(pid):
    """True when pid is alive and is this script, so a reused pid isn't mistaken for it."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return False
    p = subprocess.run(["ps", "-p", str(pid), "-o", "command="], capture_output=True, text=True)
    return Path(__file__).name in p.stdout


def running():
    """The state of the background server, or None; clears a stale state file."""
    st = read_state()
    if st and is_ours(st.get("pid", -1)):
        return st
    if st:
        try:
            STATE_FILE.unlink()
        except OSError:
            pass
    return None


TAILSCALE_APP = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"
TAILNET_IP = re.compile(r"^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}\Z")
DNS_NAME = re.compile(r"^[a-z0-9-]+(\.[a-z0-9-]+)+\Z")


def tailnet():
    """This Mac's tailnet IPv4 address and its names, from the Tailscale CLI, or a reason."""
    exe = shutil.which("tailscale") or (TAILSCALE_APP if os.access(TAILSCALE_APP, os.X_OK) else None)
    if not exe:
        return None, "the Tailscale CLI isn't on the PATH"
    try:
        p = subprocess.run([exe, "status", "--json"], capture_output=True, text=True, timeout=10)
        st = json.loads(p.stdout)
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError):
        return None, "tailscale status didn't answer"
    if st.get("BackendState") != "Running":
        return None, f"Tailscale isn't connected ({st.get('BackendState') or 'unknown'})"
    me = st.get("Self") or {}
    ip = next((a for a in me.get("TailscaleIPs") or [] if TAILNET_IP.match(a)), None)
    if not ip:
        return None, "Tailscale reports no IPv4 address for this Mac"
    names = [ip]
    full = (me.get("DNSName") or "").rstrip(".").lower()
    if DNS_NAME.match(full):
        names += [full, full.split(".")[0]]
    return names, None


def port_open(port):
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex(("127.0.0.1", port)) == 0


def map_on_port(port):
    """The version a map answering on this port reports, or None if no map answers there."""
    conn = HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        conn.request("GET", "/api/state")
        r = conn.getresponse()
        state = json.loads(r.read()) if r.status == 200 else None
    except (OSError, ValueError):
        return None
    finally:
        conn.close()
    version = state.get("version") if isinstance(state, dict) else None
    return version if isinstance(version, str) and SEMVER.match(version) else None


def cmd_start(args):
    st = running()
    if st:
        print(f"kaiusap-map: already running at {st['url']} (pid {st['pid']}).")
        if args.open:
            webbrowser.open(st["url"])
        return 0
    other = map_on_port(args.port)
    if other:
        url = f"http://127.0.0.1:{args.port}/"
        print(f"kaiusap-map: a map ({other}) is already running at {url}, started some other way.")
        if args.open:
            webbrowser.open(url)
        return 0
    if port_open(args.port):
        print(f"kaiusap-map: something else is listening on 127.0.0.1:{args.port}. Pass another --port.", file=sys.stderr)
        return 1
    if not args.demo:
        exe = shutil.which("kaiusap")
        why = kaiusap_too_old(exe) if exe else "kaiusap isn't on the PATH. Install kaiusap"
        if why:
            print(f"kaiusap-map: {why}.", file=sys.stderr)
            return 1
    tail_url = None
    if args.tailnet:
        names, why = tailnet()
        if why:
            print(f"kaiusap-map: --tailnet: {why}.", file=sys.stderr)
            return 1
        tail_url = f"http://{(names[1:2] or names)[0]}:{args.port}/"
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    child = [sys.executable, str(Path(__file__).resolve()), "run",
             "--port", str(args.port), "--interval", str(args.interval)]
    if args.demo:
        child.append("--demo")
    if args.tailnet:
        child.append("--tailnet")
    with open(LOG_FILE, "a") as log:
        log.write(f"--- {now_iso()} start\n")
        log.flush()
        proc = subprocess.Popen(child, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                                start_new_session=True, close_fds=True)
    url = f"http://127.0.0.1:{args.port}/"
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            tail = LOG_FILE.read_text().strip().splitlines()[-1:]
            print(f"kaiusap-map: the server exited at start: {tail[0] if tail else 'no output'}. See {tilde(str(LOG_FILE))}.", file=sys.stderr)
            return 1
        if port_open(args.port):
            break
        time.sleep(0.1)
    else:
        print(f"kaiusap-map: the server didn't start listening within 5 s. See {tilde(str(LOG_FILE))}.", file=sys.stderr)
        return 1
    STATE_FILE.write_text(json.dumps({"pid": proc.pid, "port": args.port, "url": url,
                                      "tailnet_url": tail_url, "demo": args.demo, "started": now_iso()}))
    print(f"kaiusap-map: running at {url}{' (example data)' if args.demo else ''} (pid {proc.pid}). Stop it with: {self_command()} stop")
    if tail_url:
        print(f"kaiusap-map: and on your tailnet at {tail_url}")
    if args.open:
        webbrowser.open(url)
    return 0


def cmd_stop(args):
    st = running()
    if not st:
        other = map_on_port(args.port)
        if other:
            print(f"kaiusap-map: the map ({other}) at http://127.0.0.1:{args.port}/ was started some other way. "
                  "Stop it the way it was started.", file=sys.stderr)
            return 1
        print("kaiusap-map: not running.")
        return 0
    pid = st["pid"]
    os.kill(pid, signal.SIGTERM)
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline and is_ours(pid):
        time.sleep(0.1)
    forced = False
    if is_ours(pid):
        os.kill(pid, signal.SIGKILL)
        forced = True
    try:
        STATE_FILE.unlink()
    except OSError:
        pass
    print(f"kaiusap-map: stopped (pid {pid}{', forced after 5 s' if forced else ''}).")
    return 0


def cmd_status(args):
    st = running()
    if not st:
        other = map_on_port(args.port)
        if other:
            print(f"kaiusap-map: a map ({other}) is running at http://127.0.0.1:{args.port}/. "
                  "It was started some other way, so stop it the way it was started.")
            return 0
        print("kaiusap-map: not running.")
        return 1
    print(f"kaiusap-map: running at {st['url']}{' (example data)' if st.get('demo') else ''} "
          f"(pid {st['pid']}, since {st['started']}). Log: {tilde(str(LOG_FILE))}")
    if st.get("tailnet_url"):
        print(f"kaiusap-map: and on your tailnet at {st['tailnet_url']}")
    return 0


def main():
    ap = argparse.ArgumentParser(
        prog="kaiusap-map" if INSTALLED else None,
        description="Serve the kaiusap session map on localhost.",
        epilog="Commands: run (default) serves in the foreground; start runs it in the background, "
               "detached from the terminal; stop ends that; status reports it.")
    ap.add_argument("command", nargs="?", default="run", choices=["run", "start", "stop", "status"])
    ap.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--interval", type=float, default=3.0, help="seconds between polls (default 3)")
    ap.add_argument("--open", action="store_true", help="open the map in the browser")
    ap.add_argument("--demo", action="store_true", help=argparse.SUPPRESS)  # example data, no kaiusap commands; undocumented
    ap.add_argument("--tailnet", action="store_true",
                    help="also listen on this Mac's Tailscale address, for your own tailnet devices")
    args = ap.parse_args()
    if args.command != "run" and os.name == "nt":
        # They rely on ps, signals and start_new_session, none of which Windows has.
        sys.exit(f"kaiusap-map: {args.command} doesn't work on Windows yet. Run {self_command()} --open in a terminal instead; Ctrl-C stops it.")
    if args.command != "run":
        sys.exit({"start": cmd_start, "stop": cmd_stop, "status": cmd_status}[args.command](args))

    # A background server stops cleanly on SIGTERM.
    def on_term(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, on_term)

    exe = None
    if not args.demo:
        exe = shutil.which("kaiusap")
        if not exe:
            sys.exit("kaiusap-map: kaiusap isn't on the PATH. Install kaiusap.")
        why = kaiusap_too_old(exe)
        if why:
            sys.exit(f"kaiusap-map: {why}.")

    names = []
    if args.tailnet:
        names, why = tailnet()
        if why:
            sys.exit(f"kaiusap-map: --tailnet: {why}.")

    if not args.demo:
        made = create_settings()
        if made:
            path, done = made
            print(f"kaiusap-map: {done} {path}, with the built-in settings commented out", flush=True)

    hub = Hub(exe, max(1.0, args.interval), args.demo)
    handler = make_handler(hub, args.port, names)
    servers = []
    for addr in ["127.0.0.1", *names[:1]]:
        try:
            servers.append(ThreadingHTTPServer((addr, args.port), handler))
        except OSError as e:
            sys.exit(f"kaiusap-map: can't listen on {addr}:{args.port} ({e.strerror}). Pass another --port.")
        servers[-1].daemon_threads = True
    httpd = servers[0]
    for extra in servers[1:]:
        threading.Thread(target=extra.serve_forever, daemon=True).start()
    if not args.demo:
        threading.Thread(target=hub.poller, daemon=True).start()

    url = f"http://127.0.0.1:{args.port}/"
    print(f"kaiusap map{' (example data)' if args.demo else ''}: {url}  (Ctrl-C to stop)", flush=True)
    for h in names[1:2] or names[:1]:
        print(f"  and on your tailnet: http://{h}:{args.port}/", flush=True)
    if args.open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print()
    finally:
        for srv in servers:
            srv.server_close()
        if hub.layouts:
            hub.layouts.flush()


if __name__ == "__main__":
    main()
