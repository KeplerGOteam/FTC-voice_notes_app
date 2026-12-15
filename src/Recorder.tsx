declare global {
  interface Window {
    lamejs?: any;
  }
}

import { useEffect, useRef, useState } from 'react';
import { sha256Hex, LAST_PASSWORD_KEY } from './common';

const CATEGORIES = ['CAD', 'CODE', 'OTHER'];

export default function Recorder() {
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('CAD');
  const [password, setPassword] = useState(() => localStorage.getItem(LAST_PASSWORD_KEY) || '');
  const [uploading, setUploading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!recording || paused) return;
    const t = setInterval(() => setElapsed(e => e + 1), 1000);
    return () => clearInterval(t);
  }, [recording, paused]);

  const formatTime = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunksRef.current = [];
      setPaused(false);
      setElapsed(0);
      setBlob(null);
      setPreviewUrl('');
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : undefined;
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      rec.ondataavailable = e => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        rec.stream.getTracks().forEach(t => t.stop());
        finishRecording(new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' }));
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
      setStatus('recording...');
    } catch {
      setStatus('microphone access denied');
    }
  };

  const togglePause = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (paused) {
      rec.resume();
      setPaused(false);
      setStatus('recording...');
    } else {
      rec.pause();
      setPaused(true);
      setStatus('paused');
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    recorderRef.current = null;
    setRecording(false);
    setPaused(false);
  };

  const finishRecording = async (raw: Blob) => {
    setStatus('converting to mp3...');
    try {
      const mp3 = await blobToMp3(raw);
      setBlob(mp3);
      setPreviewUrl(URL.createObjectURL(mp3));
      setStatus(mp3.type === 'audio/mpeg' ? 'ready (mp3)' : 'ready');
    } catch {
      setBlob(raw);
      setPreviewUrl(URL.createObjectURL(raw));
      setStatus('ready (conversion failed, raw format)');
    }
  };

  const onImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBlob(file);
    setPreviewUrl(URL.createObjectURL(file));
    setStatus(`imported ${file.name} (${file.type || 'audio'})`);
  };

  const upload = async () => {
    if (!blob) return;
    if (!name.trim()) {
      setStatus('enter a name first');
      return;
    }
    const timestamp = new Date().toISOString();
    const hash = await sha256Hex(`${name}|${category}|${timestamp}`);
    const form = new FormData();
    form.append('file', blob, `${name}.mp3`);
    form.append('name', name);
    form.append('category', category);
    form.append('timestamp', timestamp);
    form.append('password', password);
    form.append('metaHash', hash);
    setUploading(true);
    setStatus('uploading...');
    try {
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        setStatus(`upload failed: ${data.error}`);
      } else {
        localStorage.setItem(LAST_PASSWORD_KEY, password);
        setStatus(`uploaded as ${data.id}`);
        setBlob(null);
        setPreviewUrl('');
        setName('');
      }
    } catch {
      setStatus('upload failed: network error');
    }
    setUploading(false);
  };

  return (
    <main>
      <h1>Voice Recorder</h1>
      <section>
        <button onClick={startRecording} disabled={recording}>Record</button>
        <button onClick={togglePause} disabled={!recording}>{paused ? 'Resume' : 'Pause'}</button>
        <button onClick={stopRecording} disabled={!recording}>Stop</button>
        {recording && <span className="timer">{formatTime(elapsed)}</span>}
      </section>
      <section>
        <label>
          Or import an audio file:
          <input type="file" accept="audio/*" onChange={onImport} />
        </label>
      </section>
      {previewUrl && <audio src={previewUrl} controls />}
      <section>
        <label>
          Name:
          <input type="text" value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label>
          Category:
          <select value={category} onChange={e => setCategory(e.target.value)}>
            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label>
          Password:
          <input type="password" value={password} autoComplete="current-password" onChange={e => setPassword(e.target.value)} />
        </label>
        <button onClick={upload} disabled={!blob || uploading}>Upload</button>
      </section>
      <p id="status">{status}</p>
    </main>
  );
}

async function blobToMp3(blob: Blob): Promise<Blob> {
  const lamejs = window.lamejs;
  if (!lamejs) return blob;
  const ctx = new AudioContext();
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  const channels = Math.min(audio.numberOfChannels, 2);
  const encoder = new lamejs.Mp3Encoder(channels, audio.sampleRate, 192);
  const left = audio.getChannelData(0);
  const right = channels > 1 ? audio.getChannelData(1) : null;
  const parts: BlobPart[] = [];
  const blockSize = 1152;
  for (let i = 0; i < left.length; i += blockSize) {
    const l = toInt16(left.subarray(i, i + blockSize));
    const r = right ? toInt16(right.subarray(i, i + blockSize)) : undefined;
    const buf = channels > 1 ? encoder.encodeBuffer(l, r) : encoder.encodeBuffer(l);
    if (buf.length > 0) parts.push(new Uint8Array(buf));
  }
  const end = encoder.flush();
  if (end.length > 0) parts.push(new Uint8Array(end));
  return new Blob(parts, { type: 'audio/mpeg' });
}

function toInt16(f32: Float32Array): Int16Array {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const s = Math.max(-1, Math.min(1, f32[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
