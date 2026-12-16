import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
export const DATA_FILE = path.join(__dirname, '..', 'data', 'recordings.json');
export const PEOPLE_FILE = path.join(__dirname, '..', 'data', 'people.json');
export const SETTINGS_FILE = path.join(__dirname, '..', 'data', 'settings.json');
export const TODOS_FILE = path.join(__dirname, '..', 'data', 'todos.json');
export const TRANSCRIPTS_DIR = path.join(__dirname, '..', 'data', 'transcripts');

export function ensureDirs() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.mkdirSync(TRANSCRIPTS_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, '[]');
  if (!fs.existsSync(PEOPLE_FILE)) fs.writeFileSync(PEOPLE_FILE, '[]');
  if (!fs.existsSync(SETTINGS_FILE)) fs.writeFileSync(SETTINGS_FILE, '{}');
  if (!fs.existsSync(TODOS_FILE)) fs.writeFileSync(TODOS_FILE, '[]');
}

export function loadSettings() {
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
}

export function saveSettings(settings) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

export function loadPeople() {
  return JSON.parse(fs.readFileSync(PEOPLE_FILE, 'utf-8'));
}

export function savePeople(list) {
  fs.writeFileSync(PEOPLE_FILE, JSON.stringify(list, null, 2));
}

export function loadRecordings() {
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
}

export function saveRecordings(list) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2));
}

const TASK_TAGS = ['CAD', 'CODE', 'OTHER'];
const TASK_STATUSES = ['NEW', 'IN_PROGRESS', 'IN_TESTING', 'FINISHED'];

export function loadTodos() {
  const list = JSON.parse(fs.readFileSync(TODOS_FILE, 'utf-8'));
  return list.map(t => ({
    ...t,
    title: typeof t.title === 'string' ? t.title : '',
    tag: TASK_TAGS.includes(t.tag) ? t.tag : 'OTHER',
    status: TASK_STATUSES.includes(t.status) ? t.status : (t.done ? 'FINISHED' : 'NEW'),
    done: undefined,
    doneAt: undefined
  }));
}

export function saveTodos(list) {
  fs.writeFileSync(TODOS_FILE, JSON.stringify(list, null, 2));
}
