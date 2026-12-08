"""Stamp the wheel with the commit it was built from, as kaiusap_map/_commit.txt, so an installed map can say which
commit it is (View options → About). Built outside a git checkout, the wheel carries no stamp."""

import subprocess
import tempfile
from pathlib import Path

from hatchling.builders.hooks.plugin.interface import BuildHookInterface


class CommitStamp(BuildHookInterface):
    PLUGIN_NAME = "custom"

    def initialize(self, version, build_data):
        def git(*args):
            return subprocess.run(["git", "-C", self.root, *args], capture_output=True, text=True, timeout=5).stdout.strip()
        try:
            commit = git("rev-parse", "--short=7", "HEAD")
            modified = bool(git("status", "--porcelain", "--untracked-files=no"))
        except (OSError, subprocess.SubprocessError):
            return
        if not commit:
            return
        stamp = Path(tempfile.mkdtemp()) / "_commit.txt"
        stamp.write_text(f"{commit} modified\n" if modified else f"{commit}\n", encoding="utf-8")
        build_data["force_include"][str(stamp)] = "kaiusap_map/_commit.txt"
