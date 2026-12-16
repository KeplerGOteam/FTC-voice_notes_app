import { useEffect, useState } from 'react';
import { LAST_PASSWORD_KEY, STATUS_LABELS, Todo } from './common';

export default function Todos() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [password, setPassword] = useState(() => localStorage.getItem(LAST_PASSWORD_KEY) || '');
  const [myName, setMyName] = useState(() => localStorage.getItem('todoName') || '');
  const [status, setStatus] = useState('');

  const refresh = async () => {
    const res = await fetch('/api/todos');
    if (res.ok) setTodos(await res.json());
  };

  useEffect(() => {
    refresh().catch(() => setStatus('could not load tasks'));
  }, []);

  const saveName = (value: string) => {
    setMyName(value);
    localStorage.setItem('todoName', value);
  };

  const authed = () => {
    if (!password.trim()) {
      setStatus('enter the team password first');
      return false;
    }
    if (!myName.trim()) {
      setStatus('enter your name first');
      return false;
    }
    return true;
  };

  const act = async (url: string, body: object, doneMsg: string): Promise<boolean> => {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      let data: any = {};
      try {
        data = await res.json();
      } catch {
        data = { error: `server returned HTTP ${res.status}` };
      }
      if (!res.ok) {
        setStatus(`${doneMsg} failed: ${data.error}`);
        return false;
      }
      await refresh();
      setStatus('');
      return true;
    } catch (err) {
      setStatus(`${doneMsg} failed: ${err instanceof Error ? err.message : 'no connection to server'}`);
      return false;
    }
  };

  const claim = (todo: Todo) => {
    if (!authed()) return;
    act('/api/todos/claim', { password, id: todo.id, name: myName.trim() }, 'sign up');
  };

  const markDone = (todo: Todo) => {
    if (!authed()) return;
    act('/api/todos/done', { password, id: todo.id, name: myName.trim() }, 'mark done');
  };

  const renderTodo = (todo: Todo) => (
    <div key={todo.id} className={todo.status === 'FINISHED' ? 'todo-card todo-done' : 'todo-card'}>
      <div className="todo-text">{todo.title || todo.text}</div>
      {todo.title && <div className="todo-desc">{todo.text}</div>}
      <div className="todo-meta">
        <span className="tag-chip">{todo.tag}</span>
        {todo.status !== 'NEW' && todo.status !== 'FINISHED' && <span>{STATUS_LABELS[todo.status]}</span>}
        {todo.assignees.length > 0 && <span>for: {todo.assignees.join(', ')}</span>}
        {todo.doers.length > 0 && <span>on it: {todo.doers.join(', ')}</span>}
        {todo.source === 'ai' && <span className="muted">from recording: {todo.recording}</span>}
        {todo.status === 'FINISHED' && todo.doneBy && <span className="muted">done by {todo.doneBy}</span>}
      </div>
      {todo.status !== 'FINISHED' && (
        <div className="todo-actions">
          <button onClick={() => claim(todo)}>
            {todo.doers.includes(myName.trim()) ? 'Leave' : "I'm on it"}
          </button>
          <button onClick={() => markDone(todo)}>Mark done</button>
        </div>
      )}
    </div>
  );

  const open = todos.filter(t => t.status !== 'FINISHED');
  const finished = todos.filter(t => t.status === 'FINISHED');

  return (
    <main>
      <h1>Task list</h1>
      <section>
        <label>
          Your name:
          <input type="text" value={myName} onChange={e => saveName(e.target.value)} />
        </label>
        <label>
          Team password:
          <input type="password" value={password} autoComplete="current-password" onChange={e => setPassword(e.target.value)} />
        </label>
      </section>
      {open.length === 0 && finished.length === 0 && <p className="muted">no tasks yet</p>}
      {open.length > 0 && <section className="todo-list">{open.map(renderTodo)}</section>}
      {finished.length > 0 && (
        <>
          <h3>Finished</h3>
          <section className="todo-list">{finished.map(renderTodo)}</section>
        </>
      )}
      <p id="status">{status}</p>
    </main>
  );
}
