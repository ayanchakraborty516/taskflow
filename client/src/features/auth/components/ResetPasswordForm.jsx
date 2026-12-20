import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import Input from '../../../components/ui/Input.jsx';
import Button from '../../../components/ui/Button.jsx';
import PasswordStrengthBar from './PasswordStrengthBar.jsx';
import { authApi } from '../api/authApi.js';
import {
  validatePassword,
  validatePasswordMatch,
  validateResetToken,
} from '../validation/authValidation.js';

export const ResetPasswordForm = () => {
  const navigate = useNavigate();

  // In-memory token storage (isolated in React state, never written to disk/storage)
  const [token, setToken] = useState(() => {
    try {
      const hash = typeof window !== 'undefined' ? window.location.hash || '' : '';
      if (hash.startsWith('#token=')) {
        return hash.substring(7);
      }
      if (hash.includes('token=')) {
        const params = new URLSearchParams(hash.replace(/^#/, ''));
        return params.get('token');
      }
      if (hash.length > 1) {
        return hash.substring(1);
      }
    } catch {
      return null;
    }
    return null;
  });
  const [tokenError, setTokenError] = useState(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  // Validate and immediately scrub token from URL fragment upon mount
  useEffect(() => {
    // Immediately scrub token from address bar and browser history to prevent leakage
    if (
      typeof window !== 'undefined' &&
      window.location.hash &&
      window.history &&
      window.history.replaceState
    ) {
      window.history.replaceState(null, '', window.location.pathname);
    }

    if (!token) {
      setTokenError('The password reset link is invalid or malformed.');
      return;
    }

    const formatError = validateResetToken(token);
    if (formatError) {
      setTokenError('The password reset link is invalid or malformed.');
    }
  }, []);

  const handleSubmit = async e => {
    e.preventDefault();
    setServerError(null);

    if (!token) {
      setTokenError('Missing or invalid reset token. Please request a new link.');
      return;
    }

    const errors = {};
    const pwErr = validatePassword(password, true);
    if (pwErr) errors.password = pwErr;

    const matchErr = validatePasswordMatch(password, confirmPassword);
    if (matchErr) errors.confirmPassword = matchErr;

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      // Wire contract: { token, password }
      await authApi.resetPassword({
        token,
        password,
      });

      // Purge token from memory immediately upon consumption
      setToken(null);
      setIsSuccess(true);
    } catch (err) {
      if (err.status === 400 || err.code === 'INVALID_RESET_TOKEN') {
        setServerError(
          'This password reset link has expired or has already been used. Please request a new one.'
        );
      } else if (err.status === 429) {
        setServerError(
          'Too many password reset attempts. Please wait 15 minutes before trying again.'
        );
      } else if (err.isNetworkError) {
        setServerError('Unable to reach server. Please check your network connection.');
      } else {
        setServerError(err.message || 'Failed to reset password. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Malformed or missing token screen
  if (tokenError) {
    return (
      <div className="text-center space-y-4 py-2" role="alert">
        <div className="mx-auto w-12 h-12 rounded-full bg-red-950/60 border border-red-800/80 flex items-center justify-center text-red-400">
          <AlertTriangle className="w-6 h-6" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-text-primary">
            Invalid Reset Link
          </h2>
          <p className="text-xs text-text-muted mt-2 leading-relaxed">
            {tokenError} Password reset links are single-use and expire after 1 hour.
          </p>
        </div>
        <div className="pt-2">
          <Button
            type="button"
            variant="primary"
            className="w-full"
            onClick={() => navigate('/forgot-password')}
          >
            Request New Reset Link
          </Button>
        </div>
        <div className="pt-2">
          <Link
            to="/login"
            className="text-xs text-text-muted hover:text-text-primary transition-colors focus-visible:outline-none focus-visible:underline"
          >
            Return to Sign In
          </Link>
        </div>
      </div>
    );
  }

  // Successful reset screen
  if (isSuccess) {
    return (
      <div className="text-center space-y-4 py-2" role="status">
        <div className="mx-auto w-12 h-12 rounded-full bg-emerald-950/60 border border-emerald-800/80 flex items-center justify-center text-emerald-400">
          <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-text-primary">
            Password Reset Complete
          </h2>
          <p className="text-xs text-text-muted mt-2 leading-relaxed">
            Your password has been securely updated and all previous sessions have been
            revoked. You can now sign in with your new credentials.
          </p>
        </div>
        <Button
          type="button"
          variant="primary"
          className="w-full mt-4"
          onClick={() => navigate('/login')}
        >
          Sign In with New Password
        </Button>
      </div>
    );
  }

  const passwordToggle = (
    <button
      type="button"
      onClick={() => setShowPassword(p => !p)}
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

  const confirmPasswordToggle = (
    <button
      type="button"
      onClick={() => setShowConfirmPassword(p => !p)}
      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
      className="p-1 text-text-muted hover:text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
    >
      {showConfirmPassword ? (
        <EyeOff className="w-4 h-4" aria-hidden="true" />
      ) : (
        <Eye className="w-4 h-4" aria-hidden="true" />
      )}
    </button>
  );

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {serverError && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-red-400 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      <div>
        <Input
          label="New Password"
          id="reset-new-password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          autoComplete="new-password"
          required
          value={password}
          onChange={e => setPassword(e.target.value)}
          error={fieldErrors.password}
          placeholder="At least 10 characters"
          icon={Lock}
          rightElement={passwordToggle}
          disabled={isSubmitting}
        />
        <PasswordStrengthBar password={password} />
      </div>

      <Input
        label="Confirm New Password"
        id="reset-confirm-password"
        name="confirmPassword"
        type={showConfirmPassword ? 'text' : 'password'}
        autoComplete="new-password"
        required
        value={confirmPassword}
        onChange={e => setConfirmPassword(e.target.value)}
        error={fieldErrors.confirmPassword}
        placeholder="Re-enter new password"
        icon={Lock}
        rightElement={confirmPasswordToggle}
        disabled={isSubmitting}
      />

      <Button
        type="submit"
        variant="primary"
        className="w-full mt-2"
        isLoading={isSubmitting}
        disabled={isSubmitting}
      >
        Set New Password
      </Button>

      <div className="pt-3 text-center text-xs text-text-muted border-t border-border-subtle mt-4">
        <Link
          to="/login"
          className="text-accent-light hover:text-accent font-medium transition-colors focus-visible:outline-none focus-visible:underline"
        >
          Back to Sign In
        </Link>
      </div>
    </form>
  );
};

export default ResetPasswordForm;
