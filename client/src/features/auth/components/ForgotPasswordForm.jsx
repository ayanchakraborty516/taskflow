import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';
import Input from '../../../components/ui/Input.jsx';
import Button from '../../../components/ui/Button.jsx';
import { authApi } from '../api/authApi.js';
import { validateEmail } from '../validation/authValidation.js';

export const ForgotPasswordForm = () => {
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState(null);
  const [serverError, setServerError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);

  const handleSubmit = async e => {
    e.preventDefault();
    setServerError(null);

    const err = validateEmail(email);
    if (err) {
      setFieldError(err);
      return;
    }

    setFieldError(null);
    setIsSubmitting(true);

    try {
      await authApi.forgotPassword({ email: email.trim() });
      // Anti-enumeration guarantee: always display generic message regardless of account presence
      setIsSubmitted(true);
    } catch (apiErr) {
      if (apiErr.status === 429) {
        setServerError(
          'Too many password reset requests. Please wait 15 minutes before trying again.'
        );
      } else if (apiErr.isNetworkError) {
        setServerError('Unable to reach server. Please check your network connection.');
      } else {
        // Fallback for general server errors
        setServerError(
          apiErr.message || 'Unable to request password reset. Please try again.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSubmitted) {
    return (
      <div className="text-center space-y-4 py-2" role="status">
        <div className="mx-auto w-12 h-12 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
          <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-text-primary">
            Instructions Dispatched
          </h2>
          <p className="text-xs text-text-muted mt-2 leading-relaxed">
            If an eligible account exists for{' '}
            <strong className="text-text-primary">{email}</strong>, password reset
            instructions will be sent. Please check your inbox and spam folders.
          </p>
        </div>
        <div className="pt-2">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs text-accent-light hover:text-accent font-medium transition-colors focus-visible:outline-none focus-visible:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Return to Sign In</span>
          </Link>
        </div>
      </div>
    );
  }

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

      <p className="text-xs text-text-muted leading-relaxed">
        Enter your registered email address below. We will send you a link to securely
        choose a new password.
      </p>

      <Input
        label="Account Email"
        id="forgot-email"
        name="email"
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={e => setEmail(e.target.value)}
        error={fieldError}
        placeholder="you@company.com"
        icon={Mail}
        disabled={isSubmitting}
      />

      <Button
        type="submit"
        variant="primary"
        className="w-full mt-2"
        isLoading={isSubmitting}
        disabled={isSubmitting}
      >
        Send Reset Link
      </Button>

      <div className="pt-3 text-center text-xs text-text-muted border-t border-border-subtle mt-4">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-accent-light hover:text-accent font-medium transition-colors focus-visible:outline-none focus-visible:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Sign In</span>
        </Link>
      </div>
    </form>
  );
};

export default ForgotPasswordForm;
