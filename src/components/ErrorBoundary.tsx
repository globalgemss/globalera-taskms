import React from 'react'

type State = { hasError: boolean; message: string }

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected error occurred' }
  }

  componentDidCatch(error: Error) {
    try {
      void fetch('/api/client-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: error?.message || 'React error',
          stack: (error?.stack || '').slice(0, 800),
          path: window.location.pathname,
        }),
      }).catch(() => {})
    } catch {
      // Ignore logging failures
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="setup-warning" role="alert">
          <div className="brandmark">GE</div>
          <h1>Something went wrong</h1>
          <p>{this.state.message || 'Please reload the page to continue.'}</p>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
