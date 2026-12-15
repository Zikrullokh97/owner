import React, { Suspense, lazy } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';

const AdminPage = lazy(() => import('./pages/AdminPage').then(m => ({ default: m.AdminPage })));
const DisplayPage = lazy(() => import('./pages/DisplayPage').then(m => ({ default: m.DisplayPage })));
const AudioClientPage = lazy(() => import('./pages/AudioClientPage').then(m => ({ default: m.AudioClientPage })));
const GlobalBellPlayer = lazy(() =>
  import('./components/GlobalBellPlayer').then(m => ({ default: m.GlobalBellPlayer }))
);

const PageFallback = () => (
  <div className="h-screen w-screen flex items-center justify-center bg-slate-950 text-slate-300 text-sm font-semibold">
    Жүктөлүүдө...
  </div>
);

export function App() {
  const path = window.location.pathname;

  const displayMatch = path.match(/^\/display\/(\d+)/);
  if (displayMatch) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<PageFallback />}>
          <DisplayPage monitorNumber={Number(displayMatch[1])} />
          <GlobalBellPlayer deviceKey={`display_${Number(displayMatch[1])}`} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  const audioMatch = path.match(/^\/audio\/(\d+)/);
  if (audioMatch) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<PageFallback />}>
          <AudioClientPage deviceNumber={Number(audioMatch[1])} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <Suspense fallback={<PageFallback />}>
        <AdminPage />
        <GlobalBellPlayer deviceKey="admin" />
      </Suspense>
    </ErrorBoundary>
  );
}

export default App;
