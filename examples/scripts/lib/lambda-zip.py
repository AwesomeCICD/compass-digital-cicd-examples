"""Create the stable ZIP format used by existing Lambda releases."""
import json
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

source, version, output = sys.argv[1:]
root = Path(source)
with ZipFile(output, "w") as archive:
    def add(name, data):
        entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, data, compress_type=ZIP_DEFLATED)
    for path in sorted(root.rglob("*")):
        if path.is_file():
            add(path.relative_to(root).as_posix(), path.read_bytes())
    add("build.json", json.dumps({"component": "orders-api", "version": version}).encode())
