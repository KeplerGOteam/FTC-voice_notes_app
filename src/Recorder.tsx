declare global {
  interface Window {
    lamejs?: any;
  }
}

import { useEffect, useRef, useState } from 'react';
import { sha256Hex, LAST_PASSWORD_KEY, ENTRY_TYPES } from './common';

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
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [entryType, setEntryType] = useState('other');
  const [peopleOptions, setPeopleOptions] = useState<string[]>([]);
  const [selectedPeople, setSelectedPeople] = useState<Set<string>>(new Set());
  const [guidance, setGuidance] = useState('');
  const [showGuidance, setShowGuidance] = useState(false);

  useEffect(() => {
    fetch('/api/people')
      .then(r => r.json())
      .then(setPeopleOptions)
      .catch(() => {});
    fetch('/api/guidance')
      .then(r => r.json())
      .then(async d => {
        const g = d.guidance || '';
        setGuidance(g);
        if (g) {
          const seen = localStorage.getItem('guidanceSeenHash');
          if (seen !== await sha256Hex(g)) setShowGuidance(true);
        }
      })
      .catch(() => {});
  }, []);

  const dismissGuidance = async () => {
    localStorage.setItem('guidanceSeenHash', await sha256Hex(guidance));
    setShowGuidance(false);
  };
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
      setStatus('microphone blocked - browsers only allow it on HTTPS (or localhost). Open the site via https:// or import a file instead.');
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

  const onAddPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) setPhotos(prev => [...prev, ...files]);
    e.target.value = '';
  };

  const removePhoto = (idx: number) => {
    setPhotos(prev => prev.filter((_, i) => i !== idx));
  };

  const togglePerson = (p: string) => {
    setSelectedPeople(prev => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  const upload = async () => {
    if (uploading) return;
    if (!blob && !note.trim()) {
      setStatus('nothing to upload: record/import audio or write a text note');
      return;
    }
    if (!name.trim()) {
      setStatus('enter a name first');
      return;
    }
    const timestamp = new Date().toISOString();
    const peopleList = peopleOptions.filter(p => selectedPeople.has(p));
    const hash = await sha256Hex(`${name}|${category}|${timestamp}|${note}|${entryType}|${peopleList.join('|')}`);
    const form = new FormData();
    if (blob) form.append('file', blob, `${name}.mp3`);
    form.append('name', name);
    form.append('category', category);
    form.append('timestamp', timestamp);
    form.append('password', password);
    form.append('note', note);
    form.append('type', entryType);
    peopleList.forEach(p => form.append('people', p));
    form.append('metaHash', hash);
    photos.forEach(p => form.append('photos', p));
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
        setNote('');
        setPhotos([]);
        setSelectedPeople(new Set());
        setEntryType('other');
      }
    } catch (err) {
      setStatus(`upload failed: ${err instanceof Error ? err.message : 'no connection to server'}`);
    }
    setUploading(false);
  };

  return (
    <main>
      <h1>
        Voice Recorder
        {guidance && (
          <button className="info-btn" title="note instructions" onClick={() => setShowGuidance(true)}>i</button>
        )}
      </h1>
      {showGuidance && guidance && (
        <div className="modal-backdrop" onClick={() => setShowGuidance(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3>How to structure your notes</h3>
            <p className="guidance-text">{guidance}</p>
            <button onClick={dismissGuidance}>Don't show again</button>
            <button onClick={() => setShowGuidance(false)}>Close</button>
          </div>
        </div>
      )}
      <section>
        <button onClick={startRecording} disabled={recording}>Record</button>
        <button onClick={togglePause} disabled={!recording}>{paused ? 'Resume' : 'Pause'}</button>
        <button onClick={stopRecording} disabled={!recording}>Stop</button>
        {recording && <span className="timer">{formatTime(elapsed)}</span>}
      </section>
      <section>
        <label>
          Or import an audio file:
          <input type="file" accept="audio/*,video/mp4,.mp4" onChange={onImport} />
        </label>
      </section>
      {previewUrl && <audio src={previewUrl} controls />}
      <section>
        <label>
          Note:
          <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="optional text note - can be sent with the audio or on its own" />
        </label>
      </section>
      <section>
        <label>
          Add photos:
          <input type="file" accept="image/*" multiple onChange={onAddPhotos} />
        </label>
      </section>
      {photos.length > 0 && (
        <div className="photo-grid">
          {photos.map((p, i) => (
            <div key={i} className="photo-item">
              <img src={URL.createObjectURL(p)} alt={`photo ${i + 1}`} />
              <button onClick={() => removePhoto(i)}>x</button>
            </div>
          ))}
        </div>
      )}
      {peopleOptions.length > 0 && (
        <section className="chips">
          {peopleOptions.map(p => (
            <button
              key={p}
              className={selectedPeople.has(p) ? 'chip chip-on' : 'chip'}
              onClick={() => togglePerson(p)}
            >
              {p}
            </button>
          ))}
        </section>
      )}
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
          Type:
          <select value={entryType} onChange={e => setEntryType(e.target.value)}>
            {ENTRY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label>
          Password:
          <input type="password" value={password} autoComplete="current-password" onChange={e => setPassword(e.target.value)} />
        </label>
        <button onClick={upload} disabled={uploading}>Upload</button>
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
