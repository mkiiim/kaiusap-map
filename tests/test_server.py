"""Tests for the map's server. Standard library only; run from the repo with: python3 -m unittest discover tests"""

import socket
import sys
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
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


if __name__ == "__main__":
    unittest.main()
