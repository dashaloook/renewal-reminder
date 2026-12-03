#!/usr/bin/env python3
"""Cache-busting from file contents: every local file index.html loads gets ?v=<hash of its contents>.

Run before shipping (tools/ship.sh does it). A file that didn't change keeps its version, so browsers
keep their cached copy; a changed file gets a new one. No more hand-bumped dates.
    python3 tools/stamp.py          # rewrite index.html
    python3 tools/stamp.py --check  # exit 1 if any version is out of date (used in CI)
"""
import hashlib
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"
REF = re.compile(r'((?:src|href)=")(/?)([^":?#]+\.(?:js|css|png|ico|webp|jpg|svg))\?v=([^"]*)"')


def stamp(text):
    def repl(m):
        path = ROOT / m.group(3)
        if not path.is_file():
            return m.group(0)
        h = hashlib.sha1(path.read_bytes()).hexdigest()[:10]
        return f'{m.group(1)}{m.group(2)}{m.group(3)}?v={h}"'
    return REF.sub(repl, text)


if __name__ == "__main__":
    old = INDEX.read_text()
    new = stamp(old)
    if "--check" in sys.argv:
        if new != old:
            print("index.html versions are out of date: run python3 tools/stamp.py")
            sys.exit(1)
        print("index.html versions are up to date")
    else:
        INDEX.write_text(new)
        print("stamped" if new != old else "already up to date")
