"""Tests for focus.py's way to one surface: every process it would start is faked, so nothing on this machine is
asked or raised. Standard library only; run from the repo with: python3 -m unittest discover tests"""

import json
import socket
import subprocess
import sys
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))
import focus  # noqa: E402
import kaiusap_map as km  # noqa: E402

START = "2026-12-16T22:28:16Z"
CLAUDE = "com.anthropic.claudefordesktop"
LINK = "claude://code/continue?session=local_0f3c9a2e&source=desktop_action"


class Machine:
    """A fake for subprocess.run: which apps run, what each AppleScript answers, tmux's clients, and `ps`'s
    process table. Records every call."""

    def __init__(self, running=("ghostty", "Terminal"), osa=None, clients=None, ps=""):
        self.running, self.osa, self.clients, self.ps = set(running), osa or {}, clients or {}, ps
        self.calls = []

    def __call__(self, args, **kw):
        self.calls.append(list(args))
        out, code = "", 0
        if args[0] == "pgrep":
            code = 0 if args[-1] in self.running else 1
        elif args[0] == "osascript":
            out = self.osa.get(args[2], lambda a: "none")(args[3:])
        elif args[0] == "tmux":
            out = "\n".join(self.clients.get(args[args.index("-t") + 1].lstrip("="), []))
        elif args[0] == "ps":
            out = self.ps
        elif args[0] != "open":
            raise AssertionError(f"unexpected command {args}")
        return subprocess.CompletedProcess(args, code, out, "")

    def scripts(self):
        return [c[2] for c in self.calls if c[0] == "osascript"]


def tree(app_program):
    """A process table: Claude (500) under a shell (400) under login (300) under the terminal app (200)."""
    return "\n".join(["    1     0 /sbin/launchd", f"  200     1 {app_program}", "  300   200 /usr/bin/login",
                      "  400   300 -zsh", "  500   400 /Users/x/.local/share/claude/versions/2.1.0/claude"])


TERMINAL_APP = "/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal"
GHOSTTY_APP = "/Applications/Ghostty.app/Contents/MacOS/ghostty"
ITERM_APP = "/Applications/iTerm.app/Contents/MacOS/iTerm2"


def surface(kind="terminal", pid=500, at=START, tty=None, pane=None, host=None, command=None):
    return {"kind": kind, "pid": pid, "process_started_at": at, "tty": tty, "tmux_pane": pane, "host": host,
            "command": command}


def node(*surfaces, **more):
    return {"provider": "claude", "session_id": "s1", "session_key": "claude:s1", "name": "atlas",
            "tmux_panes": [], "hosts": [], "surfaces": list(surfaces), **more}


def backends():
    return [focus.HostMac(), focus.GhosttyMac(), focus.TerminalMac()]


