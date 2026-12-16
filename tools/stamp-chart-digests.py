#!/usr/bin/env python3
import pathlib
import re
import sys

USAGE = """Write published image digests into the chart so a packaged chart deploys without extra values.

Usage: stamp-chart-digests.py API_DIGEST WEB_DIGEST RENDER_DIGEST MASKS_DIGEST [VALUES_FILE]
"""

if sys.argv[1:] == ['--help']:
    print(USAGE, end='')
    sys.exit(0)

DIGEST = re.compile(r'^sha256:[a-f0-9]{64}$')
if len(sys.argv) < 5:
    sys.exit(USAGE)
digests = dict(zip(('api', 'web', 'render', 'masks'), sys.argv[1:5]))
values = pathlib.Path(sys.argv[5] if len(sys.argv) > 5 else 'charts/my-home/values.yaml')
for role, digest in digests.items():
    if not DIGEST.match(digest):
        sys.exit(f'{role}: unexpected digest {digest!r}')

lines = values.read_text().splitlines(keepends=True)
role = None
stamped = set()
for index, line in enumerate(lines):
    header = re.match(r'^  (\w+):\s*$', line)
    if header:
        role = header.group(1)
        continue
    if not line.startswith('  '):
        role = None
        continue
    if role in digests and re.match(r'''^    digest: (""|'')\s*$''', line):
        lines[index] = f'    digest: "{digests[role]}"\n'
        stamped.add(role)

if stamped != set(digests):
    sys.exit(f'Expected empty digests for {", ".join(digests)}; stamped only {sorted(stamped)}')
values.write_text(''.join(lines))
print(f'Stamped chart digests: {", ".join(digests)}')
