import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TaskAssigneeList from '../features/tasks/components/TaskAssigneeList.jsx';
import SubtaskChecklist from '../features/tasks/components/SubtaskChecklist.jsx';
import TaskComments from '../features/tasks/components/TaskComments.jsx';
import TaskActivityTimeline from '../features/tasks/components/TaskActivityTimeline.jsx';
import TaskAttachments from '../features/tasks/components/TaskAttachments.jsx';
import { taskApi } from '../features/tasks/api/taskApi.js';
import { getSocket } from '../lib/realtime/socketClient.js';

vi.mock('../lib/realtime/socketClient.js', () => ({ getSocket: vi.fn() }));

describe('Task Collaboration Components', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('TaskAssigneeList', () => {
    const mockAssignees = [
      { userId: 'u-1', displayName: 'Alice Lead', email: 'alice@example.com' },
    ];
    const mockMembers = [
      { userId: 'u-1', user: { displayName: 'Alice Lead' }, role: 'LEAD' },
      { userId: 'u-2', user: { displayName: 'Bob Dev' }, role: 'CONTRIBUTOR' },
      { userId: 'u-3', user: { displayName: 'Charlie QA' }, role: 'CONTRIBUTOR' },
    ];

    it('1. displays current assignees and allows assigning candidate', async () => {
      const assignSpy = vi.fn().mockResolvedValue();
      const unassignSpy = vi.fn();

      render(
        <TaskAssigneeList
          assignees={mockAssignees}
          projectMembers={mockMembers}
          onAssignUser={assignSpy}
          onUnassignUser={unassignSpy}
          canManage={true}
          isProjectActive={true}
        />
      );

      expect(screen.getByText('Alice Lead')).toBeInTheDocument();

      // Candidate dropdown should only contain Bob Dev and Charlie QA
      const select = screen.getByRole('combobox');
      expect(select).toBeInTheDocument();

      fireEvent.change(select, { target: { value: 'u-2' } });

      const assignBtn = screen.getByRole('button', { name: /assign/i });
      fireEvent.click(assignBtn);

      await waitFor(() => {
        expect(assignSpy).toHaveBeenCalledWith('u-2');
      });
    });

    it('2. allows unassigning member when canManage is true', () => {
      const unassignSpy = vi.fn();

      render(
        <TaskAssigneeList
          assignees={mockAssignees}
          projectMembers={mockMembers}
          onAssignUser={vi.fn()}
          onUnassignUser={unassignSpy}
          canManage={true}
          isProjectActive={true}
        />
      );

      const removeBtn = screen.getByRole('button', { name: /remove alice lead/i });
      fireEvent.click(removeBtn);

      expect(unassignSpy).toHaveBeenCalledWith('u-1');
    });

    it('3. hides assignment controls when project is inactive or canManage is false', () => {
      render(
        <TaskAssigneeList
          assignees={mockAssignees}
          projectMembers={mockMembers}
          onAssignUser={vi.fn()}
          onUnassignUser={vi.fn()}
          canManage={false}
          isProjectActive={true}
        />
      );

      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /assign/i })).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /remove alice lead/i })
      ).not.toBeInTheDocument();
    });
  });

  describe('SubtaskChecklist', () => {
    const mockSubtasks = [
      { id: 'st-1', title: 'Setup database', isCompleted: true },
      { id: 'st-2', title: 'Write tests', isCompleted: false },
    ];
    const mockProgress = { completed: 1, total: 2, percentage: 50 };

    it('1. renders progress and toggles completion', () => {
      const toggleSpy = vi.fn();

      render(
        <SubtaskChecklist
          subtasks={mockSubtasks}
          progress={mockProgress}
          onCreateSubtask={vi.fn()}
          onToggleSubtask={toggleSpy}
          onUpdateSubtaskTitle={vi.fn()}
          onDeleteSubtask={vi.fn()}
          canCreate={true}
          canToggle={true}
          canDelete={true}
          isProjectActive={true}
        />
      );

      expect(screen.getByText(/1\/2\s*\(50%\)/)).toBeInTheDocument();
      expect(screen.getByText('Setup database')).toBeInTheDocument();
      expect(screen.getByText('Write tests')).toBeInTheDocument();

      const toggleBtn = screen.getByRole('button', { name: /mark completed/i });
      fireEvent.click(toggleBtn);

      expect(toggleSpy).toHaveBeenCalledWith('st-2', true);
    });

    it('2. adds new subtask and deletes existing', async () => {
      const createSpy = vi.fn().mockResolvedValue();
      const deleteSpy = vi.fn();

      render(
        <SubtaskChecklist
          subtasks={mockSubtasks}
          progress={mockProgress}
          onCreateSubtask={createSpy}
          onToggleSubtask={vi.fn()}
          onUpdateSubtaskTitle={vi.fn()}
          onDeleteSubtask={deleteSpy}
          canCreate={true}
          canToggle={true}
          canDelete={true}
          isProjectActive={true}
        />
      );

      const input = screen.getByPlaceholderText(/add a subtask/i);
      fireEvent.change(input, { target: { value: 'Documentation' } });

      const addBtn = screen.getByRole('button', { name: /^add$/i });
      fireEvent.click(addBtn);

      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledWith('Documentation');
      });

      const deleteBtn = screen.getByRole('button', {
        name: /delete subtask setup database/i,
      });
      fireEvent.click(deleteBtn);

      expect(deleteSpy).toHaveBeenCalledWith('st-1');
    });
  });

  describe('TaskComments', () => {
    const mockComments = [
      {
        id: 'cm-1',
        content: 'Author comment created just now',
        authorId: 'u-1',
        author: { displayName: 'Alice' },
        createdAt: new Date().toISOString(),
      },
      {
        id: 'cm-2',
        content: 'Older comment from Bob',
        authorId: 'u-2',
        author: { displayName: 'Bob' },
        createdAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
      },
    ];

    it('1. allows author to edit recent comment and post new comment', async () => {
      const postSpy = vi.fn().mockResolvedValue();
      const editSpy = vi.fn();

      render(
        <TaskComments
          comments={mockComments}
          currentUserId="u-1"
          workspaceRole="MEMBER"
          projectMemberRole="CONTRIBUTOR"
          onAddComment={postSpy}
          onEditComment={editSpy}
          onDeleteComment={vi.fn()}
          canComment={true}
          isProjectActive={true}
        />
      );

      expect(screen.getByText('Author comment created just now')).toBeInTheDocument();
      expect(screen.getByText('Older comment from Bob')).toBeInTheDocument();

      // Alice should see edit button for her own recent comment
      const editBtn = screen.getByRole('button', { name: /edit comment/i });
      fireEvent.click(editBtn);

      const editInput = screen.getByDisplayValue('Author comment created just now');
      fireEvent.change(editInput, { target: { value: 'Updated comment text' } });

      const saveBtn = screen.getByRole('button', { name: /save/i });
      fireEvent.click(saveBtn);

      expect(editSpy).toHaveBeenCalledWith('cm-1', 'Updated comment text');

      // Post new comment
      const commentInput = screen.getByPlaceholderText(/write a comment/i);
      fireEvent.change(commentInput, { target: { value: 'New discussion topic' } });

      const submitBtn = screen.getByRole('button', { name: /comment/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(postSpy).toHaveBeenCalledWith('New discussion topic');
      });
    });

    it('2. hides Edit button for expired (>15m) or non-author comments and surfaces inline error when edit fails', async () => {
      const editSpy = vi
        .fn()
        .mockRejectedValueOnce(new Error('Comment edit window expired.'));

      render(
        <TaskComments
          comments={mockComments}
          currentUserId="u-1"
          workspaceRole="MEMBER"
          projectMemberRole="CONTRIBUTOR"
          onAddComment={vi.fn()}
          onEditComment={editSpy}
          onDeleteComment={vi.fn()}
          canComment={true}
          isProjectActive={true}
        />
      );

      // Only 1 Edit button should exist (Alice's recent comment; Bob's older comment has none)
      const editButtons = screen.getAllByRole('button', { name: /edit comment/i });
      expect(editButtons).toHaveLength(1);

      fireEvent.click(editButtons[0]);
      const editInput = screen.getByLabelText(/edit comment text/i);
      fireEvent.change(editInput, { target: { value: 'Too late edit' } });

      fireEvent.click(screen.getByRole('button', { name: /save/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Comment edit window expired.'
      );
      // Preserves edit box content instead of losing edits on failure
      expect(screen.getByDisplayValue('Too late edit')).toBeInTheDocument();
    });
  });

  describe('TaskActivityTimeline', () => {
    it('1. renders formatted events for task activity audit trail', () => {
      const mockActivities = [
        {
          id: 'act-1',
          eventType: 'TASK_CREATED',
          actor: { displayName: 'Alice' },
          createdAt: '2026-11-23T10:00:00.000Z',
        },
        {
          id: 'act-2',
          eventType: 'STATUS_CHANGED',
          actor: { displayName: 'Bob' },
          fromValue: 'TODO',
          toValue: 'IN_PROGRESS',
          createdAt: '2026-11-23T10:30:00.000Z',
        },
      ];

      render(<TaskActivityTimeline activities={mockActivities} isLoading={false} />);

      expect(screen.getByText(/created this task/i)).toBeInTheDocument();
      expect(screen.getByText(/changed status from/i)).toBeInTheDocument();
    });

    it('2. displays placeholder message when activities list is empty', () => {
      render(<TaskActivityTimeline activities={[]} isLoading={false} />);
      expect(screen.getByText(/no activity history recorded yet/i)).toBeInTheDocument();
    });
  });

  describe('TaskAttachments', () => {
    it('aborts in-flight list and upload requests on unmount and ignores foreign socket events', async () => {
      const listeners = new Map();
      getSocket.mockReturnValue({
        on: (event, handler) => listeners.set(event, handler),
        off: event => listeners.delete(event),
      });

      const listSignals = [];
      let resolveUpload;
      let uploadSignal;
      const listSpy = vi
        .spyOn(taskApi, 'listAttachments')
        .mockImplementation(async (_w, _p, _t, { signal }) => {
          listSignals.push(signal);
          return [
            {
              id: 'att-1',
              fileName: 'spec.pdf',
              fileSize: 1024,
              uploaderId: 'u-1',
            },
          ];
        });
      vi.spyOn(taskApi, 'uploadAttachment').mockImplementation(
        async (_w, _p, _t, _file, { signal }) => {
          uploadSignal = signal;
          return new Promise(resolve => {
            resolveUpload = resolve;
          });
        }
      );

      const onChanged = vi.fn();
      const { unmount } = render(
        <TaskAttachments
          workspaceId="ws-1"
          projectId="proj-1"
          taskId="task-1"
          currentUserId="u-1"
          canUpload={true}
          canDeleteAny={true}
          isProjectActive={true}
          onChanged={onChanged}
        />
      );

      expect(await screen.findByText('spec.pdf')).toBeInTheDocument();
      expect(listSpy).toHaveBeenCalledTimes(1);

      // Foreign task event must not refresh attachments
      listeners.get('attachment:updated')({ taskId: 'other-task' });
      expect(listSpy).toHaveBeenCalledTimes(1);

      // Foreign project event with matching taskId must not refresh attachments
      listeners.get('attachment:updated')({
        taskId: 'task-1',
        projectId: 'other-project',
      });
      expect(listSpy).toHaveBeenCalledTimes(1);

      // Start upload and unmount before completion
      const fileInput = screen.getByLabelText(/upload attachment file/i);
      const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
      fireEvent.change(fileInput, { target: { files: [file] } });

      expect(uploadSignal).toBeDefined();
      expect(uploadSignal.aborted).toBe(false);

      unmount();

      expect(listSignals[0].aborted).toBe(true);
      expect(uploadSignal.aborted).toBe(true);
      expect(listeners.size).toBe(0);

      // Resolve upload after unmount — must not invoke onChanged
      resolveUpload({
        id: 'att-2',
        fileName: 'notes.txt',
        fileSize: 5,
        uploaderId: 'u-1',
      });
      await Promise.resolve();
      expect(onChanged).not.toHaveBeenCalled();
    });
  });
});
