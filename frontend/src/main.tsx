import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

// The server puts the test's name into <title> for link previews; the open tab keeps the site
// title as before, since the SPA doesn't update it on navigation.
document.title = 'Atlas — Платформа для подготовки к экзаменам';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
