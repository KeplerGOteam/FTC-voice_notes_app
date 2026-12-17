import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import os from 'os';
import https from 'https';
import { fileURLToPath } from 'url';
import { UPLOAD_PASSWORD, DOWNLOAD_PASSWORD, downloadToken, metaHash } from './auth.js';
import { ensureDirs, UPLOAD_DIR, loadRecordings, saveRecordings, loadPeople, savePeople, loadSettings, saveSettings, loadTodos, saveTodos } from './storage.js';
import { aiEnabled, enqueue, enqueuePending, aiStatuses } from './ai.js';

ensureDirs();

const DIST_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const app = express();
app.set('trust proxy', 1);
app.use(express.json());
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const failedLogins = new Map();

function rateLimit(req, res, next) {
  const entry = failedLogins.get(req.ip);
  if (entry && entry.until > Date.now()) {
    const wait = Math.ceil((entry.until - Date.now()) / 1000);
    return res.status(429).json({ error: `too many attempts, retry in ${wait}s` });
  }
  next();
}

function recordFailure(req) {
  const entry = failedLogins.get(req.ip) || { count: 0, until: 0 };
  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.until = Date.now() + LOCKOUT_MS;
    entry.count = 0;
  }
  failedLogins.set(req.ip, entry);
}

function clearFailures(req) {
  failedLogins.delete(req.ip);
}

app.use(express.static(DIST_DIR));

app.post('/api/auth', rateLimit, (req, res) => {
  const { password } = req.body || {};
  if (password !== DOWNLOAD_PASSWORD) {
    recordFailure(req);
    return res.status(401).json({ error: 'wrong password' });
  }
  clearFailures(req);
  res.json({ token: downloadToken() });
});

