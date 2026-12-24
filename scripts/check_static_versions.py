"""Verify cache-busting ?v=N query strings stay synchronized across frontend assets."""

from __future__ import annotations

import re
import sys
from pathlib import Path

VERSION_PATTERN = re.compile(r"\?v=(\d+)")
FILES_TO_CHECK = (
    Path("static/index.html"),
    Path("static/js/main.js"),
    Path("static/js/theme.js"),
)


def main() -> int:
    versions_by_file: dict[Path, set[str]] = {}
    all_versions: set[str] = set()

    for path in FILES_TO_CHECK:
        if not path.is_file():
            print(f"ERROR: Missing expected file: {path}", file=sys.stderr)
            return 1
        found = set(VERSION_PATTERN.findall(path.read_text(encoding="utf-8")))
        if not found:
            print(f"ERROR: No ?v=N cache-busting query strings found in {path}", file=sys.stderr)
            return 1
        versions_by_file[path] = found
        all_versions.update(found)

    if len(all_versions) != 1:
        print("ERROR: Mismatched ?v=N cache-busting versions detected:", file=sys.stderr)
        for path, found in versions_by_file.items():
            print(f"  {path}: {sorted(found)}", file=sys.stderr)
        return 1

    version = next(iter(all_versions))
    print(f"OK: All frontend cache-busting query strings match ?v={version}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
