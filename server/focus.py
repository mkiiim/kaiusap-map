"""Bring a session's terminal to the front, for the map's POST /api/focus.

Two parts. What's the same everywhere: which tmux sessions a node is attached
to, the ttys of their clients (tmux list-clients only reads, and nothing in
tmux is changed), and how a terminal title names a session. What depends on
the machine: one backend per way of raising windows, each saying whether it can
run here and how it brings forward a tmux session or a titled split. On macOS
that way is each terminal app's own scripting, so today's backends are Ghostty
and Terminal.app, through AppleScript. On Linux it would be the window manager
(KWin, Hyprland, X11 through wmctrl), which can raise any terminal's window by
its title. One more backend opens a session in the app that hosts it (the
Claude desktop app, from kaiusap's `hosts`), through that app's own link; a
host comes before any terminal, since that is where the session runs. On
Windows that app backend is the only one: it opens the Claude app's own
claude:// link to a session through Windows' handler for the scheme, and a
terminal there can't be brought forward yet. On a platform with no backends,
Show in terminal says it isn't available.
"""

import os
import re
import subprocess
import sys
from functools import cached_property

# Targets go to the terminal app as arguments, never into script text, and are
# checked against these patterns first anyway. A tty is macOS's /dev/ttys003 or
# Linux's /dev/pts/3. Each ends in \Z, not $, which also matches before a final newline.
TMUX_NAME = re.compile(r"^[A-Za-z0-9._~-]{1,128}\Z")
TTY = re.compile(r"^/dev/(ttys?[0-9]{1,4}|pts/[0-9]{1,4})\Z")

# A backend's answer: "ok", "none" (no window shows it), "several" (more than
# one titled split matches, so it won't guess), "denied" (the OS refused
# control) or "error: <detail>".


# ---------- the same on every platform ----------

def attached_tmux_sessions(node):
    """The node's attached tmux sessions with valid names, in order, without repeats."""
    return list(dict.fromkeys(p["tmux_session"] for p in node.get("tmux_panes") or []
                              if p.get("attached") and TMUX_NAME.match(p.get("tmux_session") or "")))


# kaiusap reads every pane id and session name from the default-named socket, so ask that one too: plain
# tmux follows $TMUX, and from inside a pane (or with launchd passing TMUX) it would ask a different server.
TMUX = ["tmux", "-L", "default"]


def tmux_client_ttys(session):
    """ttys of the clients attached to a tmux session (list-clients only reads)."""
    p = subprocess.run([*TMUX, "list-clients", "-t", "=" + session, "-F", "#{client_tty}"],
                       capture_output=True, text=True, timeout=5)
    return [t for t in p.stdout.split() if TTY.match(t)] if p.returncode == 0 else []


class TmuxSession:
    """An attached tmux session as the core hands it to every backend: its name, and the ttys of its
    clients, looked up once, the first time a backend asks."""

    def __init__(self, name):
        self.name = name

    @cached_property
    def client_ttys(self):
        return tmux_client_ttys(self.name)


# A provider's title starts with a status glyph (Claude's ✳ or a spinner; Codex's activity) and a space.
GLYPH = re.compile(r"^[^\x20-\x7e]+ ")
ELLIPSIS = re.compile(r"(\.\.\.|…)$")


def title_match(node, title):
    """How a terminal split's title names this session outside tmux: "id" (Codex thread id, exact),
    "name" (the provider session's name), or None."""
    name, sid = node.get("name") or "", node.get("session_id") or ""
    if node.get("provider") == "claude":
        # Claude: "✳ <name>". The glyph is required, so a tmux split titled with the bare name never matches.
        return "name" if name and GLYPH.match(title) and GLYPH.sub("", title, count=1) == name else None
    parts = [GLYPH.sub("", p, count=1).strip() for p in title.split(" | ")]
    for part in parts:
        stem = ELLIPSIS.sub("", part)
        if sid and len(stem) >= 8 and (part == sid or (stem != part and sid.startswith(stem))):
            return "id"
    return "name" if name and name in parts else None


