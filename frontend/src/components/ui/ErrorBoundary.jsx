import { Component } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected display error occurred.',
    };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('CampusPass UI error:', error, info);
  }

  handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.href = '/login';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-surface-bg p-6">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 shadow-elevated text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-bold text-slate-900">Something went wrong</h1>
            <p className="mt-2 text-xs text-surface-muted break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="btn-primary mt-6 w-full"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Reload CampusPass</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
