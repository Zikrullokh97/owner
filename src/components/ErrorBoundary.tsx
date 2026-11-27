import React from 'react';

interface State {
  hasError: boolean;
  errorMsg: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  private retryTimer: number | null = null;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMsg: error?.message || 'Unexpected render error' };
  }

  componentDidCatch() {
    // Automatically recover after 5 seconds on Smart TVs / Android TV Boxes
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      this.setState({ hasError: false, errorMsg: '' });
    }, 5000);
  }

  componentWillUnmount() {
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#060D1F] text-white flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="text-lg font-extrabold text-indigo-300">EduSphere Smart Display</div>
          <div className="text-xs text-slate-300">Интерфейс автоматтык түрдө калыбына келтирилүүдө...</div>
          <button
            onClick={() => this.setState({ hasError: false, errorMsg: '' })}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
          >
            Кайра жүктөө
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
