#!/usr/bin/env python3
import pathlib
import re
import sys

USAGE = """Write the environment a chart is published for into its values, so the chart knows its own
per-environment settings (the public origin, whether MCP is on) without extra values.

Usage: stamp-chart-environment.py staging|production [VALUES_FILE]
"""

if sys.argv[1:] == ['--help']:
    print(USAGE, end='')
    sys.exit(0)

ENVIRONMENTS = ('staging', 'production')
if len(sys.argv) < 2 or sys.argv[1] not in ENVIRONMENTS:
    sys.exit(f'Expected one of {", ".join(ENVIRONMENTS)}; got {sys.argv[1:2]}')
environment = sys.argv[1]
values = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else 'charts/my-home/values.yaml')

text = values.read_text()
stamped, count = re.subn(r'''(?m)^environment: (""|'')\s*$''', f'environment: {environment}', text)
if count != 1:
    sys.exit(f'Expected one empty top-level "environment" in {values}; found {count}')
values.write_text(stamped)
print(f'Stamped chart environment: {environment}')
