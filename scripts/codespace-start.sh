#!/usr/bin/env bash
# Starts the full Smart Pilgrim Watch stack inside a GitHub Codespace.
# Generates throwaway local demo secrets in .env (gitignored) on first run.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  cat > .env <<EOF
PORT=3000
HOST=0.0.0.0
NODE_ENV=development
DB_PATH=data/demo/spw-demo.sqlite
MAP_DATA_DIR=data/map
DEMO_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
FIELD_ENC_KEY_BASE64=$(openssl rand -base64 32)
GEMINI_API_KEY=REPLACE_WITH_GEMINI_API_KEY
GEMINI_MODEL=gemini-3.5-flash-lite
EOF
fi

# Existing Codespace .env files created before DEMO_PASSWORD became required.
if ! grep -q '^DEMO_PASSWORD=' .env; then
  echo "DEMO_PASSWORD=$(openssl rand -hex 24)" >> .env
fi

mkdir -p data/demo
if [ ! -f frontend/dist/index.html ] || [ ! -f backend/dist/index.js ]; then
  npm run build
fi

# Avoid duplicate servers when the Codespace restarts.
if curl -fsS http://127.0.0.1:3000/api/v1/health >/dev/null 2>&1; then
  echo "Smart Pilgrim Watch is already running on port 3000"
  exit 0
fi

nohup node backend/dist/index.js > /tmp/spw-backend.log 2>&1 &
sleep 1
echo "Smart Pilgrim Watch full stack starting on port 3000 (log: /tmp/spw-backend.log)"
