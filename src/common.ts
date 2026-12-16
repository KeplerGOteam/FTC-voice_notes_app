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
  photos?: string[];
  size: number;
}

export const ENTRY_TYPES = ['decision', 'test', 'failure', 'meeting', 'other'];

export const TASK_TAGS = ['CAD', 'CODE', 'OTHER'] as const;

export type TaskTag = (typeof TASK_TAGS)[number];

export const TASK_STATUSES = ['NEW', 'IN_PROGRESS', 'IN_TESTING', 'FINISHED'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  NEW: 'New',
  IN_PROGRESS: 'In progress',
  IN_TESTING: 'In testing',
  FINISHED: 'Finished'
};

export interface Todo {
  id: string;
  title: string;
  text: string;
  tag: TaskTag;
  status: TaskStatus;
  assignees: string[];
  doers: string[];
  doneBy: string | null;
  createdAt?: string;
  source: string;
  recording?: string;
}