app.post('/api/upload', rateLimit, upload.fields([{ name: 'file', maxCount: 1 }, { name: 'photos', maxCount: 20 }]), (req, res) => {
  const { name, category, timestamp, password, note, type, metaHash: hash } = req.body;
  const people = [].concat(req.body.people || []);
  const forBoard = req.body.forBoard === '1' || req.body.forBoard === 'true';
  const audio = req.files?.file?.[0];
  const photos = req.files?.photos || [];
  if ((!audio && !(note || '').trim()) || !name || !category || !timestamp || !hash) {
    return res.status(400).json({ error: 'missing fields' });
  }
  if (req.body.token !== downloadToken() && password !== UPLOAD_PASSWORD) {
    recordFailure(req);
    return res.status(401).json({ error: 'wrong password' });
  }
  clearFailures(req);
  if (metaHash(name, category, timestamp, note, type, people) !== hash) {
    return res.status(400).json({ error: 'metadata hash mismatch' });
  }
  if (photos.some(p => !p.mimetype.startsWith('image/'))) {
    return res.status(400).json({ error: 'photos must be images' });
  }
  const batchId = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  let filename = null;
  let originalName = null;
  let size = 0;
  if (audio) {
    const ext = (path.extname(audio.originalname) || '.mp3').toLowerCase();
    filename = batchId + ext;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), audio.buffer);
    originalName = audio.originalname;
    size = audio.size;
  }
  const photoNames = photos.map((p, i) => {
    const photoExt = (path.extname(p.originalname) || '.jpg').toLowerCase();
    const photoName = `ph_${batchId}_${i}${photoExt}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, photoName), p.buffer);
    return photoName;
  });
  const list = loadRecordings();
  list.push({
    id: batchId,
    filename,
    originalName,
    name,
    category,
    forBoard,
    type: type || 'other',
    people,
    timestamp,
    note: note || '',
    batchId,
    photos: photoNames,
    size,
    uploadedAt: new Date().toISOString()
  });
  saveRecordings(list);
  res.json({ ok: true, id: batchId });
  enqueue(list[list.length - 1]);
});

app.get('/api/people', (req, res) => {
  res.json(loadPeople());
});

app.get('/api/guidance', (req, res) => {
  res.json({ guidance: loadSettings().guidance || '' });
});

app.post('/api/guidance', (req, res) => {
  const { token, guidance } = req.body || {};
  if (token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const settings = loadSettings();
  settings.guidance = String(guidance || '');
  saveSettings(settings);
  res.json({ ok: true });
});

app.post('/api/people', (req, res) => {
  const { token, name } = req.body || {};
  if (token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'name required' });
  }
  const people = loadPeople();
  if (!people.includes(trimmed)) people.push(trimmed);
  savePeople(people);
  res.json({ ok: true, people });
});

app.delete('/api/people', (req, res) => {
  const { token, name } = req.body || {};
  if (token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  savePeople(loadPeople().filter(p => p !== name));
  res.json({ ok: true });
});

app.post('/api/note', (req, res) => {
  const { token, id, note } = req.body || {};
  if (token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const list = loadRecordings();
  const rec = list.find(r => r.id === id);
  if (!rec) {
    return res.status(404).json({ error: 'not found' });
  }
  rec.note = String(note || '');
  saveRecordings(list);
  res.json({ ok: true });
});

function requireToken(req, res, next) {
  if (req.query.token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

app.get('/api/recordings', requireToken, (req, res) => {
  res.json(loadRecordings());
});

app.get('/api/ai/status', requireToken, (req, res) => {
  res.json(aiStatuses());
});

app.post('/api/delete', (req, res) => {
  const { token, ids } = req.body || {};
  if (token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'no ids' });
  }
  const list = loadRecordings();
  const keep = list.filter(r => !ids.includes(r.id));
  for (const r of list) {
    if (ids.includes(r.id)) {
      const targets = [r.filename, ...(r.photos || [])];
      for (const f of targets) {
        const filePath = path.join(UPLOAD_DIR, path.basename(f));
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      }
    }
  }
  saveRecordings(keep);
  res.json({ ok: true, deleted: list.length - keep.length });
});

app.get('/api/todos', (req, res) => {
  res.json(loadTodos());
});

app.post('/api/todos/claim', rateLimit, (req, res) => {
  const { password, id, name } = req.body || {};
  if (password !== UPLOAD_PASSWORD) {
    recordFailure(req);
    return res.status(401).json({ error: 'wrong password' });
  }
  clearFailures(req);
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'name required' });
  }
  const todos = loadTodos();
  const todo = todos.find(t => t.id === id);
  if (!todo) {
    return res.status(404).json({ error: 'not found' });
  }
  if (todo.doers.includes(trimmed)) {
    todo.doers = todo.doers.filter(d => d !== trimmed);
  } else {
    todo.doers.push(trimmed);
  }
  saveTodos(todos);
  res.json(todo);
});

app.post('/api/todos/done', rateLimit, (req, res) => {
  const { password, id, name } = req.body || {};
  if (password !== UPLOAD_PASSWORD) {
    recordFailure(req);
    return res.status(401).json({ error: 'wrong password' });
  }
  clearFailures(req);
  const todos = loadTodos();
  const todo = todos.find(t => t.id === id);
  if (!todo) {
    return res.status(404).json({ error: 'not found' });
  }
  todo.status = 'FINISHED';
  todo.doneBy = String(name || '').trim() || null;
  todo.doneAt = new Date().toISOString();
  saveTodos(todos);
  res.json(todo);
});

app.post('/api/todos/status', (req, res) => {
  const { token, id, status } = req.body || {};
  if (token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!['NEW', 'IN_PROGRESS', 'IN_TESTING', 'FINISHED'].includes(status)) {
    return res.status(400).json({ error: 'invalid status' });
  }
  const todos = loadTodos();
  const todo = todos.find(t => t.id === id);
  if (!todo) {
    return res.status(404).json({ error: 'not found' });
  }
  todo.status = status;
  if (status !== 'FINISHED') {
    todo.doneBy = null;
    delete todo.doneAt;
  }
  saveTodos(todos);
  res.json(todo);
});

app.post('/api/todos', (req, res) => {
  const { token, title, text, tag, assignees } = req.body || {};
  if (token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'text required' });
  }
  const todo = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    title: String(title || '').trim(),
    text: trimmed,
    tag: ['CAD', 'CODE', 'OTHER'].includes(tag) ? tag : 'OTHER',
    status: 'NEW',
    assignees: Array.isArray(assignees) ? assignees.filter(a => typeof a === 'string') : [],
    doers: [],
    doneBy: null,
    createdAt: new Date().toISOString(),
    source: 'admin'
  };
  const todos = loadTodos();
  todos.push(todo);
  saveTodos(todos);
  res.json(todo);
});

app.post('/api/todos/update', (req, res) => {
  const { token, id, title, text, tag, assignees } = req.body || {};
  if (token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const todos = loadTodos();
  const todo = todos.find(t => t.id === id);
  if (!todo) {
    return res.status(404).json({ error: 'not found' });
  }
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'text required' });
  }
  todo.title = String(title || '').trim();
  todo.text = trimmed;
  if (['CAD', 'CODE', 'OTHER'].includes(tag)) todo.tag = tag;
  if (Array.isArray(assignees)) {
    todo.assignees = assignees.filter(a => typeof a === 'string');
  }
  saveTodos(todos);
  res.json(todo);
});

app.post('/api/todos/delete', (req, res) => {
  const { token, id } = req.body || {};
  if (token !== downloadToken()) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  saveTodos(loadTodos().filter(t => t.id !== id));
  res.json({ ok: true });
});

app.get('/files/:filename', requireToken, (req, res) => {
  const filePath = path.join(UPLOAD_DIR, path.basename(req.params.filename));
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'not found' });
  }
  res.download(filePath);
});

app.use((req, res) => {
  if (req.method === 'GET' && !req.url.startsWith('/api') && !req.url.startsWith('/files')) {
    return res.sendFile(path.join(DIST_DIR, 'index.html'));
  }
  res.status(404).json({ error: 'not found' });
});

function printUrls(label, port) {
  const nets = os.networkInterfaces();
  const ips = Object.values(nets).flat().filter(n => n && n.family === 'IPv4' && !n.internal).map(n => n.address);
  console.log(`${label} listening on ${label.toLowerCase().includes('https') ? 'https' : 'http'}://localhost:${port}`);
  ips.forEach(ip => console.log(`LAN: ${label.toLowerCase().includes('https') ? 'https' : 'http'}://${ip}:${port}`));
}

const TLS_CERT = process.env.TLS_CERT;
const TLS_KEY = process.env.TLS_KEY;
const PORT = process.env.PORT || 3000;

if (aiEnabled()) {
  console.log('AI task extraction enabled (openrouter)');
  enqueuePending();
}

if (TLS_CERT && TLS_KEY) {
  const server = https.createServer({ cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) }, app);
  server.listen(443, () => printUrls('HTTPS', 443));
} else {
  app.listen(PORT, '0.0.0.0', () => printUrls('HTTP', PORT));
}
