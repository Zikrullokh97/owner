import React from 'react';
import { AdminPage } from './pages/AdminPage';
import { DisplayPage } from './pages/DisplayPage';
import { AudioClientPage } from './pages/AudioClientPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlobalBellPlayer } from './components/GlobalBellPlayer';

export function App() {
  const path = window.location.pathname;

  const displayMatch = path.match(/^\/display\/(\d+)/);
  if (displayMatch) {
    return (
      <ErrorBoundary>
        <DisplayPage monitorNumber={Number(displayMatch[1])} />
        <GlobalBellPlayer deviceKey={`display_${Number(displayMatch[1])}`} />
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
      <GlobalBellPlayer deviceKey="admin" />
    </ErrorBoundary>
  );
}

export default App;
