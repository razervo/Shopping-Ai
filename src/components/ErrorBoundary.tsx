import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Something unexpected happened.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          friendly = parsed.error.includes('Quota exceeded')
            ? 'Daily database quota exceeded. Quota resets at midnight Pacific time.'
            : `Database issue (${parsed.operationType || 'request'}): ${parsed.error}`;
        }
      } catch {
        // Keep original message
      }

      return (
        <div className="min-h-screen bg-[#FAF6F0] dark:bg-[#111917] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#192320] rounded-3xl p-8 shadow-sm border border-[#1A2421]/8 dark:border-white/10 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#D95D1A]/10 text-[#D95D1A] flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-[#1A2421] dark:text-[#F4F1EA] mb-2">
              Unable to load view
            </h1>
            <p className="text-sm text-[#5C6B66] dark:text-[#A3B3AE] mb-6 leading-relaxed">
              {friendly}
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Shopping Hisab
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