class Surface(unittest.TestCase):

    def go(self, n, ref, machine):
        with mock.patch.object(focus.subprocess, "run", machine):
            return focus.focus_surface(n, ref, backends())

    def test_matched_by_pid_and_start(self):
        """Two processes run the session; the one with the page's pid and start time is the one brought forward."""
        m = Machine(osa={focus.TERMINAL_FOCUS: lambda a: "ok" if a == ["/dev/ttys004"] else "none"}, ps=tree(TERMINAL_APP))
        n = node(surface(pid=499, at="2026-12-16T20:00:00Z", tty="/dev/ttys003"), surface(tty="/dev/ttys004"))
        ok, short, msg, reason = self.go(n, (500, START), m)
        self.assertEqual((ok, short, reason), (True, "Shown in Terminal", None))
        self.assertEqual([c[3:] for c in m.calls if c[0] == "osascript"], [["/dev/ttys004"]])

    def test_stale_surface(self):
        """The pid is there but started at another time: a later process with a reused pid, so nothing is raised."""
        m = Machine(ps=tree(TERMINAL_APP))
        n = node(surface(tty="/dev/ttys004"))
        ok, short, msg, reason = self.go(n, (500, "2026-12-16T21:00:00Z"), m)
        self.assertEqual((ok, short, reason), (False, "No longer open there", "surface_gone"))
        self.assertEqual(m.calls, [])
        self.assertEqual(self.go(node(), (500, START), m)[3], "surface_gone")  # no surfaces open any more

    def test_malformed_ref_is_gone(self):
        self.assertIsNone(focus.surface_ref(None))
        self.assertIsNone(focus.surface_ref("500"))
        self.assertEqual(focus.surface_ref({"pid": 500, "process_started_at": START}), (500, START))
        for bad in ({"pid": "500"}, {"pid": True}, {"pid": -1}, {"pid": 5, "process_started_at": 3}):
            with self.subTest(bad=bad):
                self.assertIs(focus.surface_ref(bad), False)
                self.assertEqual(self.go(node(surface()), focus.surface_ref(bad), Machine())[3], "surface_gone")

    def test_tmux_pane(self):
        """The surface's own tmux session, not the row's attached one."""
        pane = {"pane": "7@42:%1", "tmux_session": "work", "attached": True, "trusted": None}
        m = Machine(running={"Terminal"}, clients={"work": ["/dev/ttys009"], "other": ["/dev/ttys001"]},
                    osa={focus.TERMINAL_FOCUS: lambda a: "ok" if a == ["/dev/ttys009"] else "none"})
        n = node(surface(pane=pane, command="tmux -L default attach -t '=work'"),
                 tmux_panes=[{"tmux_session": "other", "attached": True}])
        ok, short, msg, _ = self.go(n, (500, START), m)
        self.assertEqual((ok, short), (True, "Shown in Terminal"))
        self.assertIn("work", msg)
        self.assertIn(["tmux", "-L", "default", "list-clients", "-t", "=work", "-F", "#{client_tty}"], m.calls)
        self.assertFalse(any(c[0] == "tmux" and "=other" in c for c in m.calls))
        self.assertFalse(any(c[0] == "ps" for c in m.calls))

    def test_tmux_pane_not_attached(self):
        m = Machine()
        n = node(surface(pane={"tmux_session": "work", "attached": False, "trusted": None}))
        self.assertEqual(self.go(n, (500, START), m)[:2], (False, "Not attached"))
        self.assertEqual(m.calls, [])

    def test_terminal_app_by_tty(self):
        m = Machine(osa={focus.TERMINAL_FOCUS: lambda a: "ok"}, ps=tree(TERMINAL_APP))
        ok, short, msg, _ = self.go(node(surface(tty="/dev/ttys003")), (500, START), m)
        self.assertEqual((ok, short), (True, "Shown in Terminal"))
        self.assertEqual([c for c in m.calls if c[0] == "osascript"], [["osascript", "-e", focus.TERMINAL_FOCUS, "/dev/ttys003"]])

    def test_terminal_app_no_tab(self):
        m = Machine(ps=tree(TERMINAL_APP))
        self.assertEqual(self.go(node(surface(tty="/dev/ttys003")), (500, START), m)[:3],
                         (False, "No window found", "No Terminal tab is on /dev/ttys003."))

    def test_ghostty_by_title(self):
        """Ghostty can't be asked by tty: its split titled with the session's name, as outside tmux today."""
        split = "0F3C9A2E-0000-4000-8000-000000000001"
        m = Machine(ps=tree(GHOSTTY_APP), osa={
            focus.GHOSTTY_LIST: lambda a: f"{split}\x1f✳ atlas\nAB3C9A2E-0000-4000-8000-000000000002\x1f✳ other",
            focus.GHOSTTY_FOCUS_ID: lambda a: "ok" if a == [split] else "none"})
        ok, short, msg, _ = self.go(node(surface(tty="/dev/ttys003")), (500, START), m)
        self.assertEqual((ok, short), (True, "Shown in Ghostty"))
        self.assertEqual(m.scripts(), [focus.GHOSTTY_LIST, focus.GHOSTTY_FOCUS_ID])

    def test_unsupported_terminal_app(self):
        m = Machine(ps=tree(ITERM_APP))
        ok, short, msg, _ = self.go(node(surface(tty="/dev/ttys003")), (500, START), m)
        self.assertEqual((ok, short), (False, "Not supported"))
        self.assertIn("iTerm", msg)
        self.assertEqual(m.scripts(), [])

    def test_no_app_above_the_process(self):
        m = Machine(ps="    1     0 /sbin/launchd\n  400     1 -zsh\n  500   400 claude")
        self.assertEqual(self.go(node(surface(tty="/dev/ttys003")), (500, START), m)[:2], (False, "No window found"))

    def test_app_link(self):
        """The surface's own host, though the row's hosts is empty (the session last started in a terminal)."""
        host = {"kind": "app", "app": "claude-desktop", "name": "Claude", "app_id": CLAUDE, "pid": None, "link": LINK,
                "link_opens": "session"}
        m = Machine()
        ok, short, msg, _ = self.go(node(surface("app", host=host), surface(tty="/dev/ttys003", pid=501)), (500, START), m)
        self.assertEqual((ok, short), (True, "Shown in Claude"))
        self.assertEqual([c for c in m.calls if c[0] == "open"], [["open", "-b", CLAUDE, LINK]])

    def test_app_unsafe_link_is_not_opened(self):
        host = {"kind": "app", "name": "Claude", "app_id": CLAUDE, "link": "https://example.com/", "link_opens": "session"}
        m = Machine()
        self.assertEqual(self.go(node(surface("app", host=host)), (500, START), m)[:2], (True, "Opened Claude"))
        self.assertEqual([c for c in m.calls if c[0] == "open"], [["open", "-b", CLAUDE]])

    def test_background(self):
        m = Machine()
        n = node(surface("background", command="claude attach job12345"))
        self.assertEqual(self.go(n, (500, START), m)[:2], (False, "In the background"))
        self.assertEqual(m.calls, [])

    def test_unknown_surfaces_go_the_old_way(self):
        """kaiusap can't tell now (null surfaces): the session's way back as before, not "no longer open"."""
        m = Machine(running={"Terminal"}, clients={"work": ["/dev/ttys009"]}, osa={focus.TERMINAL_FOCUS: lambda a: "ok"})
        n = node(tmux_panes=[{"tmux_session": "work", "attached": True}], surfaces=None)
        self.assertEqual(self.go(n, (500, START), m), (True, "Shown in Terminal", "Brought Terminal's work to the front.", None))

    def test_tmux_uses_the_default_socket(self):
        """kaiusap's pane ids and session names come from the default-named socket: every tmux call names it, so
        $TMUX (the map started inside another server's pane) can't send it elsewhere."""
        m = Machine(running={"Terminal"}, clients={"work": ["/dev/ttys009"]}, osa={focus.TERMINAL_FOCUS: lambda a: "ok"})
        n = node(tmux_panes=[{"tmux_session": "work", "attached": True}], surfaces=None)
        self.assertTrue(self.go(n, (500, START), m)[0])
        tmux = [c for c in m.calls if c[0] == "tmux"]
        self.assertTrue(tmux)
        for c in tmux:
            self.assertEqual(c[1:3], ["-L", "default"])

    def test_no_backends(self):
        self.assertEqual(focus.focus_surface(node(surface(tty="/dev/ttys003")), (500, START), [])[:2], (False, "Not available"))


