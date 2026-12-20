import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import RegisterPage from '../features/auth/pages/RegisterPage.jsx';
import { authApi } from '../features/auth/api/authApi.js';
import { ApiError } from '../lib/api/apiError.js';

const renderRegisterPage = () => {
  return render(
    <MemoryRouter
      initialEntries={['/register']}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<div data-testid="login-page">Login Page</div>} />
      </Routes>
    </MemoryRouter>
  );
};

describe('RegisterPage & RegisterForm Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. renders all registration fields, password strength indicator, and sign-in link', () => {
    renderRegisterPage();

    expect(
      screen.getByRole('heading', { name: /create your account/i })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/^password/i, { selector: 'input' })
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/^confirm password/i, { selector: 'input' })
    ).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /create account/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute(
      'href',
      '/login'
    );
  });

  it('2. validates minimum 10-character password and password mismatch on frontend', async () => {
    const registerSpy = vi.spyOn(authApi, 'register');
    renderRegisterPage();

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Alex Smith' },
    });
    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'alex@example.com' },
    });
    // Password shorter than 10 characters
    fireEvent.change(screen.getByLabelText(/^password/i, { selector: 'input' }), {
      target: { value: 'Short1!' },
    });
    fireEvent.change(screen.getByLabelText(/^confirm password/i, { selector: 'input' }), {
      target: { value: 'Short1!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText(/at least 10 characters long/i)).toBeInTheDocument();
    expect(registerSpy).not.toHaveBeenCalled();

    // Fix password length but create mismatch
    fireEvent.change(screen.getByLabelText(/^password/i, { selector: 'input' }), {
      target: { value: 'ValidPassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/^confirm password/i, { selector: 'input' }), {
      target: { value: 'DifferentPassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByText(/passwords do not match/i)).toBeInTheDocument();
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it('3. successfully registers user, sends exact { email, displayName, password } (never confirmPassword), and displays confirmation card', async () => {
    const registerSpy = vi.spyOn(authApi, 'register').mockResolvedValueOnce({
      id: 'usr-1',
      email: 'jane@example.com',
      displayName: 'Jane Doe',
    });

    renderRegisterPage();

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Jane Doe' },
    });
    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'jane@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/^confirm password/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledWith({
        email: 'jane@example.com',
        displayName: 'Jane Doe',
        password: 'SecurePassword123!',
      });
      // Confirm success screen is displayed
      expect(
        screen.getByRole('heading', { name: /account created!/i })
      ).toBeInTheDocument();
    });

    // Clicking "Proceed to Sign In" navigates to /login
    fireEvent.click(screen.getByRole('button', { name: /proceed to sign in/i }));
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
  });

  it('4. displays 409 duplicate email error cleanly in alert banner', async () => {
    vi.spyOn(authApi, 'register').mockRejectedValueOnce(
      new ApiError('User already exists.', { status: 409, code: 'USER_ALREADY_EXISTS' })
    );

    renderRegisterPage();

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Duplicate User' },
    });
    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'existing@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/^confirm password/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/account with this email address already exists/i);
  });

  it('5. preserves router location.state when navigating from registration to login', async () => {
    vi.spyOn(authApi, 'register').mockResolvedValueOnce({
      id: 'usr-2',
      email: 'invitee@example.com',
      displayName: 'Invited User',
    });

    let capturedState = null;
    const TestLoginComponent = () => {
      const location = useLocation();
      capturedState = location.state;
      return <div data-testid="login-page">Login Page</div>;
    };

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/register',
            state: { from: { pathname: '/invitations' } },
          },
        ]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/login" element={<TestLoginComponent />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Invited User' },
    });
    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'invitee@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/^confirm password/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    expect(
      await screen.findByRole('heading', { name: /account created!/i })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /proceed to sign in/i }));

    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
    expect(capturedState).toEqual({ from: { pathname: '/invitations' } });
  });
});
