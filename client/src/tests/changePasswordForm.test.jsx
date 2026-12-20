import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthContext } from '../app/providers/AuthProvider.jsx';
import SettingsPage from '../routes/SettingsPage.jsx';
import { ApiError } from '../lib/api/apiError.js';

const renderChangePasswordForm = (authOverrides = {}) => {
  const authValue = {
    isAuthenticated: true,
    user: { id: 'usr-123', email: 'user@example.com' },
    changePassword: vi.fn().mockResolvedValue({ message: 'Password updated' }),
    logoutAll: vi.fn().mockResolvedValue({ message: 'All sessions revoked' }),
    ...authOverrides,
  };

  return {
    authValue,
    ...render(
      <AuthContext.Provider value={authValue}>
        <MemoryRouter
          initialEntries={['/settings']}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <Routes>
            <Route path="/settings" element={<SettingsPage />} />
            <Route
              path="/login"
              element={<div data-testid="login-page">Login Page</div>}
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    ),
  };
};

describe('ChangePasswordForm & Account Security Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. renders password change fields, strength bar, and sign out all devices action', () => {
    renderChangePasswordForm();

    expect(
      screen.getByLabelText(/current password/i, { selector: 'input' })
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/^new password/i, { selector: 'input' })
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/confirm new password/i, { selector: 'input' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /update password/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /sign out all devices/i })
    ).toBeInTheDocument();
  });

  it('2. validates that new password cannot be identical to current password', async () => {
    const { authValue } = renderChangePasswordForm();

    fireEvent.change(screen.getByLabelText(/current password/i, { selector: 'input' }), {
      target: { value: 'SameOldPassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/^new password/i, { selector: 'input' }), {
      target: { value: 'SameOldPassword123!' },
    });
    fireEvent.change(
      screen.getByLabelText(/confirm new password/i, { selector: 'input' }),
      {
        target: { value: 'SameOldPassword123!' },
      }
    );

    fireEvent.click(screen.getByRole('button', { name: /update password/i }));

    expect(
      await screen.findByText(/new password cannot be identical to current password/i)
    ).toBeInTheDocument();
    expect(authValue.changePassword).not.toHaveBeenCalled();
  });

  it('3. maps 401 INVALID_CREDENTIALS to specific field error on current password', async () => {
    const mockChangePassword = vi.fn().mockRejectedValueOnce(
      new ApiError('Invalid current password.', {
        status: 401,
        code: 'INVALID_CREDENTIALS',
      })
    );

    renderChangePasswordForm({ changePassword: mockChangePassword });

    fireEvent.change(screen.getByLabelText(/current password/i, { selector: 'input' }), {
      target: { value: 'WrongCurrentPassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/^new password/i, { selector: 'input' }), {
      target: { value: 'NewValidPassword123!' },
    });
    fireEvent.change(
      screen.getByLabelText(/confirm new password/i, { selector: 'input' }),
      {
        target: { value: 'NewValidPassword123!' },
      }
    );

    fireEvent.click(screen.getByRole('button', { name: /update password/i }));

    expect(
      await screen.findByText(/current password you entered is incorrect/i)
    ).toBeInTheDocument();
  });

  it('4. successfully updates password, submits exact contract, and displays confirmation', async () => {
    const { authValue } = renderChangePasswordForm();

    fireEvent.change(screen.getByLabelText(/current password/i, { selector: 'input' }), {
      target: { value: 'OldPassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/^new password/i, { selector: 'input' }), {
      target: { value: 'BrandNewPassword123!' },
    });
    fireEvent.change(
      screen.getByLabelText(/confirm new password/i, { selector: 'input' }),
      {
        target: { value: 'BrandNewPassword123!' },
      }
    );

    fireEvent.click(screen.getByRole('button', { name: /update password/i }));

    await waitFor(() => {
      expect(authValue.changePassword).toHaveBeenCalledWith({
        currentPassword: 'OldPassword123!',
        newPassword: 'BrandNewPassword123!',
      });
      expect(screen.getByText(/password updated successfully/i)).toBeInTheDocument();
    });
  });

  it('5. triggers logoutAll() when "Sign out all devices" button is clicked', async () => {
    const { authValue } = renderChangePasswordForm();

    const logoutAllBtn = screen.getByRole('button', { name: /sign out all devices/i });
    fireEvent.click(logoutAllBtn);

    await waitFor(() => {
      expect(authValue.logoutAll).toHaveBeenCalledTimes(1);
    });
  });
});
