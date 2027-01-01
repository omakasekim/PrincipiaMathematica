import React from 'react';

/** Keeps a failed part of the page from taking the whole page with it. */
export class ErrorBoundary extends React.Component<{ message: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty-state" role="alert">
        <p>{this.props.message}</p>
        <button onClick={() => location.reload()}>Reload the page</button>
      </div>
    );
  }
}
