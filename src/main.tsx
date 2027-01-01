import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './components/App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './style.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary message="Something on this page failed.">
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
