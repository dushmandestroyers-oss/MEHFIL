import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        if (parsed.error.toLowerCase().includes('quota exceeded')) {
          readable = 'Database daily free-tier quota was reached. Quota resets daily at midnight Pacific.';
        } else if (parsed.error.toLowerCase().includes('permission')) {
          readable = `Permission denied while trying to ${parsed.operationType || 'access'} ${parsed.path || 'data'}. Please sign in with an authorized account.`;
        } else {
          readable = parsed.error;
        }
      }
    } catch {
      // keep raw readable message
    }
    return { hasError: true, message: readable };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] text-[#1C1917] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-stone-200 rounded-xl p-8 shadow-sm">
            <p className="text-xs font-medium tracking-wider uppercase text-amber-800 mb-2">
              Mehfil Platform
            </p>
            <h1 className="font-['Cormorant_Garamond'] text-3xl font-semibold mb-3">
              Something interrupted your session
            </h1>
            <p className="text-sm text-stone-600 leading-relaxed mb-6">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="px-5 py-2.5 bg-[#1C1917] text-white text-sm font-medium rounded-lg hover:bg-stone-800 transition-colors"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
