import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import TaskDetailDrawer from '../features/tasks/components/TaskDetailDrawer.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { taskApi } from '../features/tasks/api/taskApi.js';
import { ApiError } from '../lib/api/apiError.js';
import { getSocket } from '../lib/realtime/socketClient.js';

vi.mock('../lib/realtime/socketClient.js', () => ({ getSocket: vi.fn() }));

describe('TaskDetailDrawer: Metadata, Tabs, Role Gating & Collaboration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    getSocket.mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mockProject = {
    id: 'proj-1',
    name: 'Platform Core',
    key: 'PLC',
    status: 'ACTIVE',
  };

  const mockTask = {
    id: 'task-101',
    key: 'PLC-1',
    taskNumber: 1,
    title: 'Design DB Schemas',
    description: 'PostgreSQL 18 tables',
    status: 'TODO',
    priority: 'HIGH',
    dueDate: '2026-12-15T00:00:00.000Z',
    reporterId: 'user-1',
    assignees: [{ userId: 'user-2', displayName: 'Bob Dev', email: 'bob@example.com' }],
    subtasks: [{ id: 'sub-1', title: 'Write DDL', isCompleted: false }],
    comments: [
      {
        id: 'cm-1',
        content: 'Initial thoughts posted',
        authorId: 'user-1',
        author: { displayName: 'Alice' },
        createdAt: new Date().toISOString(),
      },
    ],
  };

  const mockMembers = [
    { userId: 'user-1', user: { displayName: 'Alice' }, role: 'LEAD' },
    { userId: 'user-2', user: { displayName: 'Bob Dev' }, role: 'CONTRIBUTOR' },
    { userId: 'user-3', user: { displayName: 'Charlie QA' }, role: 'CONTRIBUTOR' },
  ];

  it('1. renders task details, key badge, and form fields when opened', async () => {
    vi.spyOn(taskApi, 'getTask').mockResolvedValueOnce(mockTask);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValueOnce(mockTask.assignees);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValueOnce(mockTask.subtasks);
    vi.spyOn(taskApi, 'listComments').mockResolvedValueOnce({
      comments: mockTask.comments,
    });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValueOnce({ activities: [] });

    render(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          projectId="proj-1"
          taskId="task-101"
          project={mockProject}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    expect(await screen.findByDisplayValue('Design DB Schemas')).toBeInTheDocument();
    expect(screen.getByDisplayValue('PostgreSQL 18 tables')).toBeInTheDocument();
    expect(screen.getByText('PLC-1')).toBeInTheDocument();
  });

  it('2. explains invalid edits and saves corrected task metadata', async () => {
    vi.spyOn(taskApi, 'getTask').mockResolvedValueOnce(mockTask);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValueOnce(mockTask.assignees);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValueOnce(mockTask.subtasks);
    vi.spyOn(taskApi, 'listComments').mockResolvedValueOnce({
      comments: mockTask.comments,
    });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValue({ activities: [] });

    const updateSpy = vi.spyOn(taskApi, 'updateTask').mockResolvedValueOnce({
      ...mockTask,
      title: 'Design DB Schemas v2',
      status: 'IN_PROGRESS',
    });

    render(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          projectId="proj-1"
          taskId="task-101"
          project={mockProject}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    const titleInput = await screen.findByDisplayValue('Design DB Schemas');
    const saveBtn = screen.getByRole('button', { name: /save details/i });
    fireEvent.change(titleInput, { target: { value: '  ' } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole('alert')).toHaveTextContent('Task title is required');
    expect(updateSpy).not.toHaveBeenCalled();

    fireEvent.change(titleInput, { target: { value: 'Design DB Schemas v2' } });

    const statusSelect = screen.getByLabelText(/status/i);
    fireEvent.change(statusSelect, { target: { value: 'IN_PROGRESS' } });

    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('ws-1', 'proj-1', 'task-101', {
        title: 'Design DB Schemas v2',
        status: 'IN_PROGRESS',
      });
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it('preserves a draft during live updates and saves only the edited field', async () => {
    const listeners = new Map();
    getSocket.mockReturnValue({
      on: (event, handler) => listeners.set(event, handler),
      off: event => listeners.delete(event),
    });
    vi.spyOn(taskApi, 'getTask').mockResolvedValue(mockTask);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValue(mockTask.assignees);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValue(mockTask.subtasks);
    const comments = vi
      .spyOn(taskApi, 'listComments')
      .mockResolvedValue({ comments: [] });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValue({ activities: [] });
    const moved = {
      ...mockTask,
      workspaceId: 'ws-1',
      projectId: 'proj-1',
      status: 'IN_REVIEW',
      updatedAt: '2026-12-10T12:01:00.000Z',
    };
    const save = vi
      .spyOn(taskApi, 'updateTask')
      .mockResolvedValue({ ...moved, title: 'Draft' });
    const { unmount } = render(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen
          onClose={vi.fn()}
          projectId="proj-1"
          taskId={mockTask.id}
          project={mockProject}
          workspaceRole="OWNER"
          currentUserId="user-1"
        />
      </WorkspaceContext.Provider>
    );
    const title = await screen.findByDisplayValue(mockTask.title);
    fireEvent.change(title, { target: { value: 'Draft' } });
    await act(async () => {
      listeners.get('task:reordered')({ task: moved });
      listeners.get('task:updated')({
        task: { ...moved, status: 'TODO', updatedAt: '2026-12-10T12:00:00.000Z' },
      });
      listeners.get('comment:updated')({ taskId: 'other-task' });
    });
    expect(comments).toHaveBeenCalledTimes(1);
    await act(async () => listeners.get('comment:updated')({ taskId: mockTask.id }));
    expect(comments).toHaveBeenCalledTimes(2);
    expect(title).toHaveValue('Draft');
    expect(screen.getByLabelText(/status/i)).toHaveValue('IN_REVIEW');
    fireEvent.click(screen.getByRole('button', { name: /save details/i }));
    await screen.findByText('Changes saved successfully!');
    expect(save).toHaveBeenCalledWith('ws-1', 'proj-1', mockTask.id, { title: 'Draft' });
    unmount();
    expect(listeners.size).toBe(0);
  });

  it('3. renders read-only badge and disables form controls when project is ARCHIVED', async () => {
    vi.spyOn(taskApi, 'getTask').mockResolvedValueOnce(mockTask);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValueOnce(mockTask.assignees);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValueOnce(mockTask.subtasks);
    vi.spyOn(taskApi, 'listComments').mockResolvedValueOnce({
      comments: mockTask.comments,
    });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValueOnce({ activities: [] });

    render(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          projectId="proj-1"
          taskId="task-101"
          project={{ ...mockProject, status: 'ARCHIVED' }}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    expect(
      await screen.findByText('Project is ARCHIVED (Read-only)')
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /save details/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /title/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /status/i })).not.toBeInTheDocument();
  });

  it('4. displays Task Not Found message when taskApi returns 404', async () => {
    vi.spyOn(taskApi, 'getTask').mockRejectedValueOnce(
      new ApiError('Task not found', { status: 404 })
    );
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValueOnce([]);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValueOnce([]);
    vi.spyOn(taskApi, 'listComments').mockResolvedValueOnce({ comments: [] });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValueOnce({ activities: [] });

    render(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          projectId="proj-1"
          taskId="task-999"
          project={mockProject}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    expect(await screen.findByText('Task Not Found')).toBeInTheDocument();
  });

  it('5. switches tabs between Details, Subtasks, Comments, and Activity', async () => {
    vi.spyOn(taskApi, 'getTask').mockResolvedValueOnce(mockTask);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValueOnce(mockTask.assignees);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValueOnce(mockTask.subtasks);
    vi.spyOn(taskApi, 'listComments').mockResolvedValueOnce({
      comments: mockTask.comments,
    });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValueOnce({
      activities: [
        {
          id: 'act-1',
          eventType: 'TASK_CREATED',
          actor: { displayName: 'Alice' },
          createdAt: new Date().toISOString(),
        },
      ],
    });

    render(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          projectId="proj-1"
          taskId="task-101"
          project={mockProject}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    await screen.findByDisplayValue('Design DB Schemas');

    // Switch to Subtasks tab
    const subtasksTab = screen.getByRole('tab', { name: /subtasks/i });
    fireEvent.click(subtasksTab);
    expect(screen.getByText('Write DDL')).toBeInTheDocument();

    // Switch to Comments tab
    const commentsTab = screen.getByRole('tab', { name: /comments/i });
    fireEvent.click(commentsTab);
    expect(screen.getByText('Initial thoughts posted')).toBeInTheDocument();

    // Switch to Activity tab
    const activityTab = screen.getByRole('tab', { name: /activity/i });
    fireEvent.click(activityTab);
    expect(await screen.findByText(/created this task/i)).toBeInTheDocument();
  });

  it('6. surfaces an inline alert if saving task updates fails and keeps user input intact', async () => {
    vi.spyOn(taskApi, 'getTask').mockResolvedValueOnce(mockTask);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValueOnce(mockTask.assignees);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValueOnce(mockTask.subtasks);
    vi.spyOn(taskApi, 'listComments').mockResolvedValueOnce({
      comments: mockTask.comments,
    });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValueOnce({ activities: [] });
    vi.spyOn(taskApi, 'updateTask').mockRejectedValueOnce(
      new ApiError('Validation failed: title cannot be empty', { status: 400 })
    );

    render(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          projectId="proj-1"
          taskId="task-101"
          project={mockProject}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    const titleInput = await screen.findByDisplayValue('Design DB Schemas');
    fireEvent.change(titleInput, { target: { value: 'Unsaved Draft Title' } });
    fireEvent.click(screen.getByRole('button', { name: /save details/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Validation failed: title cannot be empty'
    );
    expect(screen.getByDisplayValue('Unsaved Draft Title')).toBeInTheDocument();
  });

  it('7. focuses drawer close control on open, closes on Escape, and restores focus', async () => {
    vi.spyOn(taskApi, 'getTask').mockResolvedValueOnce(mockTask);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValueOnce(mockTask.assignees);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValueOnce(mockTask.subtasks);
    vi.spyOn(taskApi, 'listComments').mockResolvedValueOnce({
      comments: mockTask.comments,
    });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValueOnce({ activities: [] });

    const onClose = vi.fn();
    const triggerButton = document.createElement('button');
    triggerButton.textContent = 'Open Task';
    document.body.appendChild(triggerButton);
    triggerButton.focus();

    const { rerender } = render(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={true}
          onClose={onClose}
          projectId="proj-1"
          taskId="task-101"
          project={mockProject}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    await screen.findByDisplayValue('Design DB Schemas');

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /close task details drawer/i })
      ).toHaveFocus();
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={false}
          onClose={onClose}
          projectId="proj-1"
          taskId="task-101"
          project={mockProject}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    expect(triggerButton).toHaveFocus();
    triggerButton.remove();
  });

  it('8. resets active tab to Details and syncs metadata when switching taskId', async () => {
    const secondTask = {
      ...mockTask,
      id: 'task-202',
      key: 'PLC-2',
      title: 'Implement Rate Limiting',
      description: 'Add Redis-backed or Postgres token bucket.',
      status: 'IN_REVIEW',
    };

    const getTaskSpy = vi
      .spyOn(taskApi, 'getTask')
      .mockResolvedValueOnce(mockTask)
      .mockResolvedValueOnce(secondTask);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValue([]);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValue([]);
    vi.spyOn(taskApi, 'listComments').mockResolvedValue({ comments: [] });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValue({ activities: [] });

    const { rerender } = render(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          projectId="proj-1"
          taskId="task-101"
          project={mockProject}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    await screen.findByDisplayValue('Design DB Schemas');
    fireEvent.click(screen.getByRole('tab', { name: /comments/i }));
    expect(screen.getByRole('tab', { name: /comments/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    rerender(
      <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-1' }}>
        <TaskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          projectId="proj-1"
          taskId="task-202"
          project={mockProject}
          workspaceRole="OWNER"
          projectMemberRole="LEAD"
          currentUserId="user-1"
          projectMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    expect(
      await screen.findByDisplayValue('Implement Rate Limiting')
    ).toBeInTheDocument();
    expect(screen.getByText('PLC-2')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /details/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(getTaskSpy).toHaveBeenCalledTimes(2);
  });
});
