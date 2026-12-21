import React from 'react';
import Badge from '../../../components/ui/Badge.jsx';
import {
  STATUS_CONFIG,
  PRIORITY_CONFIG,
  formatDueDate,
  isDueDateOverdue,
} from '../utils/taskFormatting.js';
import { AlertCircle, Calendar, CheckSquare } from 'lucide-react';

export const TaskList = ({
  tasks = [],
  onSelectTask,
  sortBy,
  sortOrder,
  onSortChange,
}) => {
  const handleSort = column => {
    if (sortBy === column) {
      onSortChange?.(column, sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      onSortChange?.(column, 'asc');
    }
  };

  return (
    <div
      data-testid="task-list-table"
      className="rounded-xl border border-border-subtle bg-surface overflow-hidden shadow-sm"
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-border-subtle bg-surface-elevated/40 text-text-muted font-medium select-none">
              <th
                scope="col"
                aria-sort={
                  sortBy === 'taskNumber'
                    ? sortOrder === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                }
                className="py-3 px-4"
              >
                <button
                  type="button"
                  onClick={() => handleSort('taskNumber')}
                  className="hover:text-text-primary transition-colors inline-flex items-center gap-1 focus-visible:outline-none focus-visible:underline"
                >
                  Key
                  {sortBy === 'taskNumber' && (
                    <span aria-hidden="true">{sortOrder === 'asc' ? '↑' : '↓'}</span>
                  )}
                </button>
              </th>
              <th scope="col" className="py-3 px-4">
                Title
              </th>
              <th scope="col" className="py-3 px-4">
                Status
              </th>
              <th scope="col" className="py-3 px-4">
                Priority
              </th>
              <th scope="col" className="py-3 px-4">
                Subtasks
              </th>
              <th
                scope="col"
                aria-sort={
                  sortBy === 'dueDate'
                    ? sortOrder === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                }
                className="py-3 px-4"
              >
                <button
                  type="button"
                  onClick={() => handleSort('dueDate')}
                  className="hover:text-text-primary transition-colors inline-flex items-center gap-1 focus-visible:outline-none focus-visible:underline"
                >
                  Due Date
                  {sortBy === 'dueDate' && (
                    <span aria-hidden="true">{sortOrder === 'asc' ? '↑' : '↓'}</span>
                  )}
                </button>
              </th>
              <th scope="col" className="py-3 px-4">
                Assignees
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {tasks.map(task => {
              const statusInfo = STATUS_CONFIG[task.status] || {
                label: task.status,
                variant: 'neutral',
              };
              const priorityInfo =
                PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG.MEDIUM;
              const formattedDue = formatDueDate(task.dueDate);
              const isOverdue = isDueDateOverdue(task.dueDate, task.status);

              const subtasks = task.subtasks || [];
              const completedSubtasks = subtasks.filter(s => s.isCompleted).length;

              return (
                <tr
                  key={task.id}
                  data-testid={`task-row-${task.id}`}
                  tabIndex={0}
                  onClick={() => onSelectTask?.(task)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectTask?.(task);
                    }
                  }}
                  className="hover:bg-surface-elevated/40 transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                >
                  {/* Key */}
                  <td className="py-3 px-4 font-mono font-bold text-accent-light whitespace-nowrap">
                    {task.key}
                  </td>

                  {/* Title */}
                  <td className="py-3 px-4 font-medium text-text-primary max-w-xs sm:max-w-md truncate group-hover:text-accent-light transition-colors">
                    {task.title}
                  </td>

                  {/* Status */}
                  <td className="py-3 px-4 whitespace-nowrap">
                    <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                  </td>

                  {/* Priority */}
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded border ${priorityInfo.badgeClass}`}
                    >
                      {priorityInfo.label}
                    </span>
                  </td>

                  {/* Subtasks */}
                  <td className="py-3 px-4 whitespace-nowrap text-text-muted">
                    {subtasks.length > 0 ? (
                      <span className="flex items-center gap-1.5 text-xs">
                        <CheckSquare className="w-3.5 h-3.5 text-text-muted" />
                        <span>
                          {completedSubtasks}/{subtasks.length}
                        </span>
                      </span>
                    ) : (
                      <span className="text-text-muted/40">—</span>
                    )}
                  </td>

                  {/* Due Date */}
                  <td className="py-3 px-4 whitespace-nowrap">
                    {formattedDue ? (
                      <span
                        className={`flex items-center gap-1.5 ${
                          isOverdue ? 'text-red-400 font-semibold' : 'text-text-muted'
                        }`}
                      >
                        {isOverdue ? (
                          <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                        ) : (
                          <Calendar className="w-3.5 h-3.5" />
                        )}
                        <span>{formattedDue}</span>
                      </span>
                    ) : (
                      <span className="text-text-muted/40">—</span>
                    )}
                  </td>

                  {/* Assignees */}
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="flex items-center -space-x-1.5">
                      {(task.assignees || []).map(a => (
                        <div
                          key={a.userId}
                          className="w-6 h-6 rounded-full bg-accent/20 border border-surface flex items-center justify-center text-[10px] font-bold text-accent-light"
                          title={a.displayName || a.email}
                        >
                          {a.displayName ? a.displayName[0].toUpperCase() : 'U'}
                        </div>
                      ))}
                      {(task.assignees || []).length === 0 && (
                        <span className="text-text-muted/40">—</span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default TaskList;
