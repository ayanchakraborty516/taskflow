import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TaskBoard from '../features/tasks/components/TaskBoard.jsx';
import TaskCard from '../features/tasks/components/TaskCard.jsx';
import TaskList from '../features/tasks/components/TaskList.jsx';
import TaskFilters from '../features/tasks/components/TaskFilters.jsx';
import CreateTaskDialog from '../features/tasks/components/CreateTaskDialog.jsx';

describe('Task Board & List Components', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mockTasks = [
    {
      id: 'task-1',
      key: 'APL-1',
      taskNumber: 1,
      title: 'Design API Schema',
      description: 'Define Prisma schemas',
      status: 'TODO',
      priority: 'HIGH',
      dueDate: '2026-12-01T12:00:00.000Z',
      position: 1000,
      subtasks: [
        { id: 'sub-1', title: 'Models', isCompleted: true },
        { id: 'sub-2', title: 'Relations', isCompleted: false },
      ],
      assignees: [{ id: 'asgn-1', userId: 'user-1', user: { displayName: 'Alice' } }],
    },
    {
      id: 'task-2',
      key: 'APL-2',
      taskNumber: 2,
      title: 'Setup Vitest Environment',
      status: 'IN_PROGRESS',
      priority: 'MEDIUM',
      dueDate: null,
      position: 2000,
      subtasks: [],
      assignees: [],
    },
    {
      id: 'task-3',
      key: 'APL-3',
      taskNumber: 3,
      title: 'Audit Performance',
      status: 'DONE',
      priority: 'LOW',
      dueDate: null,
      position: 3000,
      subtasks: [],
      assignees: [],
    },
  ];

  describe('TaskBoard', () => {
    it('1. renders all 5 Kanban status columns with respective tasks', () => {
      render(
        <TaskBoard
          tasks={mockTasks}
          onSelectTask={vi.fn()}
          onReorderTask={vi.fn()}
          canCreate={true}
          canMove={true}
          isProjectActive={true}
        />
      );

      // Verify all 5 columns are rendered
      expect(screen.getByTestId('task-column-TODO')).toBeInTheDocument();
      expect(screen.getByTestId('task-column-IN_PROGRESS')).toBeInTheDocument();
      expect(screen.getByTestId('task-column-IN_REVIEW')).toBeInTheDocument();
      expect(screen.getByTestId('task-column-DONE')).toBeInTheDocument();
      expect(screen.getByTestId('task-column-CANCELLED')).toBeInTheDocument();

      // Verify tasks in their columns
      expect(screen.getByText('Design API Schema')).toBeInTheDocument();
      expect(screen.getByText('Setup Vitest Environment')).toBeInTheDocument();
      expect(screen.getByText('Audit Performance')).toBeInTheDocument();
    });

    it('appends a card dropped below its own column, ignoring previous hover positions', async () => {
      const reorder = vi.fn().mockResolvedValue({ key: 'APL-1' });
      const tasks = mockTasks.map(task => ({ ...task, status: 'TODO' }));
      render(<TaskBoard tasks={tasks} onReorderTask={reorder} />);
      const column = screen.getByTestId('task-column-TODO');
      const dataTransfer = {
        getData: () => JSON.stringify({ taskId: 'task-1', status: 'TODO' }),
      };
      fireEvent.dragOver(screen.getByTestId('task-card-task-1'), { dataTransfer });
      fireEvent.dragOver(column, { dataTransfer });
      fireEvent.drop(column, { dataTransfer });
      expect(reorder).toHaveBeenCalledWith({
        taskId: 'task-1',
        targetStatus: 'TODO',
        afterTaskId: 'task-3',
      });
      await screen.findByText(/APL-1 moved/);
    });

    it('2. clicking a task card triggers onSelectTask', () => {
      const selectSpy = vi.fn();
      render(
        <TaskBoard
          tasks={mockTasks}
          onSelectTask={selectSpy}
          onReorderTask={vi.fn()}
          canCreate={true}
          canMove={true}
          isProjectActive={true}
        />
      );

      fireEvent.click(screen.getByText('Design API Schema'));
      expect(selectSpy).toHaveBeenCalledWith(mockTasks[0]);
    });
  });

  describe('TaskCard', () => {
    it('1. renders key, title, priority, subtask ratio, and assignee', () => {
      render(
        <TaskCard
          task={mockTasks[0]}
          onSelectTask={vi.fn()}
          onReorderTask={vi.fn()}
          canMove={true}
          isProjectActive={true}
        />
      );

      expect(screen.getByText('APL-1')).toBeInTheDocument();
      expect(screen.getByText('Design API Schema')).toBeInTheDocument();
      expect(screen.getByText('High')).toBeInTheDocument();
      expect(screen.getByText('1/2')).toBeInTheDocument();
      expect(screen.getByTitle('Alice')).toBeInTheDocument();
    });

    it('2. provides keyboard menu to move status', async () => {
      const reorderSpy = vi.fn();
      render(
        <TaskCard
          task={mockTasks[0]}
          onSelectTask={vi.fn()}
          onReorderTask={reorderSpy}
          canMove={true}
          isProjectActive={true}
        />
      );

      const user = userEvent.setup();
      const menuBtn = screen.getByRole('button', { name: /options for task/i });
      menuBtn.focus();
      await user.keyboard('{ArrowUp}');
      expect(screen.getByRole('menuitem', { name: /cancelled/i })).toHaveFocus();
      await user.keyboard('{Escape}');
      expect(menuBtn).toHaveFocus();
      expect(reorderSpy).not.toHaveBeenCalled();

      await user.keyboard('{Enter}{ArrowDown}');
      expect(screen.getByRole('menuitem', { name: /in review/i })).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(screen.getByRole('menuitem', { name: /^in progress$/i })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(menuBtn).toHaveFocus();

      expect(reorderSpy).toHaveBeenCalledWith({
        taskId: 'task-1',
        targetStatus: 'IN_PROGRESS',
      });
    });

    it('3. disables drag and hides move actions when project is inactive', () => {
      render(
        <TaskCard
          task={mockTasks[0]}
          onSelectTask={vi.fn()}
          onReorderTask={vi.fn()}
          canMove={true}
          isProjectActive={false}
        />
      );

      const card = screen.getByTestId('task-card-task-1');
      expect(card.getAttribute('draggable')).toBe('false');
      expect(
        screen.queryByRole('button', { name: /options for task/i })
      ).not.toBeInTheDocument();
    });
  });

  describe('TaskList', () => {
    it('1. renders tabular view with all tasks and headers', () => {
      const selectSpy = vi.fn();
      render(
        <TaskList
          tasks={mockTasks}
          onSelectTask={selectSpy}
          sortBy="taskNumber"
          sortOrder="asc"
          onSortChange={vi.fn()}
        />
      );

      expect(screen.getByTestId('task-list-table')).toBeInTheDocument();
      expect(screen.getByText('Key')).toBeInTheDocument();
      expect(screen.getByText('Title')).toBeInTheDocument();
      expect(screen.getByText('Status')).toBeInTheDocument();
      expect(screen.getByText('Priority')).toBeInTheDocument();

      // Click row
      fireEvent.click(screen.getByText('Setup Vitest Environment'));
      expect(selectSpy).toHaveBeenCalledWith(mockTasks[1]);
    });
  });

  describe('TaskFilters', () => {
    it('1. switches view mode, changes priority/status, and clicks New Task', () => {
      const viewModeSpy = vi.fn();
      const statusSpy = vi.fn();
      const prioritySpy = vi.fn();
      const searchSpy = vi.fn();
      const newTaskSpy = vi.fn();

      render(
        <TaskFilters
          viewMode="board"
          onViewModeChange={viewModeSpy}
          statusFilter="ALL"
          onStatusChange={statusSpy}
          priorityFilter="ALL"
          onPriorityChange={prioritySpy}
          searchQuery=""
          onSearchChange={searchSpy}
          onNewTaskClick={newTaskSpy}
          canCreate={true}
          isProjectActive={true}
        />
      );

      // Switch to List view
      const listBtn = screen.getByRole('button', { name: /list/i });
      fireEvent.click(listBtn);
      expect(viewModeSpy).toHaveBeenCalledWith('list');

      // Change search query
      const searchInput = screen.getByRole('searchbox', {
        name: /search project tasks/i,
      });
      fireEvent.change(searchInput, { target: { value: 'API' } });
      expect(searchSpy).toHaveBeenCalledWith('API');

      // Click New Task
      const newBtn = screen.getByRole('button', { name: /new task/i });
      fireEvent.click(newBtn);
      expect(newTaskSpy).toHaveBeenCalled();
    });
  });

  describe('CreateTaskDialog', () => {
    it('1. displays validation error on empty title and calls onCreateTask on valid submission', async () => {
      const createSpy = vi.fn().mockResolvedValue({ id: 'task-new', key: 'APL-4' });
      const successSpy = vi.fn();
      const closeSpy = vi.fn();

      render(
        <CreateTaskDialog
          isOpen={true}
          onClose={closeSpy}
          onSuccess={successSpy}
          onCreateTask={createSpy}
        />
      );

      expect(screen.getByText('Create New Task')).toBeInTheDocument();

      // Submit with empty title
      const submitBtn = screen.getByRole('button', { name: /create task/i });
      fireEvent.click(submitBtn);

      expect(await screen.findByText('Task title is required')).toBeInTheDocument();
      expect(createSpy).not.toHaveBeenCalled();

      // Fill in valid title and submit
      const titleInput = screen.getByLabelText(/task title/i);
      fireEvent.change(titleInput, { target: { value: 'Refactor Auth Middleware' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Refactor Auth Middleware',
            priority: 'MEDIUM',
          })
        );
      });
      expect(successSpy).toHaveBeenCalled();
    });
  });
});
