import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { UPLOAD_DIR, TRANSCRIPTS_DIR, loadRecordings, saveRecordings, loadTodos, saveTodos } from './storage.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_KEY = process.env.OPENROUTER_API_KEY || '';
const CHAT_MODEL = process.env.OPENROUTER_MODEL || 'z-ai/glm-5.3-flash';
const TRANSCRIBE_MODEL = process.env.TRANSCRIBE_MODEL || 'small';
const TRANSCRIBE_LANGUAGE = process.env.TRANSCRIBE_LANGUAGE || 'en';
const PYTHON_CANDIDATES = [
  process.env.PYTHON_BIN,
  'tools/venv/Scripts/python.exe',
  'tools/venv/bin/python'
].filter(Boolean);

function pythonBin() {
  for (const candidate of PYTHON_CANDIDATES) {
    if (!candidate.includes('/') && !candidate.includes('\\')) {
      return candidate;
    }
    const p = path.isAbsolute(candidate) ? candidate : path.join(ROOT, candidate);
    if (fs.existsSync(p)) return p;
  }
  return 'python';
}
const MAX_CONCURRENT = 1;

const statuses = new Map();

function setStatus(rec, patch) {
  const cur = statuses.get(rec.id) || { id: rec.id, name: rec.name };
  statuses.set(rec.id, { ...cur, ...patch });
}

export function aiStatuses() {
  return [...statuses.values()];
}

const PROMPT_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ai-prompt.txt');

const queue = [];
let running = 0;

export function aiEnabled() {
  return Boolean(API_KEY);
}

export function enqueue(rec) {
  if (!aiEnabled() || rec.aiDone || !rec.forBoard) return;
  if (queue.some(r => r.id === rec.id)) return;
  queue.push(rec);
  setStatus(rec, { state: 'queued' });
  pump();
}

export function enqueuePending() {
  if (!aiEnabled()) return;
  loadRecordings()
    .filter(r => r.forBoard && !r.aiDone && r.filename && fs.existsSync(path.join(UPLOAD_DIR, r.filename)))
    .forEach(enqueue);
}

function pump() {
  while (running < MAX_CONCURRENT && queue.length > 0) {
    const rec = queue.shift();
    running += 1;
    processRecording(rec)
      .catch(err => {
        setStatus(rec, { state: 'failed', message: err.message });
        console.error(`ai: failed for "${rec.name}": ${err.message} (will retry on restart)`);
      })
      .finally(() => {
        running -= 1;
        pump();
      });
  }
}

async function processRecording(rec) {
  console.log(`ai: processing "${rec.name}"`);
  setStatus(rec, { state: 'transcribing', pct: 0 });
  let transcript;
  if (!rec.filename) {
    transcript = rec.note || '';
  } else {
    const transcriptPath = path.join(TRANSCRIPTS_DIR, `${rec.id}.txt`);
    if (fs.existsSync(transcriptPath)) {
      transcript = fs.readFileSync(transcriptPath, 'utf-8');
    } else {
      console.log(`ai: transcribing "${rec.name}" (first run downloads the model, this can take a while)...`);
      transcript = await transcribe(rec, pct => setStatus(rec, { pct }));
      fs.writeFileSync(transcriptPath, transcript);
    }
  }
  if (!transcript.trim()) {
    console.log(`ai: nothing understood in "${rec.name}" (empty or non-speech audio), skipping task extraction`);
    setStatus(rec, { state: 'done', message: 'nothing understood' });
    markDone(rec);
    return;
  }
  setStatus(rec, { state: 'extracting' });
  const tasks = await extractTasks(rec, transcript);
  let message;
  if (tasks.length > 0) {
    const todos = loadTodos();
    for (const t of tasks) {
      todos.push({
        id: newId(),
        title: t.title,
        text: t.task,
        tag: t.tag,
        status: 'NEW',
        assignees: t.assignees,
        doers: [],
        doneBy: null,
        createdAt: new Date().toISOString(),
        source: 'ai',
        recording: rec.name
      });
    }
    saveTodos(todos);
    message = `${tasks.length} task(s) added`;
    console.log(`ai: added ${tasks.length} task(s) from "${rec.name}"`);
  } else {
    message = 'no tasks found';
    console.log(`ai: no tasks found in "${rec.name}"`);
  }
  setStatus(rec, { state: 'done', message });
  markDone(rec);
}

function markDone(rec) {
  const list = loadRecordings();
  const current = list.find(r => r.id === rec.id);
  if (current) {
    current.aiDone = true;
    saveRecordings(list);
  }
}

function transcribe(rec, onProgress) {
  return new Promise((resolve, reject) => {
    const bin = pythonBin();
    const proc = spawn(bin, [
      'tools/transcribe.py',
      '--transcribe-one', path.join(UPLOAD_DIR, rec.filename),
      '--model', TRANSCRIBE_MODEL,
      '--language', TRANSCRIBE_LANGUAGE
    ], { cwd: ROOT });
    let out = '';
    let err = '';
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.on('data', d => {
      err += d;
      for (const line of String(d).split('\n')) {
        if (line.startsWith('PROGRESS ')) {
          const pct = parseInt(line.slice(9), 10);
          if (!Number.isNaN(pct)) onProgress(pct);
        }
      }
    });
    proc.on('error', err => {
      if (err.code === 'ENOENT') {
        reject(new Error(`python failed to start - run "pip install faster-whisper" for your python, or set PYTHON_BIN in .env to your python.exe`));
      } else {
        reject(err);
      }
    });
    proc.on('close', (code, signal) => {
      const how = code !== null ? `exit ${code}` : `killed by signal ${signal}`;
      try {
        const parsed = JSON.parse(out);
        if (code !== 0 || parsed.error) {
          reject(new Error(parsed.error || `transcriber ended (${how}): ${err.slice(-300)}`));
        } else {
          resolve(parsed.transcript || '');
        }
      } catch {
        reject(new Error(`transcriber produced no JSON (${how}): ${err.slice(-300)}`));
      }
    });
  });
}

async function extractTasks(rec, transcript) {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: CHAT_MODEL,
      temperature: 0.2,
      messages: [
        { role: 'system', content: fs.readFileSync(PROMPT_FILE, 'utf-8').trim() },
        {
          role: 'user',
          content: `Recording name: ${rec.name}\nNote: ${rec.note || '(none)'}\nTeam members: ${(rec.people || []).join(', ') || '(none registered)'}\n\nTranscript:\n${transcript}`
        }
      ]
    })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `openrouter returned HTTP ${res.status}`);
  }
  const raw = data.choices?.[0]?.message?.content || '';
  console.log(`ai: model reply for "${rec.name}": ${raw.slice(0, 800)}`);
  return parseTasks(raw);
}

function parseTasks(text) {
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) return [];
  let parsed;
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(t => t && typeof t.task === 'string' && t.task.trim())
    .slice(0, 8)
    .map(t => ({
      title: typeof t.title === 'string' ? t.title.trim() : '',
      task: t.task.trim(),
      tag: ['CAD', 'CODE', 'OTHER'].includes(t.tag) ? t.tag : 'OTHER',
      assignees: Array.isArray(t.assignees) ? t.assignees.filter(a => typeof a === 'string') : []
    }));
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
