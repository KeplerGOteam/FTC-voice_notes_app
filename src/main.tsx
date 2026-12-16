import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { createRoot } from 'react-dom/client';
import Recorder from './Recorder';
import Panel from './Panel';
import Todos from './Todos';
import './style.css';

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <nav>
      <Link to="/">Recorder</Link>
      <Link to="/todos">Tasks</Link>
      <Link to="/admin">Admin Panel</Link>
    </nav>
    <Routes>
      <Route path="/" element={<Recorder />} />
      <Route path="/todos" element={<Todos />} />
      <Route path="/admin" element={<Panel />} />
    </Routes>
  </BrowserRouter>
);