def pick_titled(node, splits):
    """From (split id, title) pairs, the one split whose title names this session: (id, None), or
    (None, "none" | "several"). An exact thread id wins over a name; never guess between several."""
    hits = {"id": [], "name": []}
    for sid, title in splits:
        kind = title_match(node, title)
        if kind:
            hits[kind].append(sid)
    for kind in ("id", "name"):
        if len(hits[kind]) == 1:
            return hits[kind][0], None
        if len(hits[kind]) > 1:
            return None, "several"
    return None, "none"


# ---------- backends ----------

class Backend:
    """One way of raising windows on one platform: a terminal app's scripting (macOS), or a window
    manager that can raise any terminal (Linux). `label` names it to the user; `titles` says whether it
    can find a session outside tmux by its window's or split's title; `opens` says whether it can bring
    forward an app that hosts a session itself, by that app's own id for the session."""
    label = ""
    titles = False
    opens = False
    # Whether an app is opened by its bundle id (macOS), so a host without one is passed over; on Windows the
    # app has none, and a host is opened by its link alone.
    needs_id = True
    # The macOS app bundle's name ("Terminal" for Terminal.app), so a surface's terminal app, found above its
    # process, picks its backend.
    bundle = None
    # The sentence after "<OS> didn't allow the map server to control <apps>."
    os_name = ""
    permission_help = ""

    def available(self):
        """True when this app runs on this machine now."""
        raise NotImplementedError

    def focus_tmux(self, tmux):
        """Bring forward the window showing this TmuxSession, from its name or its client ttys."""
        raise NotImplementedError

    def focus_titled(self, node):
        """Bring forward the one split titled with this session (only when `titles`)."""
        return "none"

    def focus_tty(self, tty):
        """Bring forward the tab whose tty this is; None when this app can't find a tab by its tty."""
        return None

    def focus_session(self, node):
        """Bring forward the app hosting this session, on that session (only when `opens`). Answer
        "none" when the node has no host this backend can open, so the core goes on to the other ways."""
        return "none"

    def label_for(self, node):
        """The name to give the user for this node's window; a host backend names the host."""
        return self.label


OSA_TIMEOUT = 10


def osa(script, *args):
    """Run an AppleScript with argv items. Returns its output ("ok", "none", a listing), "denied", or
    "error: " and what macOS said."""
    p = subprocess.run(["osascript", "-e", script, *args], capture_output=True,
                       text=True, timeout=OSA_TIMEOUT)
    if p.returncode != 0:
        # -1743: the user hasn't allowed this program to control the app.
        return "denied" if "-1743" in p.stderr or "Not authorized" in p.stderr else "error: " + p.stderr.strip()[:200]
    return p.stdout.strip()


class MacBackend(Backend):
    os_name = "macOS"
    permission_help = "Allow it in System Settings > Privacy & Security > Automation, then try again."
    process = ""

    def available(self):
        """True when a process with this exact name runs. Checked first, because `tell application`
        launches an app that isn't running. (`pgrep -q` is BSD's; Linux's pgrep has no -q.)"""
        return subprocess.run(["pgrep", "-xq", self.process], timeout=5).returncode == 0


# Ghostty 1.3+ scripting: each terminal surface (split) has a name, which tmux
# sets to the session name (set-titles on, set-titles-string "#S").
GHOSTTY_FOCUS = """
on run argv
  set target to item 1 of argv
  tell application "Ghostty"
    repeat with w in windows
      repeat with t in tabs of w
        repeat with term in terminals of t
          if name of term is target then
            focus term
            activate
            return "ok"
          end if
        end repeat
      end repeat
    end repeat
  end tell
  return "none"
end run
"""
# A session outside tmux: list every split's id and title (ids are Ghostty's own
# UUIDs), match in Python, then focus the one split by id.
GHOSTTY_LIST = """
tell application "Ghostty"
  set out to {}
  repeat with t in terminals
    set end of out to (id of t) & (ASCII character 31) & (name of t)
  end repeat
  set AppleScript's text item delimiters to linefeed
  return out as text
end tell
"""
GHOSTTY_FOCUS_ID = """
on run argv
  tell application "Ghostty"
    set matches to (terminals whose id is (item 1 of argv))
    if (count of matches) is 0 then return "none"
    focus (item 1 of matches)
    activate
    return "ok"
  end tell
end run
"""
GHOSTTY_ID = re.compile(r"^[0-9A-Fa-f-]{36}\Z")


