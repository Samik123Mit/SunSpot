#!/usr/bin/env bash
# Rebuild backend/layers/agent-deps.zip on Linux/macOS/WSL (needs python3.12 + pip).
set -e
cd "$(dirname "$0")/.."
rm -rf /tmp/agentlayer && mkdir -p /tmp/agentlayer/python
python3.12 -m pip install strands-agents --target /tmp/agentlayer/python --platform manylinux2014_x86_64 \
  --implementation cp --python-version 3.12 --only-binary=:all:
find /tmp/agentlayer -name __pycache__ -prune -exec rm -rf {} \;
rm -f backend/layers/agent-deps.zip && (cd /tmp/agentlayer && zip -qr9 "$OLDPWD/backend/layers/agent-deps.zip" python)
echo "built backend/layers/agent-deps.zip"
