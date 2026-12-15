import crypto from 'crypto';

const uploadPassword = process.env.UPLOAD_PASSWORD;
const downloadPassword = process.env.DOWNLOAD_PASSWORD;

if (!uploadPassword || !downloadPassword) {
  throw new Error('UPLOAD_PASSWORD and DOWNLOAD_PASSWORD must be set in .env (copy .env.example)');
}

export const UPLOAD_PASSWORD = uploadPassword;
export const DOWNLOAD_PASSWORD = downloadPassword;

export function downloadToken() {
  return crypto.createHash('sha256').update(DOWNLOAD_PASSWORD + ':dl').digest('hex');
}

export function metaHash(name, category, timestamp, note, type, people) {
  return crypto.createHash('sha256')
    .update(`${name}|${category}|${timestamp}|${note || ''}|${type || ''}|${(people || []).join('|')}`)
    .digest('hex');
}