class GhosttyMac(MacBackend):
    label, process, titles, bundle = "Ghostty", "ghostty", True, "Ghostty"

    def focus_tmux(self, tmux):
        return osa(GHOSTTY_FOCUS, tmux.name)

    def focus_titled(self, node):
        listing = osa(GHOSTTY_LIST)
        if listing == "denied" or listing.startswith("error:"):
            return listing
        splits = [(tid, title) for tid, _, title in (line.partition("\x1f") for line in listing.splitlines())
                  if GHOSTTY_ID.match(tid)]
        tid, why = pick_titled(node, splits)
        return osa(GHOSTTY_FOCUS_ID, tid) if tid else why


# Terminal.app: match the tab whose tty is the tmux client's tty.
TERMINAL_FOCUS = """
on run argv
  set target to item 1 of argv
  tell application "Terminal"
    repeat with w in windows
      repeat with t in tabs of w
        if tty of t is target then
          set selected of t to true
          set index of w to 1
          activate
          return "ok"
        end if
      end repeat
    end repeat
  end tell
  return "none"
end run
"""


class TerminalMac(MacBackend):
    label, process, bundle = "Terminal", "Terminal", "Terminal"

    def focus_tty(self, tty):
        return osa(TERMINAL_FOCUS, tty)

    def focus_tmux(self, tmux):
        failed = None
        for tty in tmux.client_ttys:
            r = self.focus_tty(tty)
            if r in ("ok", "denied"):
                return r
            if r.startswith("error:"):
                failed = failed or r
        return failed or "none"


# A session's host, from kaiusap's `hosts`: apps, editors or pages, preferred first. The map
# opens only an app, only by its bundle id, and only with a link in a scheme of the app's own: never a
# file, web or script URL, whatever kaiusap says. The link goes to `open` as an argument, never a shell.
BUNDLE_ID = re.compile(r"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+\Z")
LINK = re.compile(r"^([a-z][a-z0-9+.-]{0,31}):[\x21-\x7e]{1,480}\Z")
REFUSED_SCHEMES = {"file", "http", "https", "javascript", "data", "about", "ftp", "blob", "vbscript"}


def safe_link(link):
    """The link when it's one the map may hand to an app, else None."""
    m = LINK.match(link) if isinstance(link, str) else None
    return link if m and m.group(1) not in REFUSED_SCHEMES else None


def host_of(node, needs_id=True):
    """The first host the map can open: an app with a valid bundle id. Its link is kept only when safe;
    without one the app is brought forward but not on the session. Where apps have no bundle id (Windows,
    `needs_id` False), an app whose link is a Claude app link to a session, which is all there is to open."""
    for h in node.get("hosts") or []:
        if not (isinstance(h, dict) and h.get("kind") == "app"):
            continue
        if needs_id and BUNDLE_ID.match(h.get("app_id") or ""):
            return {**h, "link": safe_link(h.get("link"))}
        if not needs_id and claude_link(h.get("link")):
            return {**h, "link": h["link"]}
    return None


# The Claude app's links to a session, the only links the map opens where an app has no bundle id (Windows):
# kaiusap's resume link, by Claude Code's session id (a lowercase UUID), or the app's own continue link. Windows
# hands a link to the program registered for its scheme on that program's command line, so everything after
# the session is held to plain query words: no quotes, spaces, percent signs or shell characters.
CLAUDE_LINK = re.compile(r"claude://(resume\?session=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
                         r"|code/continue\?session=[A-Za-z0-9_.~-]{1,128}(&[A-Za-z0-9_.~-]{1,64}=[A-Za-z0-9_.~-]{0,128}){0,8})")


def claude_link(link):
    """The link when it passes the map's link checks and is a Claude app link to a session, else None."""
    return link if safe_link(link) and CLAUDE_LINK.fullmatch(link) else None


