import React from 'react';

export class ErrorBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return (
      <main className="status-screen" role="alert">
        <div className="card">
          <h1>Something went wrong</h1>
          <p>Your saved work is safe. Reload TaskFlow to continue.</p>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload TaskFlow</button>
        </div>
      </main>
    );
    return this.props.children;
  }
}

export const LoadingScreen = () => (
  <div className="status-screen" role="status"><div><div className="brand-icon">T</div><p>Loading TaskFlow…</p></div></div>
);
