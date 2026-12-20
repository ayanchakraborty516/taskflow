import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { AuthContext } from '../app/providers/AuthProvider.jsx';
import { ProtectedRoute } from '../routes/guards/ProtectedRoute.jsx';
import { GuestRoute } from '../routes/guards/GuestRoute.jsx';

// Helper component to inspect location state in redirected routes
const LocationConsumer = () => {
  const location = useLocation();
  return (
    <div>
      <div data-testid="current-pathname">{location.pathname}</div>
      <div data-testid="from-pathname">{location.state?.from?.pathname || 'none'}</div>
    </div>
  );
};

// Helper to render routes wrapped in a mock AuthContext
const renderWithAuth = (authValue, initialEntries = ['/'], routes = null) => {
  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter
        initialEntries={initialEntries}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        {routes}
      </MemoryRouter>
    </AuthContext.Provider>
  );
};

describe('Route Guards: ProtectedRoute & GuestRoute', () => {
  describe('ProtectedRoute', () => {
    it('1. displays loading screen during session initialization', () => {
      renderWithAuth(
        {
          isAuthenticated: false,
          isInitializing: true,
          isRecoverableError: false,
          restoreSession: vi.fn(),
        },
        ['/protected'],
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/protected" element={<div>Protected Secret</div>} />
          </Route>
        </Routes>
      );

      expect(screen.getByRole('status')).toBeInTheDocument();
      expect(screen.getByText(/Restoring your session/i)).toBeInTheDocument();
      expect(screen.queryByText('Protected Secret')).not.toBeInTheDocument();
    });

    it('2. displays recoverable connection error card and handles retry', () => {
      const mockRestoreSession = vi.fn();
      renderWithAuth(
        {
          isAuthenticated: false,
          isInitializing: false,
          isRecoverableError: true,
          restoreSession: mockRestoreSession,
        },
        ['/protected'],
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/protected" element={<div>Protected Secret</div>} />
          </Route>
        </Routes>
      );

      expect(screen.getByText(/Connection Issue/i)).toBeInTheDocument();
      expect(
        screen.getByText(
          /Unable to communicate with the TaskFlow authentication service/i
        )
      ).toBeInTheDocument();

      const retryBtn = screen.getByRole('button', { name: /Retry Connection/i });
      fireEvent.click(retryBtn);
      expect(mockRestoreSession).toHaveBeenCalledTimes(1);
    });

    it('3. securely redirects unauthenticated user to /login and preserves destination in location state', () => {
      renderWithAuth(
        {
          isAuthenticated: false,
          isInitializing: false,
          isRecoverableError: false,
          restoreSession: vi.fn(),
        },
        ['/my-tasks'],
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/my-tasks" element={<div>Tasks Content</div>} />
          </Route>
          <Route path="/login" element={<LocationConsumer />} />
        </Routes>
      );

      expect(screen.queryByText('Tasks Content')).not.toBeInTheDocument();
      expect(screen.getByTestId('current-pathname').textContent).toBe('/login');
      expect(screen.getByTestId('from-pathname').textContent).toBe('/my-tasks');
    });

    it('4. renders protected content when user is authenticated', () => {
      renderWithAuth(
        {
          isAuthenticated: true,
          isInitializing: false,
          isRecoverableError: false,
          restoreSession: vi.fn(),
        },
        ['/settings'],
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/settings" element={<div>Settings Page Content</div>} />
          </Route>
        </Routes>
      );

      expect(screen.getByText('Settings Page Content')).toBeInTheDocument();
    });
  });

  describe('GuestRoute', () => {
    it('1. displays loading screen during initialization', () => {
      renderWithAuth(
        {
          isAuthenticated: false,
          isInitializing: true,
        },
        ['/login'],
        <Routes>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<div>Login Form</div>} />
          </Route>
        </Routes>
      );

      expect(screen.getByRole('status')).toBeInTheDocument();
      expect(screen.getByText(/Checking authentication/i)).toBeInTheDocument();
      expect(screen.queryByText('Login Form')).not.toBeInTheDocument();
    });

    it('2. renders guest content when user is unauthenticated', () => {
      renderWithAuth(
        {
          isAuthenticated: false,
          isInitializing: false,
        },
        ['/login'],
        <Routes>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<div>Login Form</div>} />
          </Route>
        </Routes>
      );

      expect(screen.getByText('Login Form')).toBeInTheDocument();
    });

    it('3. redirects authenticated user to / by default', () => {
      renderWithAuth(
        {
          isAuthenticated: true,
          isInitializing: false,
        },
        ['/login'],
        <Routes>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<div>Login Form</div>} />
          </Route>
          <Route path="/" element={<LocationConsumer />} />
        </Routes>
      );

      expect(screen.queryByText('Login Form')).not.toBeInTheDocument();
      expect(screen.getByTestId('current-pathname').textContent).toBe('/');
    });

    it('4. redirects authenticated user to safe location.state.from path', () => {
      const initialEntry = {
        pathname: '/login',
        state: { from: { pathname: '/projects' } },
      };

      renderWithAuth(
        {
          isAuthenticated: true,
          isInitializing: false,
        },
        [initialEntry],
        <Routes>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<div>Login Form</div>} />
          </Route>
          <Route path="/projects" element={<LocationConsumer />} />
          <Route path="/" element={<div>Default Home</div>} />
        </Routes>
      );

      expect(screen.queryByText('Login Form')).not.toBeInTheDocument();
      expect(screen.getByTestId('current-pathname').textContent).toBe('/projects');
    });

    it('5. prevents open redirect attacks by sanitizing unsafe from paths', () => {
      const unsafeEntries = [
        { pathname: '/login', state: { from: { pathname: '//malicious.com' } } },
        { pathname: '/login', state: { from: { pathname: '/\\malicious.com' } } },
        { pathname: '/login', state: { from: { pathname: 'https://malicious.com' } } },
        { pathname: '/login', state: { from: { pathname: 12345 } } },
      ];

      for (const entry of unsafeEntries) {
        const { unmount } = renderWithAuth(
          {
            isAuthenticated: true,
            isInitializing: false,
          },
          [entry],
          <Routes>
            <Route element={<GuestRoute />}>
              <Route path="/login" element={<div>Login Form</div>} />
            </Route>
            <Route path="/" element={<LocationConsumer />} />
          </Routes>
        );

        expect(screen.getByTestId('current-pathname').textContent).toBe('/');
        unmount();
      }
    });

    it('6. allows authenticated user through when allowAuthenticated is true (e.g. /reset-password)', () => {
      renderWithAuth(
        {
          isAuthenticated: true,
          isInitializing: false,
        },
        ['/reset-password'],
        <Routes>
          <Route element={<GuestRoute allowAuthenticated={true} />}>
            <Route path="/reset-password" element={<div>Password Reset Form</div>} />
          </Route>
          <Route path="/" element={<div>Dashboard</div>} />
        </Routes>
      );

      expect(screen.getByText('Password Reset Form')).toBeInTheDocument();
      expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
    });
  });
});
