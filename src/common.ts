export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export const LAST_PASSWORD_KEY = 'lastUploadPassword';

export interface Recording {
  id: string;
  filename: string;
  name: string;
  category: string;
  type: string;
  people: string[];
  timestamp: string;
  note: string;
  size: number;
}

export const ENTRY_TYPES = ['decision', 'test', 'failure', 'meeting', 'other'];