# A session popped out of the Claude desktop app into its own window: that window is titled with the
# session's name, as kaiusap reports it, while the main window is titled with the app's (seen live
# 2026-11-21). Raise the one window with that title, un-minimised, through System Events, which needs
# Accessibility access. "none" when there's no such window, "several" when the title is ambiguous.
POPOUT_RAISE = """
on run argv
  set target to item 1 of argv
  tell application "System Events"
    set ps to (processes whose bundle identifier is (item 2 of argv))
    if (count of ps) is 0 then return "none"
    tell item 1 of ps
      set ws to (windows whose name is target)
      if (count of ws) is 0 then return "none"
      if (count of ws) > 1 then return "several"
      set w to item 1 of ws
      if value of attribute "AXMinimized" of w is true then set value of attribute "AXMinimized" of w to false
      perform action "AXRaise" of w
      set frontmost to true
    end tell
  end tell
  return "ok"
end run
"""


class HostMac(MacBackend):
    """An app that hosts the session itself (the Claude desktop app), opened by its bundle id: on the
    session through the app's link when it has one, else just brought forward. `open -b` launches an
    app that isn't running, which is what's wanted: the Claude app reopens an ended session from its
    link (seen live 2026-11-16). A session popped out into its own window is raised there first, since
    the link would switch the main window to it instead."""
    label, opens = "the app", True

    def available(self):
        return True

    def label_for(self, node):
        h = host_of(node)
        return (h and h.get("name")) or self.label

    def raise_popout(self, node, h):
        """True when the session's own pop-out window came forward. Anything else (no pop-out, two
        windows with its title, no Accessibility access, an error) leaves it to the link."""
        name = node.get("name")
        if not (h.get("pid") and isinstance(name, str) and name.strip() and name != h.get("name")):
            return False
        try:
            return osa(POPOUT_RAISE, name, h["app_id"]) == "ok"
        except subprocess.TimeoutExpired:
            return False

    def focus_session(self, node):
        h = host_of(node)
        if not h:
            return "none"
        if self.raise_popout(node, h):
            return "ok"
        args = ["open", "-b", h["app_id"]] + ([h["link"]] if h["link"] else [])
        p = subprocess.run(args, capture_output=True, text=True, timeout=OSA_TIMEOUT)
        return "ok" if p.returncode == 0 else "error: " + (p.stderr.strip()[:200] or f"open exited {p.returncode}")


class HostWin(Backend):
    """The Claude desktop app on Windows, which has no bundle id: opened on the session through its own
    claude:// link, handed to the program Windows has registered for the scheme (os.startfile, never a
    shell), and only when the link is one of the app's links to a session. Like `open -b`, that starts the
    app when it isn't running. A session popped out into its own window isn't raised first, as it is on
    macOS: the link switches the main window to it."""
    label, opens, needs_id, os_name = "the app", True, False, "Windows"

    def available(self):
        return True

    def label_for(self, node):
        h = host_of(node, needs_id=False)
        return (h and h.get("name")) or self.label

    def focus_session(self, node):
        h = host_of(node, needs_id=False)
        if not h:
            return "none"
        try:
            os.startfile(h["link"])
        except OSError as e:
            return "error: " + (str(e).strip()[:200] or "Windows couldn't open the link")
        return "ok"


# Each platform with backends: its name for people, and its backends in the order they're tried.
PLATFORMS = {
    "darwin": ("macOS", lambda: [HostMac(), GhosttyMac(), TerminalMac()]),
    "win32": ("Windows", lambda: [HostWin()]),
}


def backends_for(platform):
    """The backends to try on this platform, in order; none on a platform without any."""
    entry = PLATFORMS.get(platform)
    return entry[1]() if entry else []


BACKENDS = backends_for(sys.platform)


# ---------- the action ----------

def terminals(backends):
    """The backends that bring a terminal window forward (not an app's)."""
    return [b for b in backends if not b.opens]


def unavailable():
    names = " and ".join(name for name, make in PLATFORMS.values() if terminals(make()))
    return False, "Not available", f"Bringing a session's window to the front works only on {names} for now."


def no_terminals(backends):
    """The answer where the map can open an app but bring no terminal forward (Windows)."""
    os_name = backends[0].os_name
    return False, "Not available", (f"The map can't bring {os_name} terminals forward yet: switch to the terminal "
                                    "yourself. It can open a session in the Claude app.")


def unavailable_reason(backends=None):
    """Why Show in terminal can't work on this machine, for the map to show up front; None when it can."""
    backends = BACKENDS if backends is None else backends
    if not backends:
        return unavailable()[2]
    return None if terminals(backends) else no_terminals(backends)[2]


