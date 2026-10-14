import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
      console.error('SikhyaSetu offline caching could not be enabled.', error);
    });
  });
}

const rootElement = document.getElementById('root');

if (!rootElement) {
  const message = document.createElement('p');
  message.textContent = 'SikhyaSetu could not start because its application mount element is missing.';
  document.body.replaceChildren(message);
  throw new Error(message.textContent);
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
