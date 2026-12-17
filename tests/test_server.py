"""Tests for the map's server. Standard library only; run from the repo with: python3 -m unittest discover tests"""

import json
import os
import socket
import sys
import tempfile
import threading
import time
import tomllib
import unittest
from contextlib import redirect_stderr, redirect_stdout
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import StringIO
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))
import kaiusap_map as km  # noqa: E402


class Dropping:
    """A connection's writer that the client drops after `keep` writes, the way Windows reports it."""

    def __init__(self, real, keep):
        self.real, self.keep = real, keep

    def write(self, data):
        if self.keep <= 0:
            raise ConnectionAbortedError(10053, "An established connection was aborted by the software in your host machine")
        self.keep -= 1
        return self.real.write(data)

    def __getattr__(self, name):  # flush, closed, close: the real writer's
        return getattr(self.real, name)


class ClientGoesAway(unittest.TestCase):
    """A page that closes or reloads mid-reply ends its request quietly: no traceback, and the event
    stream still lets go of the hub."""

    def serve(self, keep):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        self.hub = km.Hub(None, 1.0, True)  # example data: no kaiusap commands
        base = km.make_handler(self.hub, port)

        class Handler(base):
            def setup(self):
                super().setup()
                self.wfile = Dropping(self.wfile, keep)

        errors = self.errors = []

        class Server(ThreadingHTTPServer):
            daemon_threads = True

            def handle_error(self, request, client_address):  # what prints the traceback
                errors.append(sys.exc_info()[1])

        httpd = Server(("127.0.0.1", port), Handler)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        return port

    def get(self, port, path):
        with socket.create_connection(("127.0.0.1", port), timeout=5) as c:
            c.sendall(f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n".encode())
            try:
                while c.recv(4096):
                    pass
            except OSError:
                pass

    def settle(self):
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline and self.hub.clients:
            time.sleep(0.02)
        time.sleep(0.1)

    def test_event_stream_dropped_after_its_headers(self):
        port = self.serve(keep=1)
        self.get(port, "/api/events")
        self.settle()
        self.assertEqual(self.errors, [])
        self.assertEqual(self.hub.clients, 0)

    def test_event_stream_dropped_before_its_headers(self):
        port = self.serve(keep=0)
        self.get(port, "/api/events")
        self.settle()
        self.assertEqual(self.errors, [])

    def test_plain_reply_dropped(self):
        for path in ("/api/state", "/", "/no-such-file"):
            with self.subTest(path=path):
                port = self.serve(keep=0)
                self.get(port, path)
                self.settle()
                self.assertEqual(self.errors, [])


class NoFraming(unittest.TestCase):
    """No other site may show the map in a frame, where a tricked click would pass the Origin check."""

    def test_every_reply_refuses_framing(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        httpd = ThreadingHTTPServer(("127.0.0.1", port), km.make_handler(km.Hub(None, 1.0, True), port))
        httpd.daemon_threads = True
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        for path, host, status in (("/", "127.0.0.1", 200), ("/map.js", "127.0.0.1", 200), ("/api/state", "127.0.0.1", 200),
                                   ("/missing", "127.0.0.1", 404), ("/", "elsewhere.example", 403)):
            with self.subTest(path=path, host=host):
                c = HTTPConnection("127.0.0.1", port, timeout=5)
                self.addCleanup(c.close)
                c.request("GET", path, headers={"Host": f"{host}:{port}"})
                r = c.getresponse()
                r.read()
                self.assertEqual(r.status, status)
                self.assertEqual(r.getheader("Content-Security-Policy"), "frame-ancestors 'none'")
                self.assertEqual(r.getheader("X-Frame-Options"), "DENY")


class FocusRequest(unittest.TestCase):
    """api/focus takes the surface the page picked alongside the session, and answers as before."""

    def test_surface_is_accepted(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        httpd = ThreadingHTTPServer(("127.0.0.1", port), km.make_handler(km.Hub(None, 1.0, True), port))
        httpd.daemon_threads = True
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        c = HTTPConnection("127.0.0.1", port, timeout=5)
        self.addCleanup(c.close)
        body = json.dumps({"id": "atlas-cld", "surface": {"pid": 4242, "process_started_at": "2026-12-16T22:28:16Z"}})
        c.request("POST", "/api/focus", body, headers={"Host": f"127.0.0.1:{port}", "Origin": f"http://127.0.0.1:{port}",
                                                       "Content-Type": "application/json"})
        r = c.getresponse()
        self.assertEqual(r.status, 200)
        self.assertEqual(json.loads(r.read())["short"], "Example data")


class SettingsFile(unittest.TestCase):
    """settings.toml: the waves' tuning, read over the built-in values and written by the sliders when allowed."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        old = os.environ.get("XDG_CONFIG_HOME")
        os.environ["XDG_CONFIG_HOME"] = self.dir.name
        self.addCleanup(lambda: os.environ.pop("XDG_CONFIG_HOME") if old is None else os.environ.__setitem__("XDG_CONFIG_HOME", old))
        km._settings_warned.clear()
        self.file = Path(self.dir.name) / "kaiusap-map" / "settings.toml"

    def write(self, text):
        self.file.parent.mkdir(parents=True, exist_ok=True)
        self.file.write_text(text)

    def read(self):
        err = StringIO()
        with redirect_stderr(err):
            s = km.read_settings()
        return s, err.getvalue()

    def serve(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        httpd = ThreadingHTTPServer(("127.0.0.1", port), km.make_handler(km.Hub(None, 1.0, True), port))
        httpd.daemon_threads = True
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        return port

    def post(self, port, body):
        c = HTTPConnection("127.0.0.1", port, timeout=5)
        data = json.dumps(body).encode()
        with redirect_stderr(StringIO()):  # BaseHTTPRequestHandler's own error lines
            c.request("POST", "/api/settings/waves", data, {
                "Host": f"127.0.0.1:{port}", "Origin": f"http://127.0.0.1:{port}", "Content-Type": "application/json"})
            r = c.getresponse()
            r.read()
        c.close()
        return r.status

    def test_defaults_when_missing(self):
        s, err = self.read()
        self.assertFalse(s["waves"]["tuning"])
        self.assertEqual(s["waves"]["rings"]["dark"], km.WAVE_DEFAULTS["rings"]["dark"])
        self.assertEqual(s["waves"]["water"]["light"], km.WAVE_DEFAULTS["water"]["light"])
        self.assertEqual(err, "")

    def test_created_when_missing(self):
        with redirect_stderr(StringIO()):
            made = km.create_settings()
        self.assertEqual(made, (self.file, "created"))
        text = self.file.read_text()
        self.assertTrue(text.startswith("# kaiusap-map settings."))
        s, err = self.read()
        self.assertFalse(s["waves"]["tuning"])
        for look in ("water", "rings"):
            for theme in ("light", "dark"):
                self.assertEqual(s["waves"][look][theme], km.WAVE_DEFAULTS[look][theme])
        self.assertEqual(err, "")
        self.assertEqual([p.name for p in self.file.parent.iterdir()], ["settings.toml"])  # no temporary file left

    def test_starter_sets_only_tuning(self):
        # Every wave value is commented out, so the built-in values still reach the file's owner when they change.
        with redirect_stderr(StringIO()):
            km.create_settings()
        with open(self.file, "rb") as f:
            self.assertEqual(tomllib.load(f), {"waves": {"tuning": False}})
        text = self.file.read_text()
        self.assertIn("# [waves.water.dark]\n", text)
        self.assertIn(f"# fade = {km.WAVE_DEFAULTS['water']['dark']['fade']}\n", text)

    def test_starter_uncommented_reads_back(self):
        # Removing every # from the tables gives the built-in values.
        with redirect_stderr(StringIO()):
            km.create_settings()
        lines = self.file.read_text().split("\n")
        start = lines.index("tuning = false")
        self.write("\n".join(lines[:start + 1] + [l.removeprefix("# ") for l in lines[start + 1:]]))
        s, err = self.read()
        self.assertEqual({k: v for k, v in s["waves"].items() if k != "tuning"}, km.WAVE_DEFAULTS)
        self.assertEqual(err, "")

    def test_old_starter_updated(self):
        # A file an older map wrote and nobody edited: replaced, so it no longer pins the old values.
        old = km.SETTINGS_HEADER + km.toml_dumps(km.OLD_STARTER)
        self.write(old)
        with redirect_stderr(StringIO()):
            self.assertEqual(km.create_settings(), (self.file, "updated"))
        s, err = self.read()
        self.assertEqual(s["waves"]["water"]["dark"], km.WAVE_DEFAULTS["water"]["dark"])
        self.assertIn("commented out", self.file.read_text())

    def test_edited_old_starter_left_alone(self):
        edited = km.toml_dumps(km.OLD_STARTER).replace("fade = 150\n", "fade = 160\n", 1)
        self.write(edited)
        self.assertIsNone(km.create_settings())
        self.assertEqual(self.file.read_text(), edited)

    def test_unreadable_file_left_alone(self):
        self.write("this isn't toml [")
        self.assertIsNone(km.create_settings())
        self.assertEqual(self.file.read_text(), "this isn't toml [")

    def test_existing_file_left_alone(self):
        self.write("[waves]\ntuning = true\n")
        self.assertIsNone(km.create_settings())
        self.assertEqual(self.file.read_text(), "[waves]\ntuning = true\n")

    def test_unwritable_folder_only_warns(self):
        Path(self.dir.name, "kaiusap-map").write_text("a file where the folder should be")
        err = StringIO()
        with redirect_stderr(err):
            self.assertIsNone(km.create_settings())
        self.assertIn("couldn't create", err.getvalue())

    def test_overrides(self):
        self.write("[waves]\ntuning = true\n\n[waves.rings.dark]\nspeed = 60\nstrength = 0.5\n")
        s, err = self.read()
        self.assertTrue(s["waves"]["tuning"])
        self.assertEqual(s["waves"]["rings"]["dark"]["speed"], 60)
        self.assertEqual(s["waves"]["rings"]["dark"]["strength"], 0.5)
        self.assertEqual(s["waves"]["rings"]["dark"]["fade"], km.WAVE_DEFAULTS["rings"]["dark"]["fade"])
        self.assertEqual(s["waves"]["rings"]["light"], km.WAVE_DEFAULTS["rings"]["light"])
        self.assertEqual(err, "")

    def test_bad_values_ignored(self):
        self.write('[waves]\ntuning = "yes"\n\n[waves.water.light]\nspeed = 9999\nfade = "far"\nevery = true\n'
                   'colour = 3\nstrength = 1\n\n[waves.water.dusk]\nspeed = 50\n\n[waves.lava]\nx = 1\n')
        s, err = self.read()
        self.assertFalse(s["waves"]["tuning"])
        light = s["waves"]["water"]["light"]
        for k in ("speed", "fade", "every"):
            self.assertEqual(light[k], km.WAVE_DEFAULTS["water"]["light"][k])
        self.assertEqual(light["strength"], 1)
        self.assertNotIn("dusk", s["waves"]["water"])
        for bit in ("tuning", "speed", "fade", "every", "colour", "dusk", "lava"):
            self.assertIn(bit, err)

    def test_unreadable_file(self):
        self.write("[waves\ntuning = ")
        s, err = self.read()
        self.assertEqual(s["waves"]["rings"], km.WAVE_DEFAULTS["rings"])
        self.assertIn("can't read it", err)

    def test_post_refused_when_tuning_off(self):
        port = self.serve()
        body = {"look": "rings", "theme": "light", "values": {"speed": 50}}
        self.assertEqual(self.post(port, body), 403)  # no file
        self.assertFalse(self.file.exists())
        self.write("[waves]\ntuning = false\n")
        self.assertEqual(self.post(port, body), 403)
        self.assertEqual(self.file.read_text(), "[waves]\ntuning = false\n")

    def test_post_writes_and_round_trips(self):
        self.write('top = "kept"\n\n[waves]\ntuning = true\n\n[waves.water.dark]\nfade = 200\n\n[other]\nlist = [1, 2]\n')
        port = self.serve()
        values = {"every": 0.30000000000000004, "speed": 45.0, "fade": 333, "strength": 0.07}
        self.assertEqual(self.post(port, {"look": "rings", "theme": "dark", "values": values}), 200)
        text = self.file.read_text()
        self.assertTrue(text.startswith("# kaiusap-map settings."))
        self.assertIn("every = 0.3\n", text)
        self.assertIn("speed = 45\n", text)
        self.assertIn("fade = 335\n", text)  # to the 5 px step
        raw = tomllib.loads(text)
        self.assertEqual(raw["top"], "kept")
        self.assertEqual(raw["other"], {"list": [1, 2]})
        self.assertIs(raw["waves"]["tuning"], True)
        self.assertEqual(raw["waves"]["water"]["dark"], {"fade": 200})
        s, err = self.read()
        self.assertEqual(s["waves"]["rings"]["dark"], {"every": 0.3, "speed": 45, "fade": 335, "strength": 0.07})
        self.assertEqual(err, "")
        self.assertEqual([p.name for p in self.file.parent.iterdir()], ["settings.toml"])  # no temp file left

    def test_post_refuses_bad_requests(self):
        self.write("[waves]\ntuning = true\n")
        before = self.file.read_text()
        port = self.serve()
        for body in ({"look": "lava", "theme": "light", "values": {"speed": 50}},
                     {"look": "rings", "theme": "dusk", "values": {"speed": 50}},
                     {"look": "rings", "theme": "light", "values": {"colour": 1}},
                     {"look": "rings", "theme": "light", "values": {"speed": 5000}},
                     {"look": "rings", "theme": "light", "values": {"speed": "fast"}},
                     {"look": "rings", "theme": "light", "values": {"speed": True}},
                     {"look": "rings", "theme": "light", "values": {}},
                     ["rings"]):
            with self.subTest(body=body):
                self.assertEqual(self.post(port, body), 400)
        self.assertEqual(self.file.read_text(), before)

    def test_get_settings(self):
        self.write("[waves]\ntuning = true\n")
        port = self.serve()
        c = HTTPConnection("127.0.0.1", port, timeout=5)
        c.request("GET", "/api/settings", headers={"Host": f"127.0.0.1:{port}"})
        r = c.getresponse()
        s = json.loads(r.read())
        c.close()
        self.assertEqual(r.status, 200)
        self.assertTrue(s["waves"]["tuning"])
        self.assertEqual(set(s["waves"]), {"tuning", "water", "rings"})

class MapOnPort(unittest.TestCase):
    """status, start and stop see a map started some other way, such as by launchd."""

    def serve(self, status, body):
        from http.server import BaseHTTPRequestHandler

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(status)
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass

        srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        return srv.server_address[1]

    def free_port(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            return s.getsockname()[1]

    def test_a_map_answers(self):
        port = self.serve(200, json.dumps({"version": "0.3.6", "sessions": []}).encode())
        self.assertEqual(km.map_on_port(port), "0.3.6")

    def test_nothing_listening(self):
        self.assertIsNone(km.map_on_port(self.free_port()))

    def test_something_else_listening(self):
        self.assertIsNone(km.map_on_port(self.serve(200, b"<html>hello</html>")))
        self.assertIsNone(km.map_on_port(self.serve(404, b"")))
        self.assertIsNone(km.map_on_port(self.serve(200, b'{"version": "latest"}')))

    def run_cmd(self, cmd, port):
        args = type("Args", (), {"port": port, "open": False})()
        out, err = StringIO(), StringIO()
        orig = km.running
        km.running = lambda: None
        try:
            with redirect_stdout(out), redirect_stderr(err):
                code = cmd(args)
        finally:
            km.running = orig
        return code, out.getvalue() + err.getvalue()

    def test_status_sees_it(self):
        port = self.serve(200, json.dumps({"version": "0.3.6"}).encode())
        code, text = self.run_cmd(km.cmd_status, port)
        self.assertEqual(code, 0)
        self.assertIn("0.3.6", text)
        self.assertIn(f"127.0.0.1:{port}", text)

    def test_status_not_running(self):
        code, text = self.run_cmd(km.cmd_status, self.free_port())
        self.assertEqual(code, 1)
        self.assertIn("not running", text)

    def test_stop_leaves_it_alone(self):
        port = self.serve(200, json.dumps({"version": "0.3.6"}).encode())
        code, text = self.run_cmd(km.cmd_stop, port)
        self.assertEqual(code, 1)
        self.assertIn("some other way", text)

    def test_start_reports_it(self):
        port = self.serve(200, json.dumps({"version": "0.3.6"}).encode())
        code, text = self.run_cmd(km.cmd_start, port)
        self.assertEqual(code, 0)
        self.assertIn("already running", text)


if __name__ == "__main__":
    unittest.main()


class BuildCommit(unittest.TestCase):
    """build_commit: the commit an installed copy was stamped with, or a clone's from git."""

    def at(self, files):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        for name, text in files.items():
            Path(d.name, name).write_text(text)
        old = km.HERE
        km.HERE = Path(d.name)
        self.addCleanup(setattr, km, "HERE", old)
        return km.build_commit()

    def test_stamp(self):
        self.assertEqual(self.at({"_commit.txt": "5acdf2d\n"}), {"commit": "5acdf2d", "modified": False})

    def test_stamp_modified(self):
        self.assertEqual(self.at({"_commit.txt": "5acdf2d modified\n"}), {"commit": "5acdf2d", "modified": True})

    def test_bad_stamp(self):
        self.assertIsNone(self.at({"_commit.txt": "<script>\n"}))

    def test_no_stamp_no_git(self):
        self.assertIsNone(self.at({}))

    def test_this_clone(self):
        b = km.build_commit()
        if b is not None:  # run from a git checkout
            self.assertRegex(b["commit"], r"^[0-9a-f]{7,40}$")


class KaiusapVersion(unittest.TestCase):
    """kaiusap_version: kaiusap's version and short commit for the menu's last line, or None."""

    def answer(self, data):
        old = km.run_kaiusap
        def fake(exe, *args):
            if isinstance(data, Exception):
                raise data
            return data
        km.run_kaiusap = fake
        self.addCleanup(setattr, km, "run_kaiusap", old)
        return km.kaiusap_version("kaiusap")

    def test_version_and_commit(self):
        self.assertEqual(self.answer({"version": "0.5.2", "commit": "6ad0d1f3107465d7968ad3ce3c90acfe81c966c5", "dirty": False}),
                         {"version": "0.5.2", "commit": "6ad0d1f", "dirty": False})

    def test_dirty(self):
        self.assertTrue(self.answer({"version": "0.5.2", "commit": "6ad0d1f", "dirty": True})["dirty"])

    def test_bad_commit_dropped(self):
        self.assertIsNone(self.answer({"version": "0.5.2", "commit": "<script>"})["commit"])

    def test_bad_version(self):
        self.assertIsNone(self.answer({"version": "<b>new</b>"}))

    def test_no_answer(self):
        self.assertIsNone(self.answer(RuntimeError("kaiusap version took longer than 15 s")))

    def test_no_kaiusap(self):
        self.assertIsNone(km.kaiusap_version(None))


class Merge(unittest.TestCase):
    """merge: the map's nodes, from `kaiusap who` and `kaiusap sessions`."""

    WHO = {"handles": [{"handle": "alpha", "provider": "claude", "session_id": "s1", "session_key": "claude:s1",
                        "cwd": "/work", "name": None, "reachable": True, "detached": False, "why_not": None,
                        "reason_code": None, "unread": 0}]}

    def row(self, key, **more):
        return {"handle": None, "provider": "claude", "session_id": key.split(":")[1].split("/")[0],
                "session_key": key, "cwd": "/work", "name": None, "where": None, **more}

    def sessions(self, **top):
        return [self.row("claude:s1", handle="alpha", where="tmux", **top), self.row("claude:s2", where="not_in_tmux", **top)]

    def test_spawned_agents_are_not_sessions(self):
        """Rows as kaiusap 0.6.0 lists them: running, finished, and spawned by another spawned agent."""
        top = {"spawned_by": None, "kind": None, "ended_at": None}
        spawned = [self.row("claude:s1/a", spawned_by="claude:s1", kind="Explore", ended_at=None),
                   self.row("claude:s1/b", spawned_by="claude:s1/a", kind="Explore", ended_at="2026-01-01T00:00:00.000Z"),
                   self.row("claude:s2/c", spawned_by="claude:s2", kind=None, ended_at=None)]
        self.assertEqual(km.merge(self.WHO, {"sessions": self.sessions(**top) + spawned}),
                         km.merge(self.WHO, {"sessions": self.sessions()}))

    def test_rows_without_spawned_by_still_show(self):
        """An older kaiusap sends no spawned_by."""
        self.assertEqual([n["id"] for n in km.merge(self.WHO, {"sessions": self.sessions()})], ["alpha", "claude:s2"])

    def test_spawned_agents_listed_apart(self):
        rows = self.sessions(spawned_by=None) + [
            self.row("claude:s1/a", spawned_by="claude:s1", kind="Explore", label="Find it", started_at="2026-01-01T00:00:00.000Z",
                     ended_at=None, end_status=None, activity={"state": "blocked", "waiting_on": ["approval"], "observed_at": "now"}),
            self.row("claude:s1/b", spawned_by="claude:s1")]  # a provider that gives nothing more
        self.assertEqual(km.spawned_agents({"sessions": rows}), [
            {"session_key": "claude:s1/a", "provider": "claude", "spawned_by": "claude:s1", "kind": "Explore", "label": "Find it",
             "started_at": "2026-01-01T00:00:00.000Z", "ended_at": None, "end_status": None,
             "activity": {"state": "blocked", "waiting_on": ["approval"]}},
            {"session_key": "claude:s1/b", "provider": "claude", "spawned_by": "claude:s1", "kind": None, "label": None,
             "started_at": None, "ended_at": None, "end_status": None, "activity": None}])
        self.assertEqual(km.spawned_agents({"sessions": self.sessions()}), [])

    def surfaces_of(self, **more):
        """The unnamed session's node, from a row with these fields."""
        rows = [self.row("claude:s2", where="tmux", **more)]
        return next(n for n in km.merge({"handles": []}, {"sessions": rows}) if n["id"] == "claude:s2")

    def test_surfaces_unknown_stays_none(self):
        """Absent, null or not a list: kaiusap can't tell, so the page keeps its old ways."""
        for more in ({}, {"surfaces": None}, {"surfaces": "terminal"}, {"surfaces": {"kind": "terminal"}}):
            with self.subTest(more=more):
                self.assertIsNone(self.surfaces_of(**more)["surfaces"])
        self.assertIsNone(km.merge(self.WHO, {"sessions": []})[0]["surfaces"])  # a handle with no sessions row

    def test_surfaces_empty_kept_apart_from_none(self):
        self.assertEqual(self.surfaces_of(surfaces=[])["surfaces"], [])

    def test_one_terminal(self):
        s = {"kind": "terminal", "pid": 4242, "process_started_at": "2026-12-16T22:28:16Z", "tty": "/dev/ttys003",
             "tmux_pane": None, "host": None, "command": None, "extra": "dropped"}
        n = self.surfaces_of(surfaces=[s], command=None)
        self.assertEqual(n["surfaces"], [{k: v for k, v in s.items() if k != "extra"}])
        self.assertIsNone(n["command"])

    def test_missing_command_is_none(self):
        """A surface from a kaiusap before `command`: kept, with no command."""
        s = {"kind": "background", "pid": 7, "process_started_at": None, "tty": None, "tmux_pane": None, "host": None}
        self.assertEqual(self.surfaces_of(surfaces=[s])["surfaces"], [{**s, "command": None}])

    def test_tmux_app_and_background(self):
        pane = {"tmux_session": "work", "attached": True, "trusted": True}
        host = {"kind": "app", "app_id": "com.anthropic.claudefordesktop", "name": "Claude", "link": "claude://x", "link_opens": "session"}
        surfaces = [
            {"kind": "terminal", "pid": 10, "process_started_at": "2026-12-16T09:00:00Z", "tty": "/dev/pts/3", "tmux_pane": pane,
             "host": None, "command": "tmux -L default attach -t '=work'"},
            {"kind": "app", "pid": 11, "process_started_at": "2026-12-16T10:00:00Z", "tty": None, "tmux_pane": None, "host": host,
             "command": None},
            {"kind": "background", "pid": None, "process_started_at": None, "tty": None, "tmux_pane": None, "host": None,
             "command": "claude attach 0f3c9a2e"},
        ]
        n = self.surfaces_of(surfaces=surfaces, tmux_panes=[pane], hosts=[host], open_in_app={**host, "pid": None})
        self.assertEqual(n["surfaces"], surfaces)
        self.assertIsNone(n["open_in_app"])  # open somewhere: never offered, whatever the row says

    def test_pane_and_host_are_the_surfaces_own(self):
        """Not looked up in the row's tmux_panes and hosts: an app still running a session last started in a terminal
        gives an app surface while the row's hosts is empty, and the surface's copy is the one kept."""
        pane = {"tmux_session": "other", "attached": False, "trusted": None}
        host = {"kind": "app", "app_id": "com.anthropic.claudefordesktop", "name": "Claude", "link": None, "link_opens": None}
        surfaces = [
            {"kind": "terminal", "pid": 10, "process_started_at": None, "tty": None, "tmux_pane": {**pane, "extra": 1},
             "host": None, "command": "tmux -L default attach -t '=other'"},
            {"kind": "app", "pid": 11, "process_started_at": None, "tty": None, "tmux_pane": None, "host": host, "command": None},
        ]
        n = self.surfaces_of(surfaces=surfaces, tmux_panes=[{"tmux_session": "work", "attached": True}], hosts=[])
        self.assertEqual(n["surfaces"], [{**surfaces[0], "tmux_pane": pane}, surfaces[1]])
        self.assertEqual(n["hosts"], [])

    def test_malformed_entries_dropped(self):
        good = {"kind": "terminal", "pid": 1, "process_started_at": None, "tty": None, "tmux_pane": None, "host": None, "command": None}
        app = {"kind": "app", "app_id": None, "name": "Claude", "link": None, "link_opens": None}
        bad = [None, "terminal", {**good, "kind": "window"}, {**good, "kind": None}, {**good, "pid": "1"}, {**good, "pid": True},
               {**good, "pid": -3}, {**good, "process_started_at": "2026-12-16T22:28:16.123Z"},
               {**good, "process_started_at": "2026-12-16T22:28:16Z\n"}, {**good, "tty": "ttys003"}, {**good, "tty": "/dev/tty s"},
               {**good, "tmux_pane": "work"}, {**good, "tmux_pane": {}}, {**good, "tmux_pane": {"tmux_session": 3}},
               {**good, "tmux_pane": {"tmux_session": ""}}, {**good, "tmux_pane": {"tmux_session": "w", "attached": "yes"}},
               {**good, "tmux_pane": {"tmux_session": "w", "trusted": 1}},
               {**good, "host": app}, {**good, "kind": "app", "host": "Claude"}, {**good, "kind": "app", "host": {**app, "kind": "web"}},
               {**good, "kind": "app", "host": {**app, "name": 5}}, {**good, "kind": "app", "host": {**app, "link": ["claude://x"]}},
               {**good, "command": 3}, {**good, "command": ""}, {**good, "command": "claude attach x\nrm -rf ~"},
               {**good, "command": "x" * 501}]
        self.assertEqual(self.surfaces_of(surfaces=bad + [good])["surfaces"], [good])
        self.assertEqual(self.surfaces_of(surfaces=bad)["surfaces"], [])
        self.assertIsNone(self.surfaces_of(open_in_app="claude://x")["open_in_app"])


    OPEN_IN_APP = {"kind": "app", "app": "claude-desktop", "name": "Claude", "version": "5.11492.5",
                   "app_id": "com.anthropic.claudefordesktop", "path": None, "pid": None, "session_id": "local_0f3c9a2e",
                   "link": "claude://code/continue?session=local_0f3c9a2e&source=desktop_action", "link_opens": "session",
                   "window": None, "archived": None}

    def test_open_in_app_beside_no_surfaces(self):
        """Nothing has the session open: the app kaiusap offers, in a hosts entry's shape, with the resume line too."""
        n = self.surfaces_of(surfaces=[], command="claude --resume s2", open_in_app=self.OPEN_IN_APP)
        self.assertEqual(n["open_in_app"], {k: self.OPEN_IN_APP[k] for k in ("kind", "app_id", "name", "link", "link_opens")})
        self.assertEqual(n["command"], "claude --resume s2")

    def test_open_in_app_with_no_link_is_kept(self):
        """A session id that isn't a UUID gives no link: kept, and the page doesn't offer it."""
        n = self.surfaces_of(surfaces=[], open_in_app={**self.OPEN_IN_APP, "link": None, "link_opens": None})
        self.assertEqual((n["open_in_app"]["link"], n["open_in_app"]["link_opens"]), (None, None))

    def test_open_in_app_only_beside_no_surfaces(self):
        """A surface open, or kaiusap unable to tell (null, absent), and the row's open_in_app is dropped."""
        terminal = {"kind": "terminal", "pid": 1, "process_started_at": None, "tty": None, "tmux_pane": None, "host": None,
                    "command": None}
        for more in ({"surfaces": [terminal]}, {"surfaces": None}, {}):
            with self.subTest(more=more):
                self.assertIsNone(self.surfaces_of(open_in_app=self.OPEN_IN_APP, **more)["open_in_app"])

    def test_malformed_open_in_app_dropped(self):
        h = self.OPEN_IN_APP
        for bad in (True, "claude://x", [h], {**h, "kind": "web"}, {**h, "kind": None}, {**h, "name": 5}, {**h, "app_id": ""},
                    {**h, "link": ["claude://x"]}, {**h, "link": "x" * 2049}, {**h, "link_opens": 1}, {**h, "pid": "1"},
                    {**h, "pid": True}, {**h, "pid": -1}):
            with self.subTest(bad=bad):
                self.assertIsNone(self.surfaces_of(surfaces=[], open_in_app=bad)["open_in_app"])


class LayoutStore(unittest.TestCase):
    """Places are pixels from the map's centre; a layout kept as fractions (schema 1) waits for a page to convert it."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = Path(self.dir.name) / "layouts.json"

    def store(self):
        return km.Layouts(threading.Condition(), self.path, lambda: [])

    def test_schema_1_waits_as_legacy(self):
        t = time.time()
        self.path.write_text(json.dumps({"schema": 1, "layouts": {"desktop": {"a": {"x": 0.25, "y": 0.75, "pinned": True, "t": t}}}}))
        lay = self.store()
        self.assertEqual(lay.get("desktop"), ({}, True))
        self.assertEqual(lay.get_legacy("desktop"), {"a": {"x": 0.25, "y": 0.75, "pinned": True}})
        self.assertIsNone(lay.get_legacy("phone"))

    def test_first_save_replaces_legacy_and_keeps_the_rest(self):
        t = time.time()
        old = {"a": {"x": 0.25, "y": 0.75, "pinned": False, "t": t}}
        self.path.write_text(json.dumps({"schema": 1, "layouts": {"desktop": old, "phone": old}}))
        lay = self.store()
        self.assertTrue(lay.save("desktop", "tab1", {"a": {"x": -320.5, "y": 410.0, "pinned": True}}))
        self.assertIsNone(lay.get_legacy("desktop"))
        lay.flush()
        doc = json.loads(self.path.read_text())
        self.assertEqual(doc["schema"], 2)
        self.assertEqual(doc["layouts"]["desktop"]["a"]["x"], -320.5)
        self.assertEqual(doc["legacy"]["phone"]["a"]["x"], 0.25)
        again = self.store()
        self.assertEqual(again.get("desktop")[0], {"a": {"x": -320.5, "y": 410.0, "pinned": True}})
        self.assertEqual(again.get_legacy("phone"), {"a": {"x": 0.25, "y": 0.75, "pinned": False}})

    def test_entries_are_pixels(self):
        self.assertEqual(km.layout_entry({"x": 1234.56, "y": -78.91, "pinned": False}), {"x": 1234.6, "y": -78.9, "pinned": False})
        self.assertIsNone(km.layout_entry({"x": 2e6, "y": 0, "pinned": False}))
        self.assertIsNone(km.layout_entry({"x": float("nan"), "y": 0, "pinned": False}))
