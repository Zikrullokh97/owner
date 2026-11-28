import React from 'react';
import { DocumentsPage } from './pages/DocumentsPage';
import { AdminPage } from './pages/AdminPage';
import { DisplayPage } from './pages/DisplayPage';
import { AudioClientPage } from './pages/AudioClientPage';
import { AttendPage } from './pages/AttendPage';
import { ErrorBoundary } from './components/ErrorBoundary';

export function App() {
  const path = window.location.pathname;

  if (path === '/documents' || path === '/documents/') return <ErrorBoundary><DocumentsPage /></ErrorBoundary>;

  if (path === '/attend' || path.startsWith('/attend/')) {
    return (
      <ErrorBoundary>
        <AttendPage />
      </ErrorBoundary>
    );
  }

  const displayMatch = path.match(/^\/display\/(\d+)/);
  if (displayMatch) {
    return (
      <ErrorBoundary>
        <DisplayPage monitorNumber={Number(displayMatch[1])} />
      </ErrorBoundary>
    );
  }

  const audioMatch = path.match(/^\/audio\/(\d+)/);
  if (audioMatch) {
    return (
      <ErrorBoundary>
        <AudioClientPage deviceNumber={Number(audioMatch[1])} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <AdminPage />
    </ErrorBoundary>
  );
}

export default App;
