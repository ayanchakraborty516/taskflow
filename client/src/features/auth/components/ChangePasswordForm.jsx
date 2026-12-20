import React, { useState, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Eye, EyeOff, AlertCircle, CheckCircle2 } from 'lucide-react';
import Input from '../../../components/ui/Input.jsx';
import Button from '../../../components/ui/Button.jsx';
import PasswordStrengthBar from './PasswordStrengthBar.jsx';
import { AuthContext } from '../../../app/providers/AuthProvider.jsx';
import { validatePassword, validatePasswordMatch } from '../validation/authValidation.js';

export const ChangePasswordForm = () => {
  const auth = useContext(AuthContext);
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const handleSubmit = async e => {
    e.preventDefault();
    setServerError(null);

    const errors = {};
    if (!currentPassword) {
      errors.currentPassword = 'Current password is required.';
    }

    const pwErr = validatePassword(newPassword, true);
    if (pwErr) {
      errors.newPassword = pwErr;
    } else if (currentPassword && currentPassword === newPassword) {
      errors.newPassword = 'New password cannot be identical to current password.';
    }

    const matchErr = validatePasswordMatch(newPassword, confirmNewPassword);
    if (matchErr) {
      errors.confirmNewPassword = matchErr;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      // Backend contract: { currentPassword, newPassword }
      if (auth?.changePassword) {
        await auth.changePassword({ currentPassword, newPassword });
      }

      setIsSuccess(true);
      // Wait briefly so the user sees the confirmation before navigating to login
      setTimeout(() => {
        navigate('/login', { replace: true });
      }, 1500);
    } catch (err) {
      if (err.code === 'INVALID_CREDENTIALS' || err.status === 401) {
        setFieldErrors({
          currentPassword: 'The current password you entered is incorrect.',
        });
      } else if (err.code === 'PASSWORD_REUSE_FORBIDDEN') {
        setFieldErrors({
          newPassword: 'New password cannot be identical to your current password.',
        });
      } else if (err.code === 'CONCURRENT_CREDENTIAL_MUTATION' || err.status === 409) {
        setServerError(
          'Credentials were modified in another session. Please log in again.'
        );
      } else if (err.status === 429) {
        setServerError('Too many password change attempts. Please wait 15 minutes.');
      } else if (err.isNetworkError) {
        setServerError('Unable to reach server. Please check your network connection.');
      } else {
        setServerError(err.message || 'Failed to update password. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentPasswordToggle = (
    <button
      type="button"
      onClick={() => setShowCurrentPassword(p => !p)}
      aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
      className="p-1 text-text-muted hover:text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
    >
      {showCurrentPassword ? (
        <EyeOff className="w-4 h-4" aria-hidden="true" />
      ) : (
        <Eye className="w-4 h-4" aria-hidden="true" />
      )}
    </button>
  );

  const newPasswordToggle = (
    <button
      type="button"
      onClick={() => setShowNewPassword(p => !p)}
      aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
      className="p-1 text-text-muted hover:text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
    >
      {showNewPassword ? (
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
    <form onSubmit={handleSubmit} noValidate className="space-y-4 max-w-lg">
      {serverError && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-red-400 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      {isSuccess && (
        <div
          role="status"
          className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-emerald-400 text-xs flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Password updated successfully. All active sessions have been revoked.
            Redirecting to sign in...
          </span>
        </div>
      )}

      <Input
        label="Current Password"
        id="change-current-password"
        name="currentPassword"
        type={showCurrentPassword ? 'text' : 'password'}
        autoComplete="current-password"
        required
        value={currentPassword}
        onChange={e => setCurrentPassword(e.target.value)}
        error={fieldErrors.currentPassword}
        placeholder="••••••••••••"
        icon={Lock}
        rightElement={currentPasswordToggle}
        disabled={isSubmitting || isSuccess}
      />

      <div>
        <Input
          label="New Password"
          id="change-new-password"
          name="newPassword"
          type={showNewPassword ? 'text' : 'password'}
          autoComplete="new-password"
          required
          value={newPassword}
          onChange={e => setNewPassword(e.target.value)}
          error={fieldErrors.newPassword}
          placeholder="At least 10 characters"
          icon={Lock}
          rightElement={newPasswordToggle}
          disabled={isSubmitting || isSuccess}
        />
        <PasswordStrengthBar password={newPassword} />
      </div>

      <Input
        label="Confirm New Password"
        id="change-confirm-password"
        name="confirmNewPassword"
        type={showConfirmPassword ? 'text' : 'password'}
        autoComplete="new-password"
        required
        value={confirmNewPassword}
        onChange={e => setConfirmNewPassword(e.target.value)}
        error={fieldErrors.confirmNewPassword}
        placeholder="Re-enter new password"
        icon={Lock}
        rightElement={confirmPasswordToggle}
        disabled={isSubmitting || isSuccess}
      />

      <Button
        type="submit"
        variant="primary"
        isLoading={isSubmitting}
        disabled={isSubmitting || isSuccess}
      >
        Update Password
      </Button>
    </form>
  );
};

export default ChangePasswordForm;
