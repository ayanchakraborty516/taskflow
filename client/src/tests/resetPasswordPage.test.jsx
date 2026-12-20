import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ResetPasswordPage from '../features/auth/pages/ResetPasswordPage.jsx';
import { authApi } from '../features/auth/api/authApi.js';
import { ApiError } from '../lib/api/apiError.js';

const VALID_43_CHAR_TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP1';

const renderResetPasswordPage = (hash = `#token=${VALID_43_CHAR_TOKEN}`) => {
  window.location.hash = hash;

  return render(
    <MemoryRouter
      initialEntries={['/reset-password']}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route
          path="/forgot-password"
          element={<div data-testid="forgot-password-page">Forgot Password</div>}
        />
        <Route path="/login" element={<div data-testid="login-page">Login Page</div>} />
      </Routes>
    </MemoryRouter>
  );
};

describe('ResetPasswordPage & ResetPasswordForm Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.location.hash = '';
    // Mock replaceState
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
  });

  it('1. extracts token from hash, immediately scrubs address bar, and renders new password inputs', () => {
    renderResetPasswordPage(`#token=${VALID_43_CHAR_TOKEN}`);

    // Verify history.replaceState was called immediately upon mount to scrub the token
    expect(window.history.replaceState).toHaveBeenCalledWith(
      null,
      '',
      window.location.pathname
    );

    expect(
      screen.getByRole('heading', { name: /set a new password/i })
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/^new password/i, { selector: 'input' })
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/^confirm new password/i, { selector: 'input' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /set new password/i })).toBeInTheDocument();
  });

  it('2. displays invalid link error card if token is missing or malformed', () => {
    // Malformed token (<43 chars)
    renderResetPasswordPage('#token=short-invalid-token');

    expect(
      screen.getByRole('heading', { name: /invalid reset link/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/password reset link is invalid or malformed/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /request new reset link/i })
    ).toBeInTheDocument();
  });

  it('3. validates password length and password match before submission', async () => {
    const resetSpy = vi.spyOn(authApi, 'resetPassword');
    renderResetPasswordPage(`#token=${VALID_43_CHAR_TOKEN}`);

    // Short password
    fireEvent.change(screen.getByLabelText(/^new password/i, { selector: 'input' }), {
      target: { value: 'short' },
    });
    fireEvent.change(
      screen.getByLabelText(/^confirm new password/i, { selector: 'input' }),
      {
        target: { value: 'short' },
      }
    );

    fireEvent.click(screen.getByRole('button', { name: /set new password/i }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/at least 10 characters long/i);
    expect(resetSpy).not.toHaveBeenCalled();

    // Mismatched confirmation
    fireEvent.change(screen.getByLabelText(/^new password/i, { selector: 'input' }), {
      target: { value: 'BrandNewPassword123!' },
    });
    fireEvent.change(
      screen.getByLabelText(/^confirm new password/i, { selector: 'input' }),
      {
        target: { value: 'MismatchedPassword123!' },
      }
    );

    fireEvent.click(screen.getByRole('button', { name: /set new password/i }));
    expect(await screen.findByText(/passwords do not match/i)).toBeInTheDocument();
    expect(resetSpy).not.toHaveBeenCalled();
  });

  it('4. submits exact { token, password }, clears token from state, and shows completion screen', async () => {
    const resetSpy = vi.spyOn(authApi, 'resetPassword').mockResolvedValueOnce({
      message: 'Password reset successful',
    });

    renderResetPasswordPage(`#token=${VALID_43_CHAR_TOKEN}`);

    fireEvent.change(screen.getByLabelText(/^new password/i, { selector: 'input' }), {
      target: { value: 'BrandNewPassword123!' },
    });
    fireEvent.change(
      screen.getByLabelText(/^confirm new password/i, { selector: 'input' }),
      {
        target: { value: 'BrandNewPassword123!' },
      }
    );

    fireEvent.click(screen.getByRole('button', { name: /set new password/i }));

    await waitFor(() => {
      expect(resetSpy).toHaveBeenCalledWith({
        token: VALID_43_CHAR_TOKEN,
        password: 'BrandNewPassword123!',
      });
      expect(
        screen.getByRole('heading', { name: /password reset complete/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /sign in with new password/i }));
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
  });

  it('5. handles 400 INVALID_RESET_TOKEN error gracefully', async () => {
    vi.spyOn(authApi, 'resetPassword').mockRejectedValueOnce(
      new ApiError('Invalid or expired reset token.', {
        status: 400,
        code: 'INVALID_RESET_TOKEN',
      })
    );

    renderResetPasswordPage(`#token=${VALID_43_CHAR_TOKEN}`);

    fireEvent.change(screen.getByLabelText(/^new password/i, { selector: 'input' }), {
      target: { value: 'BrandNewPassword123!' },
    });
    fireEvent.change(
      screen.getByLabelText(/^confirm new password/i, { selector: 'input' }),
      {
        target: { value: 'BrandNewPassword123!' },
      }
    );

    fireEvent.click(screen.getByRole('button', { name: /set new password/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/reset link has expired or has already been used/i);
  });
});
