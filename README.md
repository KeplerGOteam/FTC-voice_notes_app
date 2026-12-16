# FTC voice note tool

This tool was created for teams to speed up and make their season more effective; This repo contains webapp for recording with .sh deployment file tested for ubuntu servers. 
Record voice memos in the browser (MP3), upload with a password, bulk-download from an admin panel. React + Vite frontend, Express backend.

## Deploy (Made for Ubuntu)

```bash
git clone https://github.com/KeplerGOteam/FTC-voice_notes_app.git && cd FTC-voice_notes_app && chmod +x bin/deploy.sh && ./bin/deploy.sh <yourdomain.com>
```

Point the domain's DNS at the server first; open ports 80+443; Node, certbot (Let's Encrypt), systemd service and auto-renew are set up by the script. Passwords go in `.env` (see `.env.example`), never in git - stay safe guys

## Update an existing deployment

```bash
git pull && chmod +x bin/update.sh && ./bin/update.sh
```

Pulls the latest code, rebuilds

## Run locally

```bash
npm install && npm run build && npm start   # http://localhost:3000, LAN URLs printed
npm run dev                                  # or: Vite dev server with hot reload (backend on 3000)
```

Passwords and the AI key go in `.env` (copy `.env.example`).

### AI task transcription (optional)

The server turns uploaded audio task notes into tasks on the board. It needs faster-whisper for your python:

```bash
pip install faster-whisper
```

No venv needed. If the server still can't find python, set `PYTHON_BIN=python`
Recorder at `/`, shared task list at `/todos`, admin download panel at `/admin`.
Dont forget to set the ai-prompt.txt

## Transcribe into the markdown

```bash
pip install -r tools/requirements.txt
python tools/transcribe.py                # first run downloads the model, then notebook.md is built
```

Simple transcribe script from current dataset
## Config
|

| `UPLOAD_PASSWORD` | password for uploading recordings                                                                                                                        |
| `DOWNLOAD_PASSWORD` | password unlocking the admin panel                                                                                                                       |
| `PORT` | HTTP port when TLS is off (default 3000)                                                                                                                 |
| `TLS_CERT` / `TLS_KEY` | set both to cert paths to serve HTTPS on 443 directly (deploy.sh fills these for you)                                                                    |
| `OPENROUTER_API_KEY` | optional - audio task notes uploaded in the admin panel are transcribed and an AI turns them into tasks on the board (free keys at openrouter.ai/keys) |
| `OPENROUTER_MODEL` | which cheap model to ask (default `z-ai/glm-5.3-flash`, seems to work well and its cheap)                                                                |
| `TRANSCRIBE_MODEL` / `TRANSCRIBE_LANGUAGE` | whisper model + language used for the automatic transcription (default `small` / `en`)                                                                   |
| `PYTHON_BIN` | optional python used for transcription (default: `python` from PATH, or the deployed `tools/venv`)                                                       |

## AI usage policy:
AI has chatbot has been used to speed up the creation of this app, as it was made during the main season and not as an off-season project. All the creative, design and structure decisions were made by a team member