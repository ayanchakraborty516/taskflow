import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthContext } from '../app/providers/AuthProvider.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import AppShell from '../components/layout/AppShell';
import DashboardPage from '../routes/DashboardPage';
import ProjectsPage from '../features/projects/pages/ProjectsPage.jsx';
import MyTasksPage from '../routes/MyTasksPage';
import SettingsPage from '../routes/SettingsPage';
import NotFoundPage from '../routes/NotFoundPage';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';

const renderWithRouter = (initialRoute = '/') => {
  return render(
    <MemoryRouter
      initialEntries={[initialRoute]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthContext.Provider
        value={{ isAuthenticated: true, user: { id: 'user-1', displayName: 'Alice' } }}
      >
        <WorkspaceContext.Provider value={{ workspaces: [], isEmpty: true }}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route index element={<DashboardPage />} />
              <Route path="projects" element={<ProjectsPage />} />
              <Route path="my-tasks" element={<MyTasksPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </WorkspaceContext.Provider>
      </AuthContext.Provider>
    </MemoryRouter>
  );
};

describe('Frontend Foundation Integration Tests', () => {
  it('1. Application shell renders core layout elements', () => {
    renderWithRouter('/');

    // Check brand presence
    expect(screen.getAllByText('TaskFlow').length).toBeGreaterThan(0);
    // Check main navigation role
    expect(
      screen.getByRole('navigation', { name: /main navigation/i })
    ).toBeInTheDocument();
    // Check main content container
    expect(screen.getByRole('main')).toBeInTheDocument();
    // Check top navigation
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign out/i })).toBeInTheDocument();
    expect(screen.getByText('No Workspaces Found')).toBeInTheDocument();
  });

  it('2. Navigation links point to correct routes', () => {
    renderWithRouter('/');

    const mainNav = screen.getByRole('navigation', { name: /main navigation/i });
    const dashboardLink = mainNav.querySelector('a[href="/"]');
    const projectsLink = mainNav.querySelector('a[href="/projects"]');
    const myTasksLink = mainNav.querySelector('a[href="/my-tasks"]');
    const settingsLink = mainNav.querySelector('a[href="/settings"]');

    expect(dashboardLink).toBeInTheDocument();
    expect(projectsLink).toBeInTheDocument();
    expect(myTasksLink).toBeInTheDocument();
    expect(settingsLink).toBeInTheDocument();
  });

  it('3. Unknown routes render the 404 page', () => {
    renderWithRouter('/non-existent-route-xyz');

    expect(screen.getByText(/404 — Page Not Found/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /return to dashboard/i })
    ).toBeInTheDocument();
  });

  it('4. Mobile navigation drawer is usable and accessible', () => {
    renderWithRouter('/');

    // Locate mobile menu toggle button
    const toggleButton = screen.getByRole('button', {
      name: /toggle navigation menu/i,
    });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');

    // Click to open mobile navigation
    fireEvent.click(toggleButton);

    // Dialog drawer should now be accessible in DOM
    const mobileDialog = screen.getByRole('dialog', {
      name: /mobile navigation menu/i,
    });
    expect(mobileDialog).toBeInTheDocument();
    expect(mobileDialog).toHaveAttribute('aria-modal', 'true');

    // Close button inside drawer
    const closeButton = screen.getByRole('button', {
      name: /close navigation menu/i,
    });
    expect(closeButton).toBeInTheDocument();

    // Click close button
    fireEvent.click(closeButton);
    expect(
      screen.queryByRole('dialog', { name: /mobile navigation menu/i })
    ).not.toBeInTheDocument();
  });

  it('5. Design system basic components render accessibly', () => {
    const { rerender } = render(
      <Button variant="primary" size="md">
        Click Me
      </Button>
    );

    const button = screen.getByRole('button', { name: /click me/i });
    expect(button).toBeInTheDocument();
    expect(button).not.toBeDisabled();

    // Check loading state accessibility
    rerender(
      <Button variant="primary" size="md" isLoading>
        Click Me
      </Button>
    );
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    // Check input accessibility with error association
    render(
      <Input
        label="Project Key"
        name="projectKey"
        error="Key must be alphanumeric"
        hint="Unique 3-4 letter code"
      />
    );

    const input = screen.getByLabelText(/project key/i);
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Key must be alphanumeric');
  });
});
