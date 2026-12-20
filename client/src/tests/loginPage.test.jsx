import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthContext } from '../app/providers/AuthProvider.jsx';
import LoginPage from '../features/auth/pages/LoginPage.jsx';
import { ApiError } from '../lib/api/apiError.js';

const renderLoginPage = (authOverrides = {}, initialRoute = '/login') => {
  const authValue = {
    isAuthenticated: false,
    isInitializing: false,
    user: null,
    login: vi.fn().mockResolvedValue({ success: true }),
    ...authOverrides,
  };

  return {
    authValue,
    ...render(
      <AuthContext.Provider value={authValue}>
        <MemoryRouter
          initialEntries={[initialRoute]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<div data-testid="dashboard">Dashboard</div>} />
            <Route
              path="/projects"
              element={<div data-testid="projects">Projects</div>}
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    ),
  };
};

describe('LoginPage & LoginForm Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. renders all login inputs, accessibility attributes, and navigation links', () => {
    renderLoginPage();

    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password/i)).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /sign in/i });
    expect(submitBtn).toBeInTheDocument();
    expect(submitBtn).toHaveAttribute('type', 'submit');

    expect(screen.getByRole('link', { name: /forgot password/i })).toHaveAttribute(
      'href',
      '/forgot-password'
    );
    expect(screen.getByRole('link', { name: /create account/i })).toHaveAttribute(
      'href',
      '/register'
    );
  });

  it('2. toggles password visibility and updates accessible label', () => {
    renderLoginPage();

    const passwordInput = screen.getByLabelText(/^password/i);
    expect(passwordInput).toHaveAttribute('type', 'password');

    const toggleBtn = screen.getByRole('button', { name: /show password/i });
    fireEvent.click(toggleBtn);

    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: /hide password/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /hide password/i }));
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  it('3. validates required fields on submission without triggering login', async () => {
    const { authValue } = renderLoginPage();

    const submitBtn = screen.getByRole('button', { name: /sign in/i });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/email address is required/i)).toBeInTheDocument();
    expect(authValue.login).not.toHaveBeenCalled();
  });

  it('4. submits credentials, calls login(), and navigates to default destination', async () => {
    const { authValue } = renderLoginPage();

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'user@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'Password123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(authValue.login).toHaveBeenCalledWith({
        email: 'user@example.com',
        password: 'Password123!',
      });
      expect(screen.getByTestId('dashboard')).toBeInTheDocument();
    });
  });

  it('5. handles 401 INVALID_CREDENTIALS with sanitized user error alert', async () => {
    const mockLogin = vi.fn().mockRejectedValue(
      new ApiError('Invalid credentials.', {
        status: 401,
        code: 'INVALID_CREDENTIALS',
      })
    );

    renderLoginPage({ login: mockLogin });

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'user@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'WrongPassword' },
    });

    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/invalid email or password/i);
    expect(screen.queryByTestId('dashboard')).not.toBeInTheDocument();
  });

  it('6. handles 429 RATE_LIMIT_EXCEEDED with informative wait notice', async () => {
    const mockLogin = vi.fn().mockRejectedValue(
      new ApiError('Too many requests.', {
        status: 429,
        code: 'RATE_LIMIT_EXCEEDED',
      })
    );

    renderLoginPage({ login: mockLogin });

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'user@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'Password123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/too many login attempts/i);
  });
});
