import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TaskDetailDrawer from '../features/tasks/components/TaskDetailDrawer.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { taskApi } from '../features/tasks/api/taskApi.js';
import { ApiError } from '../lib/api/apiError.js';

describe('TaskDetailDrawer: Metadata, Tabs, Role Gating & Collaboration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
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

  it('2. updates task metadata and calls updateTask API', async () => {
    vi.spyOn(taskApi, 'getTask').mockResolvedValueOnce(mockTask);
    vi.spyOn(taskApi, 'listTaskAssignees').mockResolvedValueOnce(mockTask.assignees);
    vi.spyOn(taskApi, 'listSubtasks').mockResolvedValueOnce(mockTask.subtasks);
    vi.spyOn(taskApi, 'listComments').mockResolvedValueOnce({
      comments: mockTask.comments,
    });
    vi.spyOn(taskApi, 'listTaskActivities').mockResolvedValueOnce({ activities: [] });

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
    fireEvent.change(titleInput, { target: { value: 'Design DB Schemas v2' } });

    const statusSelect = screen.getByLabelText(/status/i);
    fireEvent.change(statusSelect, { target: { value: 'IN_PROGRESS' } });

    const saveBtn = screen.getByRole('button', { name: /save details/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'ws-1',
        'proj-1',
        'task-101',
        expect.objectContaining({
          title: 'Design DB Schemas v2',
          status: 'IN_PROGRESS',
        })
      );
    });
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
