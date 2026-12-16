#!/usr/bin/env bash
set -euo pipefail

DOMAIN=$1
SCRIPT_DIR=$(cd "$(dirname "$0")/.." && pwd)

if [ -z "$DOMAIN" ]; then
  echo "usage: ./deploy.sh <your-domain.com>"
  echo "the domain's DNS A record must already point at this server"
  exit 1
fi

if [ "$EUID" -ne 0 ] && ! command -v sudo >/dev/null 2>&1; then
  echo "error: run as root, or as a user with sudo installed"
  exit 1
fi
SUDO=""
if [ "$EUID" -ne 0 ]; then SUDO="sudo"; fi

$SUDO apt-get update
$SUDO apt-get install -y ca-certificates curl gnupg python3 python3-venv python3-pip certbot
$SUDO install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | $SUDO gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_20.x nodistro main" | $SUDO tee /etc/apt/sources.list.d/nodesource.list
$SUDO apt-get update
$SUDO apt-get install -y nodejs
command -v npm >/dev/null 2>&1 || $SUDO apt-get install -y npm

echo "node $(node --version), npm $(npm --version), python $(python3 --version)"

cd "$SCRIPT_DIR"
npm ci
npm run build

if [ ! -d tools/venv ]; then
  python3 -m venv tools/venv
fi
tools/venv/bin/pip install -r tools/requirements.txt

if [ ! -f .env ]; then
  read -rsp "upload password: " UP
  echo
  read -rsp "download password: " DP
  echo
  printf 'UPLOAD_PASSWORD=%s\nDOWNLOAD_PASSWORD=%s\nPORT=3000\nTLS_CERT=/etc/letsencrypt/live/%s/fullchain.pem\nTLS_KEY=/etc/letsencrypt/live/%s/privkey.pem\n' "$UP" "$DP" "$DOMAIN" "$DOMAIN" > .env
  chmod 600 .env
fi

$SUDO certbot certonly --standalone -d "$DOMAIN" --non-interactive --agree-tos -m "admin@$DOMAIN" --deploy-hook "systemctl restart voice-recorder"

$SUDO tee /etc/systemd/system/voice-recorder.service >/dev/null <<EOF
[Unit]
Description=Voice Recorder
After=network.target

[Service]
Type=simple
WorkingDirectory=$SCRIPT_DIR
ExecStart=$(which node) --env-file=$SCRIPT_DIR/.env $SCRIPT_DIR/server/index.js
Restart=on-failure
AmbientCapabilities=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
EOF

$SUDO systemctl daemon-reload
$SUDO systemctl enable --now voice-recorder
$SUDO certbot renew --dry-run

echo
echo "deployed: https://$DOMAIN"
echo "transcribe later with: tools/venv/bin/python tools/transcribe.py"
echo "open ports 80 and 443 in the Oracle Cloud security list if you haven't"
