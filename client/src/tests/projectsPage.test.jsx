import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProjectsPage from '../features/projects/pages/ProjectsPage.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { projectApi } from '../features/projects/api/projectApi.js';

describe('ProjectsPage & Project Listing Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mockProjects = [
    {
      id: 'proj-1',
      name: 'Mobile App',
      key: 'MA',
      description: 'iOS and Android client',
      status: 'ACTIVE',
      membersCount: 3,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'proj-2',
      name: 'Cloud Infrastructure',
      key: 'INFRA',
      description: 'Kubernetes cluster migration',
      status: 'COMPLETED',
      membersCount: 5,
      createdAt: '2026-02-01T00:00:00.000Z',
    },
    {
      id: 'proj-3',
      name: 'Legacy API',
      key: 'LEG',
      description: 'Deprecated v1 microservice',
      status: 'ARCHIVED',
      membersCount: 1,
      createdAt: '2025-05-01T00:00:00.000Z',
    },
  ];

  it('1. renders project list with keys, titles, and status badges', async () => {
    vi.spyOn(projectApi, 'getProjects').mockResolvedValueOnce({
      projects: mockProjects,
      pagination: { total: 3 },
    });

    render(
      <MemoryRouter>
        <WorkspaceContext.Provider
          value={{
            activeWorkspace: { id: 'ws-1', name: 'Acme Corp' },
            activeWorkspaceId: 'ws-1',
            currentUserRole: 'OWNER',
          }}
        >
          <ProjectsPage />
        </WorkspaceContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Mobile App')).toBeInTheDocument();
    expect(screen.getByText('MA')).toBeInTheDocument();
    expect(screen.getByText('Cloud Infrastructure')).toBeInTheDocument();
    expect(screen.getByText('INFRA')).toBeInTheDocument();
    expect(screen.getByText('Legacy API')).toBeInTheDocument();
    expect(screen.getByText('LEG')).toBeInTheDocument();
  });

  it('2. enables New Project button for OWNER and opens CreateProjectDialog', async () => {
    vi.spyOn(projectApi, 'getProjects').mockResolvedValueOnce({
      projects: mockProjects,
      pagination: { total: 3 },
    });

    render(
      <MemoryRouter>
        <WorkspaceContext.Provider
          value={{
            activeWorkspace: { id: 'ws-1', name: 'Acme Corp' },
            activeWorkspaceId: 'ws-1',
            currentUserRole: 'OWNER',
          }}
        >
          <ProjectsPage />
        </WorkspaceContext.Provider>
      </MemoryRouter>
    );

    const newBtn = await screen.findByRole('button', { name: /new project/i });
    expect(newBtn).not.toBeDisabled();

    fireEvent.click(newBtn);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Create New Project')).toBeInTheDocument();
  });

  it('3. disables New Project button for workspace VIEWER', async () => {
    vi.spyOn(projectApi, 'getProjects').mockResolvedValueOnce({
      projects: mockProjects,
      pagination: { total: 3 },
    });

    render(
      <MemoryRouter>
        <WorkspaceContext.Provider
          value={{
            activeWorkspace: { id: 'ws-1', name: 'Acme Corp' },
            activeWorkspaceId: 'ws-1',
            currentUserRole: 'VIEWER',
          }}
        >
          <ProjectsPage />
        </WorkspaceContext.Provider>
      </MemoryRouter>
    );

    const newBtn = await screen.findByRole('button', { name: /new project/i });
    expect(newBtn).toBeDisabled();
  });

  it('4. creates project with automatic key suggestion and validation', async () => {
    vi.spyOn(projectApi, 'getProjects').mockResolvedValue({
      projects: [],
      pagination: { total: 0 },
    });
    const createSpy = vi.spyOn(projectApi, 'createProject').mockResolvedValueOnce({
      id: 'proj-new',
      name: 'Frontend Redesign',
      key: 'FR',
      status: 'ACTIVE',
    });

    render(
      <MemoryRouter>
        <WorkspaceContext.Provider
          value={{
            activeWorkspace: { id: 'ws-1', name: 'Acme Corp' },
            activeWorkspaceId: 'ws-1',
            currentUserRole: 'ADMIN',
          }}
        >
          <ProjectsPage />
        </WorkspaceContext.Provider>
      </MemoryRouter>
    );

    const newBtn = await screen.findByRole('button', { name: /new project/i });
    fireEvent.click(newBtn);

    const nameInput = screen.getByLabelText(/project name/i);
    const keyInput = screen.getByLabelText(/project key/i);

    fireEvent.change(nameInput, { target: { value: 'Frontend Redesign' } });
    expect(keyInput.value).toBe('FR');

    const submitBtn = screen.getByRole('button', { name: /^create project$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith('ws-1', {
        name: 'Frontend Redesign',
        key: 'FR',
        description: undefined,
      });
    });
  });

  it('5. filters projects by status tab', async () => {
    const getProjectsSpy = vi
      .spyOn(projectApi, 'getProjects')
      .mockResolvedValueOnce({
        projects: mockProjects,
        pagination: { total: 3 },
      })
      .mockResolvedValueOnce({
        projects: [mockProjects[0]],
        pagination: { total: 1 },
      });

    render(
      <MemoryRouter>
        <WorkspaceContext.Provider
          value={{
            activeWorkspace: { id: 'ws-1', name: 'Acme Corp' },
            activeWorkspaceId: 'ws-1',
            currentUserRole: 'MEMBER',
          }}
        >
          <ProjectsPage />
        </WorkspaceContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Mobile App')).toBeInTheDocument();

    const activeTab = screen.getByRole('tab', { name: 'Active' });
    fireEvent.click(activeTab);

    await waitFor(() => {
      expect(getProjectsSpy).toHaveBeenCalledWith(
        'ws-1',
        expect.objectContaining({ status: 'ACTIVE' }),
        expect.anything()
      );
    });
  });

  it('6. client search filters visible projects by name or key', async () => {
    vi.spyOn(projectApi, 'getProjects').mockResolvedValueOnce({
      projects: mockProjects,
      pagination: { total: 3 },
    });

    render(
      <MemoryRouter>
        <WorkspaceContext.Provider
          value={{
            activeWorkspace: { id: 'ws-1', name: 'Acme Corp' },
            activeWorkspaceId: 'ws-1',
            currentUserRole: 'MEMBER',
          }}
        >
          <ProjectsPage />
        </WorkspaceContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Mobile App')).toBeInTheDocument();
    expect(screen.getByText('Cloud Infrastructure')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/search by name or key/i);
    fireEvent.change(searchInput, { target: { value: 'INFRA' } });

    expect(screen.queryByText('Mobile App')).not.toBeInTheDocument();
    expect(screen.getByText('Cloud Infrastructure')).toBeInTheDocument();
  });
});
