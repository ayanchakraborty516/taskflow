import React, { useState } from 'react';
import { Link, useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export const LoginPage = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { login, isAuthenticated } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (error) { toast.error(error.message || 'Unable to sign in.'); }
    finally { setIsSubmitting(false); }
  };

  return (
    <main className="auth-page" id="main-content">
      <div className="auth-layout">
        <Link to="/" className="auth-brand"><span className="brand-icon" aria-hidden="true">T</span>TaskFlow</Link>
        <div className="card auth-card">
          <h1>Welcome back</h1>
          <p className="auth-intro">Sign in to pick up where your team left off.</p>
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="login-email" className="form-label">Email address</label>
              <input id="login-email" name="email" type="email" autoComplete="username" className="form-input"
                placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus maxLength={254} />
            </div>
            <div className="form-group">
              <label htmlFor="login-password" className="form-label">Password</label>
              <div className="password-field">
                <input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
                  className="form-input" value={password} onChange={(e) => setPassword(e.target.value)} required />
                <button type="button" className="password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>
                  <span className="material-symbols-outlined" aria-hidden="true">{showPassword ? 'visibility_off' : 'visibility'}</span>
                </button>
              </div>
            </div>
            <button className="btn btn-primary auth-submit" type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Signing in?' : 'Sign in'}
            </button>
          </form>
          <p className="auth-footer">New to TaskFlow? <Link to="/register">Create your workspace</Link></p>
        </div>
        <p className="auth-caption">A little more clarity. A lot more progress.</p>
      </div>
    </main>
  );
};