class OpenInApp(unittest.TestCase):
    """A session nothing has open, reopened in the app kaiusap's open_in_app names, from the row re-read at click time."""

    HOST = {"kind": "app", "app": "claude-desktop", "name": "Claude", "app_id": CLAUDE, "path": None, "pid": None,
            "session_id": "local_0f3c9a2e", "link": LINK, "link_opens": "session", "window": None, "archived": None}

    def go(self, n, machine, bs=None):
        with mock.patch.object(focus.subprocess, "run", machine):
            return focus.focus_open_in_app(n, backends() if bs is None else bs)

    def test_link_opened(self):
        m = Machine()
        n = node(open_in_app=self.HOST, command="claude --resume s1")
        self.assertEqual(self.go(n, m), (True, "Opened in Claude", "Opened atlas in Claude.", None))
        self.assertEqual(m.calls, [["open", "-b", CLAUDE, LINK]])

    def test_no_popout_raised(self):
        """Nothing runs the session, so no window of its own is looked for, even with a pid in the row."""
        m = Machine()
        self.assertTrue(self.go(node(open_in_app={**self.HOST, "pid": 900}), m)[0])
        self.assertEqual(m.scripts(), [])

    def test_resume_link(self):
        """The link that resumes by Claude Code's session id, when the app's own id for it isn't known."""
        link = "claude://resume?session=0f3c9a2e-1b2c-4d5e-8f90-0123456789ab"
        m = Machine()
        self.assertTrue(self.go(node(open_in_app={**self.HOST, "session_id": None, "link": link}), m)[0])
        self.assertEqual(m.calls, [["open", "-b", CLAUDE, link]])

    def test_opened_meanwhile(self):
        """A surface has opened since the map last updated: no second process, and the page is told it's stale."""
        m = Machine()
        n = node(surface(tty="/dev/ttys003"), open_in_app=self.HOST)
        ok, short, msg, reason = self.go(n, m)
        self.assertEqual((ok, short, reason), (False, "Open already", "open_in_app_gone"))
        self.assertEqual(m.calls, [])

    def test_no_longer_offered(self):
        m = Machine()
        for n in (node(open_in_app=None), node(open_in_app=self.HOST, surfaces=None), node(open_in_app="claude://x")):
            with self.subTest(n=n):
                ok, short, msg, reason = self.go(n, m)
                self.assertEqual((ok, short, reason), (False, "Not offered", "open_in_app_gone"))
        self.assertEqual(m.calls, [])

    def test_null_or_unsafe_link_is_not_opened(self):
        """No link (a session id that isn't a UUID) or one the map won't hand over: the app isn't opened at all, since
        it would only come forward, not on the session."""
        m = Machine()
        for h in ({**self.HOST, "link": None, "link_opens": None}, {**self.HOST, "link": "https://example.com/"},
                  {**self.HOST, "link_opens": None}):
            with self.subTest(h=h):
                self.assertEqual(self.go(node(open_in_app=h), m)[:2], (False, "No link"))
        self.assertEqual(m.calls, [])

    def test_no_app_id(self):
        m = Machine()
        self.assertEqual(self.go(node(open_in_app={**self.HOST, "app_id": None}), m)[:2], (False, "Can't open"))
        self.assertEqual(m.calls, [])

    def test_open_fails(self):
        def run(args, **kw):
            return subprocess.CompletedProcess(args, 1, "", "LSOpenURLsWithRole() failed")
        with mock.patch.object(focus.subprocess, "run", run):
            ok, short, msg, reason = focus.focus_open_in_app(node(open_in_app=self.HOST), backends())
        self.assertEqual((ok, short, reason), (False, "Claude didn't open", None))
        self.assertIn("LSOpenURLsWithRole", msg)

    def test_no_backends(self):
        self.assertEqual(self.go(node(open_in_app=self.HOST), Machine(), [])[:2], (False, "Not available"))