def app_unavailable_reason(backends=None):
    """Why opening a session in its desktop app can't work on this machine; None when it can."""
    backends = BACKENDS if backends is None else backends
    return None if any(b.opens for b in backends) else unavailable()[2]


def app_by_link(backends=None):
    """True where the map opens an app by its Claude app link alone, with no bundle id (Windows)."""
    backends = BACKENDS if backends is None else backends
    opening = [b for b in backends if b.opens]
    return bool(opening) and not any(b.needs_id for b in opening)


def denied(backends):
    apps = " and ".join(dict.fromkeys(b.label for b in backends))
    return False, "Needs permission", f"{backends[0].os_name} didn't allow the map server to control {apps}. {backends[0].permission_help}"


def failed(b, r):
    """An AppleScript that failed for a reason other than permission: say so, with macOS's words, rather than
    report no window, since the window may well be there."""
    return False, f"{b.label} didn't answer", f"macOS couldn't ask {b.label} for its windows: {r[6:].strip()}"


def focus_terminal(node, backends=None):
    """Bring the node's terminal to the front. Returns (ok, short, message): a
    few words for under the button and the full sentence for its tooltip."""
    backends = BACKENDS if backends is None else backends
    if not backends:
        return unavailable()
    hosted = focus_host(node, backends)
    if hosted:
        return hosted
    if not terminals(backends):
        return no_terminals(backends)
    names = attached_tmux_sessions(node)
    if not names:
        return focus_outside_tmux(node, backends)
    return focus_tmux_sessions(names, backends)


def focus_tmux_sessions(names, backends):
    """Bring forward a terminal showing the first of these attached tmux sessions that one shows."""
    refused, errors = [], []
    for name in names:
        tmux = TmuxSession(name)
        for b in backends:
            if not b.opens and b.available():
                r = b.focus_tmux(tmux)
                if r == "ok":
                    return True, f"Shown in {b.label}", f"Brought {b.label}'s {name} to the front."
                if r == "denied":
                    refused.append(b)
                elif r.startswith("error:"):
                    errors.append((b, r))
    if refused:
        return denied(refused)
    if errors:
        return failed(*errors[0])
    apps = " or ".join(b.label for b in backends if not b.opens)
    return False, "No window found", f"No {apps} window shows tmux session {names[0]}."


def focus_host(node, backends):
    """An app that hosts the session itself comes first, even over an attached tmux pane. None when no
    backend can open this node's host, so the core goes on to the terminals."""
    label = node.get("name") or node.get("session_id") or "this session"
    for b in backends:
        if b.opens and b.available():
            r = b.focus_session(node)
            app = b.label_for(node)
            if r == "ok":
                h = host_of(node, b.needs_id)
                on = h and h["link"] and h.get("link_opens") == "session"
                return (True, f"Shown in {app}", f"Brought {app} to the front on {label}.") if on \
                    else (True, f"Opened {app}", f"Brought {app} to the front.")
            if r == "denied":
                return denied([b])
            if r.startswith("error:"):
                return False, f"{app} didn't open", f"{b.os_name} couldn't open {app}: {r[6:].strip()}"
    return None


def focus_outside_tmux(node, backends):
    """A session outside tmux and outside any host: a terminal split found by its title."""
    label = node.get("name") or node.get("session_id") or "this session"
    titled = [b for b in backends if b.titles]
    if not titled:
        return unavailable()
    apps = " or ".join(b.label for b in titled)
    running = [b for b in titled if b.available()]
    if not running:
        return False, "No window found", (f"Outside tmux the map can only find a session in {apps}, by its title, "
                                          f"and {apps} isn't running.")
    errors = []
    for b in running:
        r = b.focus_titled(node)
        if r == "ok":
            return True, f"Shown in {b.label}", f"Brought {b.label}'s {label} to the front."
        if r == "denied":
            return denied([b])
        if r == "several":
            return False, "Several windows", f"More than one {b.label} split is titled {label}, so the map won't guess which."
        if r.startswith("error:"):
            errors.append((b, r))
    if errors:
        return failed(*errors[0])
    hint = (" Codex shows its name in the title only with thread-name (default) or thread-id in [tui] terminal_title."
            if node.get("provider") == "codex" else "")
    return False, "No window found", (f"No {apps} split is titled with {label}. Outside tmux the map finds a session only "
                                      f"in {apps}, by its title.{hint}")


