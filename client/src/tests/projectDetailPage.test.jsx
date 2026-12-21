import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ProjectDetailPage from '../features/projects/pages/ProjectDetailPage.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { AuthContext } from '../app/providers/AuthProvider.jsx';
import { projectApi } from '../features/projects/api/projectApi.js';
import { taskApi } from '../features/tasks/api/taskApi.js';
import { ApiError } from '../lib/api/apiError.js';

describe('ProjectDetailPage: Overview, Tabs, Metadata & Status Lifecycle', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mockProject = {
    id: 'proj-123',
    name: 'Apollo Platform',
    key: 'APL',
    description: 'Next-generation cloud control plane',
    status: 'ACTIVE',
    createdAt: '2026-01-15T10:00:00.000Z',
    updatedAt: '2026-01-20T12:00:00.000Z',
  };

  const mockMembers = [
    {
      userId: 'user-1',
      role: 'LEAD',
      user: { id: 'user-1', displayName: 'Alice Leader', email: 'alice@acme.com' },
    },
    {
      userId: 'user-2',
      role: 'CONTRIBUTOR',
      user: { id: 'user-2', displayName: 'Bob Developer', email: 'bob@acme.com' },
    },
  ];

  it('1. renders project details, key badge, name, status, and overview tab', async () => {
    vi.spyOn(projectApi, 'getProject').mockResolvedValueOnce(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValueOnce({
      members: mockMembers,
    });

    render(
      <MemoryRouter initialEntries={['/projects/proj-123']}>
        <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
          <WorkspaceContext.Provider
            value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
          >
            <Routes>
              <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
            </Routes>
          </WorkspaceContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Apollo Platform' })
    ).toBeInTheDocument();
    expect(screen.getAllByText('APL').length).toBeGreaterThan(0);
    expect(screen.getByText('Alice Leader')).toBeInTheDocument();
    expect(
      screen.getAllByText('Next-generation cloud control plane').length
    ).toBeGreaterThan(0);
  });

  it('2. renders 404 Not Found anti-enumeration message when project does not exist', async () => {
    vi.spyOn(projectApi, 'getProject').mockRejectedValueOnce(
      new ApiError('Project not found', { status: 404 })
    );
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValueOnce({
      members: [],
    });

    render(
      <MemoryRouter initialEntries={['/projects/proj-999']}>
        <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
          <WorkspaceContext.Provider
            value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'MEMBER' }}
          >
            <Routes>
              <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
            </Routes>
          </WorkspaceContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Project Not Found')).toBeInTheDocument();
    expect(
      screen.getByText(/the requested project does not exist in this workspace/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /back to projects/i })).toBeInTheDocument();
  });

  it('3. Tasks tab offers task creation for an empty project', async () => {
    vi.spyOn(projectApi, 'getProject').mockResolvedValueOnce(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValueOnce({
      members: mockMembers,
    });

    vi.spyOn(taskApi, 'listTasks').mockResolvedValueOnce({
      tasks: [],
      pagination: { total: 0, page: 1, limit: 50, totalPages: 0 },
    });

    render(
      <MemoryRouter initialEntries={['/projects/proj-123']}>
        <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
          <WorkspaceContext.Provider
            value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
          >
            <Routes>
              <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
            </Routes>
          </WorkspaceContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    await screen.findByRole('heading', { level: 1, name: 'Apollo Platform' });

    const tasksTab = screen.getByRole('tab', { name: /tasks/i });
    fireEvent.click(tasksTab);

    expect(await screen.findByText('No tasks in this project')).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: /new task|create first task/i }).length
    ).toBeGreaterThan(0);
  });

  it('searches across project pages and keeps the search when switching views', async () => {
    vi.spyOn(projectApi, 'getProject').mockResolvedValue(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValue({ members: mockMembers });
    const list = vi
      .spyOn(taskApi, 'listTasks')
      .mockImplementation(async (_, __, query) => {
        const last = query.page === 2 || query.search === 'Backlog';
        const total = query.search ? 1 : 101;
        return {
          tasks: [
            {
              id: last ? 'task-101' : 'task-1',
              key: last ? 'APL-101' : 'APL-1',
              title: last ? 'Backlog review' : 'Draft scope',
              priority: 'HIGH',
              status: 'TODO',
            },
          ],
          pagination: {
            page: query.page,
            limit: 100,
            total,
            totalPages: Math.ceil(total / 100),
          },
        };
      });

    render(
      <MemoryRouter initialEntries={['/projects/proj-123?tab=TASKS']}>
        <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
          <WorkspaceContext.Provider
            value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
          >
            <Routes>
              <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
            </Routes>
          </WorkspaceContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Draft scope')).toBeInTheDocument();
    const next = screen.getByRole('button', { name: 'Next' });
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(next);
    expect(await screen.findByText('Backlog review')).toBeInTheDocument();
    expect(next).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Filter by priority'), {
      target: { value: 'HIGH' },
    });
    expect(await screen.findByText('Draft scope')).toBeInTheDocument();
    const input = screen.getByRole('searchbox', { name: 'Search project tasks' });
    fireEvent.change(input, { target: { value: 'Back' } });
    fireEvent.change(input, { target: { value: '  Backlog ' } });
    expect(await screen.findByText('Backlog review')).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith(
      'ws-1',
      'proj-123',
      expect.objectContaining({ page: 1, search: 'Backlog', priority: 'HIGH' }),
      expect.anything()
    );
    expect(
      screen.queryByRole('navigation', { name: 'Task pages' })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle('List Table View'));
    expect(screen.getByRole('row', { name: /Backlog review/ })).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '' } });
    expect(await screen.findByText('Draft scope')).toBeInTheDocument();
    expect(list.mock.calls.map(([, , q]) => [q.page, q.search])).toEqual([
      [1, undefined],
      [2, undefined],
      [1, undefined],
      [1, 'Backlog'],
      [1, undefined],
    ]);
  });

  it('4. opens EditProjectDialog and submits updated metadata', async () => {
    vi.spyOn(projectApi, 'getProject').mockResolvedValue(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValue({
      members: mockMembers,
    });
    const updateSpy = vi.spyOn(projectApi, 'updateProject').mockResolvedValueOnce({
      ...mockProject,
      name: 'Apollo v2',
      description: 'Updated scope',
    });

    render(
      <MemoryRouter initialEntries={['/projects/proj-123']}>
        <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
          <WorkspaceContext.Provider
            value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
          >
            <Routes>
              <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
            </Routes>
          </WorkspaceContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    await screen.findByRole('heading', { level: 1, name: 'Apollo Platform' });

    const editBtn = screen.getByRole('button', { name: /edit details/i });
    fireEvent.click(editBtn);

    expect(screen.getByText('Edit Project Details')).toBeInTheDocument();

    const nameInput = screen.getByLabelText(/project name/i);
    fireEvent.change(nameInput, { target: { value: 'Apollo v2' } });

    const saveBtn = screen.getByRole('button', { name: /save changes/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('ws-1', 'proj-123', {
        name: 'Apollo v2',
        description: 'Next-generation cloud control plane',
      });
    });
  });

  it('5. opens ProjectStatusDialog and updates lifecycle state', async () => {
    vi.spyOn(projectApi, 'getProject').mockResolvedValue(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValue({
      members: mockMembers,
    });
    const statusSpy = vi.spyOn(projectApi, 'updateProjectStatus').mockResolvedValueOnce({
      ...mockProject,
      status: 'COMPLETED',
    });

    render(
      <MemoryRouter initialEntries={['/projects/proj-123']}>
        <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
          <WorkspaceContext.Provider
            value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
          >
            <Routes>
              <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
            </Routes>
          </WorkspaceContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    await screen.findByRole('heading', { level: 1, name: 'Apollo Platform' });

    const statusBtn = screen.getByRole('button', { name: /change status/i });
    fireEvent.click(statusBtn);

    expect(screen.getByText('Change Project Status')).toBeInTheDocument();

    const completedRadio = screen.getByLabelText(/COMPLETED/i);
    fireEvent.click(completedRadio);

    const submitBtn = screen.getByRole('button', { name: /update status/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith('ws-1', 'proj-123', 'COMPLETED');
    });
  });
});
