import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ForgotPasswordPage from '../features/auth/pages/ForgotPasswordPage.jsx';
import { authApi } from '../features/auth/api/authApi.js';
import { ApiError } from '../lib/api/apiError.js';

const renderForgotPasswordPage = () => {
  return render(
    <MemoryRouter
      initialEntries={['/forgot-password']}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/login" element={<div data-testid="login-page">Login Page</div>} />
      </Routes>
    </MemoryRouter>
  );
};

describe('ForgotPasswordPage & ForgotPasswordForm Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. renders email field, instructions, and back to login link', () => {
    renderForgotPasswordPage();

    expect(
      screen.getByRole('heading', { name: /reset your password/i })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/account email/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /send reset link/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to sign in/i })).toHaveAttribute(
      'href',
      '/login'
    );
  });

  it('2. validates email format before dispatching API call', async () => {
    const forgotSpy = vi.spyOn(authApi, 'forgotPassword');
    renderForgotPasswordPage();

    fireEvent.change(screen.getByLabelText(/account email/i), {
      target: { value: 'not-an-email' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));

    expect(
      await screen.findByText(/please provide a valid email address/i)
    ).toBeInTheDocument();
    expect(forgotSpy).not.toHaveBeenCalled();
  });

  it('3. displays generic anti-enumeration confirmation message on success', async () => {
    const forgotSpy = vi.spyOn(authApi, 'forgotPassword').mockResolvedValueOnce({
      message:
        'If that email address is in our system, we have sent a password reset link.',
    });

    renderForgotPasswordPage();

    fireEvent.change(screen.getByLabelText(/account email/i), {
      target: { value: 'candidate@company.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));

    await waitFor(() => {
      expect(forgotSpy).toHaveBeenCalledWith({ email: 'candidate@company.com' });
      expect(
        screen.getByRole('heading', { name: /instructions dispatched/i })
      ).toBeInTheDocument();
      expect(screen.getByText(/if an eligible account exists for/i)).toBeInTheDocument();
    });

    // Check link back to login
    expect(screen.getByRole('link', { name: /return to sign in/i })).toHaveAttribute(
      'href',
      '/login'
    );
  });

  it('4. displays rate limit error alert when threshold is exceeded', async () => {
    vi.spyOn(authApi, 'forgotPassword').mockRejectedValueOnce(
      new ApiError('Too many password reset requests.', {
        status: 429,
        code: 'RATE_LIMIT_EXCEEDED',
      })
    );

    renderForgotPasswordPage();

    fireEvent.change(screen.getByLabelText(/account email/i), {
      target: { value: 'candidate@company.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/too many password reset requests/i);
  });
});
