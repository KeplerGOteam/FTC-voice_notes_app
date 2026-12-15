# FTC voice note tool

This tool was created for teams to speed up and make their season more effective; This repo contains webapp for recording with .sh deployment file tested for ubuntu servers. 
Record voice memos in the browser (MP3), upload with a password, bulk-download from an admin panel. React + Vite frontend, Express backend.

## Deploy (Made for Ubuntu)

```bash
git clone https://github.com/KeplerGOteam/FTC-voice_notes_app.git && cd FTC-voice_notes_app && chmod +x deploy.sh && ./deploy.sh <yourdomain.com>
```

Point the domain's DNS at the server first; open ports 80+443; Node, certbot (Let's Encrypt), systemd service and auto-renew are set up by the script. Passwords go in `.env` (see `.env.example`), never in git - stay safe guys

## Run locally

```bash
npm install && npm run build && npm start   # http://localhost:3000, LAN URLs printed
npm run dev                                  # or: Vite dev server with hot reload (backend on 3000)
```

Recorder at `/`, admin download panel at `/admin`.

## Transcribe into the markdown for later usage

```bash
pip install -r tools/requirements.txt
python tools/transcribe.py                # first run downloads the model, then notebook.md is built
```

Groups everything by category and week, includes notes, entry types, who spoke, and photos. Re-runs only transcribe new recordings.

## Config

| `.env` key | meaning |
|---|---|
| `UPLOAD_PASSWORD` | password for uploading recordings |
| `DOWNLOAD_PASSWORD` | password unlocking the admin panel |
| `PORT` | HTTP port when TLS is off (default 3000) |
| `TLS_CERT` / `TLS_KEY` | set both to cert paths to serve HTTPS on 443 directly (deploy.sh fills these for you) |
