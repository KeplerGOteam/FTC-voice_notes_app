import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
export const DATA_FILE = path.join(__dirname, '..', 'data', 'recordings.json');

export function ensureDirs() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, '[]');
}

export function loadRecordings() {
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
}

export function saveRecordings(list) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2));
}