# ---------- one surface ----------
# kaiusap lists each live process running a Claude session as a surface (SPEC §6.11): the Claude desktop app's
# ("app"), a terminal's ("terminal", maybe in a tmux pane), or one in the background. The page names the one
# clicked by its pid and start time; the server finds it in a row it has just re-read, never in what the page sent.

def surface_ref(v):
    """The page's surface as (pid, process_started_at); None when it sent none (the old way), and False when what
    it sent can't name a process, which then matches none."""
    if not isinstance(v, dict):
        return None
    pid, at = v.get("pid"), v.get("process_started_at")
    if type(pid) is not int or pid <= 0 or not (at is None or (isinstance(at, str) and len(at) <= 40)):
        return False
    return pid, at


def find_surface(node, ref):
    """The node's surface with the same pid and start time, or None. A pid alone could be a later process."""
    pid, at = ref
    return next((s for s in node.get("surfaces") or [] if isinstance(s, dict)
                 and type(s.get("pid")) is int and s["pid"] == pid and s.get("process_started_at") == at), None)


# A macOS app's outermost bundle in a program's path: "Visual Studio Code" for one of its helpers.
APP_BUNDLE = re.compile(r"^.*?/([^/]+)\.app/")


def terminal_app(pid):
    """The name of the app whose process the terminal process `pid` runs under ("Terminal", "Ghostty", "iTerm"),
    from one `ps` read of every process's parent and program; None when no app is found above it. The process
    itself is skipped: Claude's own binary can sit in a bundle of its own."""
    p = subprocess.run(["ps", "-A", "-o", "pid=,ppid=,comm="], capture_output=True, text=True, timeout=5)
    if p.returncode != 0:
        return None
    rows = {}
    for line in p.stdout.splitlines():
        parts = line.split(None, 2)
        if len(parts) == 3 and parts[0].isdigit() and parts[1].isdigit():
            rows[int(parts[0])] = (int(parts[1]), parts[2])
    current = rows.get(pid, (None,))[0]
    for _ in range(64):
        if current is None or current <= 1 or current not in rows:
            return None
        parent, program = rows[current]
        m = APP_BUNDLE.match(program)
        if m:
            return m.group(1)
        current = parent
    return None


GONE = (False, "No longer open there", "That process has ended or restarted since the map last updated. "
        "The map shows where it's open now in a moment; try again from there.")


def focus_surface(node, surface, backends=None):
    """Bring forward the one surface the page picked, as (pid, process_started_at), from the node's surfaces as
    kaiusap gives them now. Returns (ok, short, message, reason): reason is "surface_gone" when that process is
    no longer among them, else None. A node whose surfaces kaiusap can't tell now goes the old way."""
    backends = BACKENDS if backends is None else backends
    if node.get("surfaces") is None:
        return (*focus_terminal(node, backends), None)
    s = find_surface(node, surface) if surface else None
    if not s:
        return (*GONE, "surface_gone")
    return (*surface_answer(node, s, backends), None)


def detached_pane(s):
    """True when a tmux surface's pane is known to have no client attached (kaiusap's attached false). Unknown
    (null) is not detached: it goes the usual way."""
    pane = s.get("tmux_pane")
    return s.get("kind") == "terminal" and isinstance(pane, dict) and pane.get("attached") is False


def surface_answer(node, s, backends):
    label = node.get("name") or node.get("session_id") or "this session"
    kind = s.get("kind")
    if kind == "background":
        return False, "In the background", ("Running in the background: there's no window to bring forward. "
                                            "Its command attaches to it in a terminal.")
    if detached_pane(s):
        # No terminal shows it, so there's nothing to raise on any machine: its attach line is the way back.
        return False, "Not attached", (f"tmux session {s['tmux_pane'].get('tmux_session')} isn't attached to any terminal, "
                                       "so there's no window to bring forward. Copy its attach line to open it in a terminal.")
    if not backends:
        return unavailable()
    if kind == "app":
        hosted = focus_host({**node, "hosts": [s.get("host")]}, backends)
        return hosted or (False, "No window found", f"The map can't open the app running {label}.")
    if kind != "terminal":
        return False, "No window found", f"The map doesn't know how to bring forward {label} there."
    if not terminals(backends):
        return no_terminals(backends)
    pane = s.get("tmux_pane")
    if isinstance(pane, dict):
        name = pane.get("tmux_session")
        if not (isinstance(name, str) and TMUX_NAME.match(name)):
            return False, "No window found", f"The map can't use tmux session name {name!r}."
        if not pane.get("attached"):
            return False, "Not attached", f"No terminal is attached to tmux session {name}. Its command attaches to it."
        return focus_tmux_sessions([name], backends)
    return focus_terminal_app(node, s, backends, label)