class FocusRequest(unittest.TestCase):
    """api/focus: with a surface, to that one, from the row re-read at click time; without one, as before."""

    def post(self, body):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        hub = km.Hub(None, 1.0, True)  # example data has no layouts file; then made live
        hub.demo = False
        hub.nodes = [{"id": "atlas", "session_key": "claude:s1"}]
        httpd = ThreadingHTTPServer(("127.0.0.1", port), km.make_handler(hub, port))
        httpd.daemon_threads = True
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        c = HTTPConnection("127.0.0.1", port, timeout=5)
        self.addCleanup(c.close)
        c.request("POST", "/api/focus", json.dumps(body), headers={
            "Host": f"127.0.0.1:{port}", "Origin": f"http://127.0.0.1:{port}", "Content-Type": "application/json"})
        r = c.getresponse()
        self.assertEqual(r.status, 200)
        return json.loads(r.read())

    def setUp(self):
        self.row = node(surface(tty="/dev/ttys003"))
        rows = {"sessions": [self.row]}
        for target, value in ((km, "run_kaiusap"), (focus, "focus_terminal"), (focus, "focus_surface"),
                              (focus, "focus_open_in_app")):
            p = mock.patch.object(target, value)
            setattr(self, value, p.start())
            self.addCleanup(p.stop)
        self.run_kaiusap.return_value = rows
        self.focus_terminal.return_value = (True, "Shown in Terminal", "Brought it forward.")
        self.focus_surface.return_value = (False, "No longer open there", "Gone.", "surface_gone")
        self.focus_open_in_app.return_value = (True, "Opened in Claude", "Opened atlas in Claude.", None)

    def test_no_surface_as_before(self):
        self.assertEqual(self.post({"id": "atlas"}), {"ok": True, "short": "Shown in Terminal", "message": "Brought it forward."})
        self.focus_terminal.assert_called_once_with(self.row)
        self.focus_surface.assert_not_called()

    def test_surface_from_the_fresh_row(self):
        self.assertEqual(self.post({"id": "atlas", "surface": {"pid": 500, "process_started_at": START}}),
                         {"ok": False, "short": "No longer open there", "message": "Gone.", "reason": "surface_gone"})
        self.focus_surface.assert_called_once_with(self.row, (500, START))
        self.focus_terminal.assert_not_called()

    def test_open_in_app_from_the_fresh_row(self):
        self.assertEqual(self.post({"id": "atlas", "open_in_app": True}),
                         {"ok": True, "short": "Opened in Claude", "message": "Opened atlas in Claude."})
        self.focus_open_in_app.assert_called_once_with(self.row)
        self.focus_terminal.assert_not_called()
        self.focus_surface.assert_not_called()

    def test_open_in_app_stale(self):
        self.focus_open_in_app.return_value = (False, "Open already", "Opened since.", "open_in_app_gone")
        self.assertEqual(self.post({"id": "atlas", "open_in_app": True})["reason"], "open_in_app_gone")

    def test_open_in_app_must_be_true(self):
        """Anything but true is no such request: the session's way as before."""
        self.post({"id": "atlas", "open_in_app": "yes"})
        self.focus_open_in_app.assert_not_called()
        self.focus_terminal.assert_called_once_with(self.row)


if __name__ == "__main__":
    unittest.main()
