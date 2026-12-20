import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ProjectDetailPage from '../features/projects/pages/ProjectDetailPage.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { AuthContext } from '../app/providers/AuthProvider.jsx';
import { projectApi } from '../features/projects/api/projectApi.js';
import { taskApi } from '../features/tasks/api/taskApi.js';

describe('ProjectDetailPage: Task Board & Interaction Integration', () => {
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

  const mockTasks = [
    {
      id: 'task-1',
      key: 'APL-1',
      taskNumber: 1,
      title: 'Setup Kubernetes Cluster',
      status: 'TODO',
      priority: 'HIGH',
      dueDate: '2026-12-10T00:00:00.000Z',
      position: 1000,
      subtasks: [],
      assignees: [],
    },
    {
      id: 'task-2',
      key: 'APL-2',
      taskNumber: 2,
      title: 'Implement OAuth Middleware',
      status: 'IN_PROGRESS',
      priority: 'URGENT',
      dueDate: null,
      position: 2000,
      subtasks: [],
      assignees: [],
    },
  ];

  it('1. switches to Tasks tab, renders Kanban board with columns and tasks', async () => {
    vi.spyOn(projectApi, 'getProject').mockResolvedValue(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValue({ members: mockMembers });
    vi.spyOn(taskApi, 'listTasks').mockResolvedValue({
      tasks: mockTasks,
      pagination: { total: 2, page: 1, limit: 50, totalPages: 1 },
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

    // Click Tasks Tab
    const tasksTab = screen.getByRole('tab', { name: /tasks/i });
    fireEvent.click(tasksTab);

    // Verify tasks rendered in board
    expect(await screen.findByText('Setup Kubernetes Cluster')).toBeInTheDocument();
    expect(screen.getByText('Implement OAuth Middleware')).toBeInTheDocument();
    expect(screen.getByTestId('task-column-TODO')).toBeInTheDocument();
    expect(screen.getByTestId('task-column-IN_PROGRESS')).toBeInTheDocument();
  });

  it('2. toggles between Board and List views in Tasks tab', async () => {
    vi.spyOn(projectApi, 'getProject').mockResolvedValue(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValue({ members: mockMembers });
    vi.spyOn(taskApi, 'listTasks').mockResolvedValue({
      tasks: mockTasks,
      pagination: { total: 2, page: 1, limit: 50, totalPages: 1 },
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

    const tasksTab = await screen.findByRole('tab', { name: /tasks/i });
    fireEvent.click(tasksTab);

    await screen.findByText('Setup Kubernetes Cluster');

    // Switch to List view
    const listBtn = screen.getByRole('button', { name: /list/i });
    fireEvent.click(listBtn);

    expect(await screen.findByTestId('task-list-table')).toBeInTheDocument();
  });

  it('3. opens CreateTaskDialog and adds a new task', async () => {
    const newTask = {
      id: 'task-3',
      key: 'APL-3',
      taskNumber: 3,
      title: 'Configure Prometheus Metrics',
      status: 'TODO',
      priority: 'HIGH',
      position: 3000,
      subtasks: [],
      assignees: [],
    };

    vi.spyOn(projectApi, 'getProject').mockResolvedValue(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValue({ members: mockMembers });
    vi.spyOn(taskApi, 'listTasks')
      .mockResolvedValueOnce({
        tasks: mockTasks,
        pagination: { total: 2, page: 1, limit: 50, totalPages: 1 },
      })
      .mockResolvedValue({
        tasks: [...mockTasks, newTask],
        pagination: { total: 3, page: 1, limit: 50, totalPages: 1 },
      });

    const createSpy = vi.spyOn(taskApi, 'createTask').mockResolvedValue(newTask);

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

    const tasksTab = await screen.findByRole('tab', { name: /tasks/i });
    fireEvent.click(tasksTab);

    await screen.findByText('Setup Kubernetes Cluster');

    const newTaskBtn = screen.getByRole('button', { name: /new task/i });
    fireEvent.click(newTaskBtn);

    expect(await screen.findByText('Create New Task')).toBeInTheDocument();

    const titleInput = screen.getByLabelText(/task title/i);
    fireEvent.change(titleInput, { target: { value: 'Configure Prometheus Metrics' } });

    const submitBtn = screen.getByRole('button', { name: /^create task$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        'ws-1',
        'proj-123',
        expect.objectContaining({
          title: 'Configure Prometheus Metrics',
        })
      );
    });

    expect(await screen.findByText('Configure Prometheus Metrics')).toBeInTheDocument();
  });

  it('4. clicking a task opens TaskDetailDrawer', async () => {
    vi.spyOn(projectApi, 'getProject').mockResolvedValue(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValue({ members: mockMembers });
    vi.spyOn(taskApi, 'listTasks').mockResolvedValue({
      tasks: mockTasks,
      pagination: { total: 2, page: 1, limit: 50, totalPages: 1 },
    });

    vi.spyOn(taskApi, 'getTask').mockResolvedValue(mockTasks[0]);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValue([]);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValue([]);
    vi.spyOn(taskApi, 'listComments').mockResolvedValue({ comments: [] });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValue({ activities: [] });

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

    const tasksTab = await screen.findByRole('tab', { name: /tasks/i });
    fireEvent.click(tasksTab);

    const taskCard = await screen.findByText('Setup Kubernetes Cluster');
    fireEvent.click(taskCard);

    expect(
      await screen.findByRole('dialog', { name: /task details/i })
    ).toBeInTheDocument();
  });

  it('5. keeps Kanban board mounted without flashing skeleton during background refresh after task creation', async () => {
    let resolveBackgroundRefresh;
    const backgroundRefreshPromise = new Promise(resolve => {
      resolveBackgroundRefresh = resolve;
    });

    const newTask = {
      id: 'task-3',
      key: 'APL-3',
      taskNumber: 3,
      title: 'Background Reconciled Task',
      status: 'TODO',
      priority: 'LOW',
      position: 3000,
      subtasks: [],
      assignees: [],
    };

    vi.spyOn(projectApi, 'getProject').mockResolvedValue(mockProject);
    vi.spyOn(projectApi, 'getProjectMembers').mockResolvedValue({ members: mockMembers });
    vi.spyOn(taskApi, 'listTasks')
      .mockResolvedValueOnce({
        tasks: mockTasks,
        pagination: { total: 2, page: 1, limit: 50, totalPages: 1 },
      })
      .mockReturnValueOnce(backgroundRefreshPromise);

    vi.spyOn(taskApi, 'createTask').mockResolvedValue(newTask);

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

    fireEvent.click(await screen.findByRole('tab', { name: /tasks/i }));
    await screen.findByText('Setup Kubernetes Cluster');

    fireEvent.click(screen.getByRole('button', { name: /new task/i }));
    fireEvent.change(await screen.findByLabelText(/task title/i), {
      target: { value: 'Background Reconciled Task' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^create task$/i }));

    // New task renders immediately AND board columns stay mounted while background listTasks is pending
    expect(await screen.findByText('Background Reconciled Task')).toBeInTheDocument();
    expect(screen.getByTestId('task-column-TODO')).toBeInTheDocument();

    resolveBackgroundRefresh({
      tasks: [...mockTasks, newTask],
      pagination: { total: 3, page: 1, limit: 50, totalPages: 1 },
    });

    await waitFor(() => {
      expect(screen.getByTestId('task-column-TODO')).toBeInTheDocument();
    });
  });
});