def focus_terminal_app(node, s, backends, label):
    """A terminal surface outside tmux: the terminal app found above its process, then its tab by tty (Terminal)
    or its split by title (Ghostty)."""
    app = terminal_app(s["pid"])
    if not app:
        return False, "No window found", f"The map couldn't tell which terminal app runs {label}."
    b = next((b for b in backends if b.bundle == app), None)
    if not b:
        return False, "Not supported", f"{label} is open in {app}, which the map can't bring forward. Switch to {app} yourself."
    if not b.available():
        return False, "No window found", f"{label} is open in {b.label}, but {b.label} isn't running."
    tty = s.get("tty")
    r = b.focus_tty(tty) if isinstance(tty, str) and TTY.match(tty) else None
    where = f"tab is on {tty}"
    if r is None:
        if not b.titles:
            return False, "No window found", f"The map can find {label}'s {b.label} window only by its tty, which kaiusap didn't give."
        r, where = b.focus_titled(node), f"split is titled with {label}"
    if r == "ok":
        return True, f"Shown in {b.label}", f"Brought {b.label}'s {label} to the front."
    if r == "denied":
        return denied([b])
    if r == "several":
        return False, "Several windows", f"More than one {b.label} split is titled {label}, so the map won't guess which."
    if r.startswith("error:"):
        return failed(b, r)
    return False, "No window found", f"No {b.label} {where}."


# ---------- the app a session nothing has open in ----------
# kaiusap's open_in_app: for a Claude session no process runs (surfaces []), the Claude desktop app, when it started
# the session at least once, with the link that reopens it there. Read from the row re-read at click time: the
# session may have been opened somewhere since the map last updated, and then no second process is started.

GONE_APP = "open_in_app_gone"


def focus_open_in_app(node, backends=None):
    """Open the session in the app kaiusap's open_in_app names, through its link. Returns (ok, short, message,
    reason): reason is "open_in_app_gone" when the row no longer offers it (opened meanwhile, kaiusap can't tell
    now, or it isn't offered at all), else None."""
    backends = BACKENDS if backends is None else backends
    label = node.get("name") or node.get("session_id") or "this session"
    surfaces, h = node.get("surfaces"), node.get("open_in_app")
    if isinstance(surfaces, list) and surfaces:
        return False, "Open already", (f"{label} has been opened since the map last updated, so the map won't open it a "
                                       "second time. The map shows where it's open in a moment; go there instead."), GONE_APP
    if surfaces != [] or not isinstance(h, dict):
        why = ("kaiusap can't tell now whether it's open somewhere, so the map won't open it a second time."
               if surfaces is None else f"kaiusap no longer offers to open {label} in an app.")
        return False, "Not offered", why, GONE_APP
    app = h.get("name") if isinstance(h.get("name"), str) and h["name"].strip() else "the app"
    if not (safe_link(h.get("link")) and h.get("link_opens") == "session"):
        return False, "No link", f"kaiusap gives no link that opens {label} in {app}, so the map won't open it.", None
    if not backends:
        return (*unavailable(), None)
    # Nothing runs the session, so there's no pop-out window to raise: the link alone.
    opened = focus_host({**node, "hosts": [{**h, "pid": None}]}, backends)
    if not opened:
        if app_by_link(backends):
            return False, "Can't open", (f"The map opens {app} here only through its claude:// link to a session, "
                                         f"and kaiusap gives another kind of link for {label}."), None
        return False, "Can't open", f"The map can't open {app}: kaiusap gives no app id it can open it by.", None
    if opened[0]:
        return True, f"Opened in {app}", f"Opened {label} in {app}.", None
    return (*opened, None)
