import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import Button from './Button.jsx';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    if (import.meta.env.DEV) {
      console.error('ErrorBoundary caught render error:', error, errorInfo);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div
          role="alert"
          className="min-h-[320px] w-full flex flex-col items-center justify-center p-6 text-center bg-background text-text-primary"
        >
          <div className="max-w-md w-full rounded-xl border border-border-subtle bg-surface p-6 space-y-4">
            <div className="w-10 h-10 mx-auto rounded-lg bg-red-950/60 border border-red-800/50 flex items-center justify-center text-red-400">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-text-primary">
                Something went wrong
              </h2>
              <p className="text-xs text-text-muted leading-relaxed">
                An unexpected display error occurred. You can try again or reload the
                page.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={this.handleReset}>
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Try Again
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => window.location.reload()}
              >
                Reload Page
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
