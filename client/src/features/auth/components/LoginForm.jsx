import React, { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, AlertCircle } from 'lucide-react';
import Input from '../../../components/ui/Input.jsx';
import Button from '../../../components/ui/Button.jsx';
import { useAuth } from '../hooks/useAuth.js';
import {
  validateEmail,
  validatePassword,
  normalizeEmail,
} from '../validation/authValidation.js';
import { getSafeRedirectTarget } from '../../../lib/security/safeRedirect.js';

export const LoginForm = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async e => {
    e.preventDefault();
    setServerError(null);

    // Client-side field validations
    const errors = {};
    const emailErr = validateEmail(email);
    if (emailErr) errors.email = emailErr;

    const passwordErr = validatePassword(password, false);
    if (passwordErr) errors.password = passwordErr;

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      await login({ email: normalizeEmail(email), password });

      const destination = getSafeRedirectTarget(location.state?.from);
      navigate(destination, { replace: true });
    } catch (err) {
      // Map server error cleanly to user-friendly message
      if (err.status === 401 || err.code === 'INVALID_CREDENTIALS') {
        setServerError('Invalid email or password. Please try again.');
      } else if (err.status === 429) {
        setServerError(
          'Too many login attempts. Please wait 15 minutes before retrying.'
        );
      } else if (err.isNetworkError) {
        setServerError(
          'Unable to reach TaskFlow service. Please check your network connection.'
        );
      } else {
        setServerError(err.message || 'Login failed. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const passwordToggle = (
    <button
      type="button"
      onClick={() => setShowPassword(prev => !prev)}
      aria-label={showPassword ? 'Hide password' : 'Show password'}
      className="p-1 text-text-muted hover:text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
    >
      {showPassword ? (
        <EyeOff className="w-4 h-4" aria-hidden="true" />
      ) : (
        <Eye className="w-4 h-4" aria-hidden="true" />
      )}
    </button>
  );

  const errorNotice = serverError || location.state?.error || null;
  const warningNotice = !errorNotice ? location.state?.warning || null : null;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {errorNotice && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-red-400 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorNotice}</span>
        </div>
      )}
      {warningNotice && (
        <div
          role="status"
          className="p-3 rounded-lg bg-amber-950/40 border border-amber-700/60 text-amber-300 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{warningNotice}</span>
        </div>
      )}

      <Input
        label="Email Address"
        id="login-email"
        name="email"
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={e => setEmail(e.target.value)}
        error={fieldErrors.email}
        placeholder="you@company.com"
        icon={Mail}
        disabled={isSubmitting}
      />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="login-password"
            className="text-xs font-medium text-text-primary"
          >
            Password <span className="text-accent">*</span>
          </label>
          <Link
            to="/forgot-password"
            className="text-xs text-accent-light hover:text-accent transition-colors focus-visible:outline-none focus-visible:underline"
          >
            Forgot password?
          </Link>
        </div>
        <Input
          id="login-password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
          required
          value={password}
          onChange={e => setPassword(e.target.value)}
          error={fieldErrors.password}
          placeholder="••••••••••••"
          icon={Lock}
          rightElement={passwordToggle}
          disabled={isSubmitting}
        />
      </div>

      <Button
        type="submit"
        variant="primary"
        className="w-full mt-2"
        isLoading={isSubmitting}
        disabled={isSubmitting}
      >
        Sign In
      </Button>

      <div className="pt-3 text-center text-xs text-text-muted border-t border-border-subtle mt-4">
        <span>Don&apos;t have an account? </span>
        <Link
          to="/register"
          state={location.state}
          className="text-accent-light hover:text-accent font-medium transition-colors focus-visible:outline-none focus-visible:underline"
        >
          Create account
        </Link>
      </div>
    </form>
  );
};

export default LoginForm;
