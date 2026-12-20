import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { User, Mail, Lock, Eye, EyeOff, AlertCircle, CheckCircle2 } from 'lucide-react';
import Input from '../../../components/ui/Input.jsx';
import Button from '../../../components/ui/Button.jsx';
import PasswordStrengthBar from './PasswordStrengthBar.jsx';
import { authApi } from '../api/authApi.js';
import {
  validateDisplayName,
  validateEmail,
  validatePassword,
  validatePasswordMatch,
} from '../validation/authValidation.js';

export const RegisterForm = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRegistered, setIsRegistered] = useState(false);

  const handleSubmit = async e => {
    e.preventDefault();
    setServerError(null);

    const errors = {};
    const nameErr = validateDisplayName(displayName);
    if (nameErr) errors.displayName = nameErr;

    const emailErr = validateEmail(email);
    if (emailErr) errors.email = emailErr;

    const passwordErr = validatePassword(password, true);
    if (passwordErr) errors.password = passwordErr;

    const matchErr = validatePasswordMatch(password, confirmPassword);
    if (matchErr) errors.confirmPassword = matchErr;

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      // Backend contract: { email, displayName, password }. confirmPassword is never sent!
      await authApi.register({
        email: email.trim(),
        displayName: displayName.trim(),
        password,
      });

      setIsRegistered(true);
    } catch (err) {
      if (err.status === 409) {
        setServerError('An account with this email address already exists.');
      } else if (err.status === 429) {
        setServerError('Too many registration attempts. Please try again in 15 minutes.');
      } else if (err.isNetworkError) {
        setServerError('Unable to reach server. Please check your network connection.');
      } else {
        setServerError(err.message || 'Registration failed. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isRegistered) {
    return (
      <div className="text-center space-y-4 py-2" role="status">
        <div className="mx-auto w-12 h-12 rounded-full bg-emerald-950/60 border border-emerald-800/80 flex items-center justify-center text-emerald-400">
          <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-text-primary">Account Created!</h2>
          <p className="text-xs text-text-muted mt-1 leading-relaxed">
            Your account for <strong className="text-text-primary">{email}</strong> has
            been successfully created. Please sign in to access your workspaces.
          </p>
        </div>
        <Button
          type="button"
          variant="primary"
          className="w-full mt-4"
          onClick={() => navigate('/login', { state: location.state })}
        >
          Proceed to Sign In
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

      <Input
        label="Full Name"
        id="register-name"
        name="displayName"
        type="text"
        autoComplete="name"
        required
        value={displayName}
        onChange={e => setDisplayName(e.target.value)}
        error={fieldErrors.displayName}
        placeholder="Jane Doe"
        icon={User}
        disabled={isSubmitting}
      />

      <Input
        label="Work Email"
        id="register-email"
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

      <div>
        <Input
          label="Password"
          id="register-password"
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
        label="Confirm Password"
        id="register-confirm-password"
        name="confirmPassword"
        type={showConfirmPassword ? 'text' : 'password'}
        autoComplete="new-password"
        required
        value={confirmPassword}
        onChange={e => setConfirmPassword(e.target.value)}
        error={fieldErrors.confirmPassword}
        placeholder="Re-enter password"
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
        Create Account
      </Button>

      <div className="pt-3 text-center text-xs text-text-muted border-t border-border-subtle mt-4">
        <span>Already have an account? </span>
        <Link
          to="/login"
          state={location.state}
          className="text-accent-light hover:text-accent font-medium transition-colors focus-visible:outline-none focus-visible:underline"
        >
          Sign in
        </Link>
      </div>
    </form>
  );
};

export default RegisterForm;
