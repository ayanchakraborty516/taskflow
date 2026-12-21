import React from 'react';
import {
  Calendar,
  CheckSquare,
  AlertCircle,
  MoreHorizontal,
  GripVertical,
} from 'lucide-react';
import {
  PRIORITY_CONFIG,
  formatDueDate,
  isDueDateOverdue,
  STATUS_COLUMNS,
} from '../utils/taskFormatting.js';

export const TaskCard = ({
  task,
  onSelectTask,
  onReorderTask,
  canMove = true,
  isProjectActive = true,
}) => {
  const [showMenu, setShowMenu] = React.useState(false);
  const menuRef = React.useRef(null);
  const triggerRef = React.useRef(null);
  const openAtEnd = React.useRef(false);

  React.useEffect(() => {
    if (!showMenu) return;
    const items = menuRef.current.querySelectorAll('[role="menuitem"]');
    items[openAtEnd.current ? items.length - 1 : 0]?.focus();
    const handleOutside = e => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setShowMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showMenu]);

  const closeMenu = () => {
    setShowMenu(false);
    triggerRef.current?.focus();
  };

  const handleMenuKey = e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeMenu();
      return;
    }
    const items = Array.from(e.currentTarget.querySelectorAll('[role="menuitem"]'));
    const current = items.indexOf(e.target);
    const next = {
      ArrowDown: (current + 1) % items.length,
      ArrowUp: (current + items.length - 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      items[next].focus();
    }
  };

  if (!task) return null;

  const priorityInfo = PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG.MEDIUM;
  const formattedDue = formatDueDate(task.dueDate);
  const isOverdue = isDueDateOverdue(task.dueDate, task.status);

  // Subtask completion calculation
  const subtasks = task.subtasks || [];
  const completedSubtasks = subtasks.filter(s => s.isCompleted).length;
  const hasSubtasks = subtasks.length > 0;

  // Handle Drag Start
  const handleDragStart = e => {
    if (!canMove || !isProjectActive) return;
    e.dataTransfer.setData(
      'text/plain',
      JSON.stringify({ taskId: task.id, status: task.status })
    );
    e.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div
      data-testid={`task-card-${task.id}`}
      draggable={canMove && isProjectActive}
      onDragStart={handleDragStart}
      onClick={() => onSelectTask?.(task)}
      className={`group relative flex flex-col p-3 rounded-lg border bg-surface/90 hover:bg-surface border-border-subtle hover:border-text-muted/40 transition-all shadow-sm cursor-pointer ${
        !isProjectActive ? 'opacity-80' : ''
      }`}
    >
      {/* Card Header: Task Key, Priority, Drag Handle & Keyboard Actions */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5">
          {canMove && isProjectActive && (
            <span
              className="text-text-muted/40 group-hover:text-text-muted transition-colors cursor-grab"
              title="Drag to reorder"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </span>
          )}
          <span className="font-mono text-[11px] font-bold text-accent-light tracking-wider">
            {task.key}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span
            className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${priorityInfo.badgeClass}`}
            title={`Priority: ${priorityInfo.label}`}
          >
            {priorityInfo.label}
          </span>

          {/* Quick keyboard menu for moving tasks */}
          {canMove && isProjectActive && (
            <div
              className="relative"
              ref={menuRef}
              onBlur={e => {
                if (!e.currentTarget.contains(e.relatedTarget)) setShowMenu(false);
              }}
            >
              <button
                ref={triggerRef}
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  openAtEnd.current = false;
                  setShowMenu(prev => !prev);
                }}
                onKeyDown={e => {
                  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                  e.preventDefault();
                  openAtEnd.current = e.key === 'ArrowUp';
                  setShowMenu(true);
                }}
                className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-surface-elevated"
                aria-label={`Options for task ${task.key}`}
                aria-haspopup="menu"
                aria-expanded={showMenu}
                title="Move task"
              >
                <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              {showMenu && (
                <div
                  role="menu"
                  aria-label={`Move ${task.key} to status`}
                  onKeyDown={handleMenuKey}
                  className="absolute right-0 top-full mt-1 w-44 bg-surface-elevated border border-border-subtle rounded-lg shadow-xl py-1 z-30 text-xs"
                  onClick={e => e.stopPropagation()}
                >
                  <p
                    aria-hidden="true"
                    className="px-3 py-1 text-[10px] font-semibold text-text-muted uppercase tracking-wider"
                  >
                    Move to status
                  </p>
                  {STATUS_COLUMNS.filter(c => c.id !== task.status).map(c => (
                    <button
                      key={c.id}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      onClick={() => {
                        closeMenu();
                        onReorderTask?.({ taskId: task.id, targetStatus: c.id });
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-accent/15 hover:text-accent-light transition-colors text-xs flex items-center justify-between"
                    >
                      <span>{c.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Task Title */}
      <h4 className="text-xs font-semibold text-text-primary line-clamp-2 leading-relaxed mb-2.5">
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onSelectTask?.(task);
          }}
          className="text-left hover:text-accent-light focus:outline-none focus-visible:underline"
        >
          {task.title}
        </button>
      </h4>

      {/* Card Footer: Subtask progress, Due date, Assignee avatars */}
      <div className="mt-auto pt-2 border-t border-border-subtle/60 flex items-center justify-between text-[11px] text-text-muted">
        <div className="flex items-center gap-2">
          {hasSubtasks && (
            <span
              className={`flex items-center gap-1 text-[10px] ${
                completedSubtasks === subtasks.length
                  ? 'text-emerald-400'
                  : 'text-text-muted'
              }`}
              title={`${completedSubtasks} of ${subtasks.length} subtasks completed`}
            >
              <CheckSquare className="w-3 h-3" />
              <span>
                {completedSubtasks}/{subtasks.length}
              </span>
            </span>
          )}

          {formattedDue && (
            <span
              className={`flex items-center gap-1 text-[10px] ${
                isOverdue ? 'text-red-400 font-semibold' : 'text-text-muted'
              }`}
              title={isOverdue ? 'Overdue due date' : `Due date: ${formattedDue}`}
            >
              {isOverdue ? (
                <AlertCircle className="w-3 h-3 text-red-400" />
              ) : (
                <Calendar className="w-3 h-3" />
              )}
              <span>{formattedDue}</span>
            </span>
          )}
        </div>

        {/* Assignees */}
        <div className="flex items-center -space-x-1.5">
          {(task.assignees || []).slice(0, 3).map(a => {
            const name = a.user?.displayName || a.displayName || a.email || 'Assignee';
            return (
              <div
                key={a.userId}
                className="w-5 h-5 rounded-full bg-accent/20 border border-surface flex items-center justify-center text-[9px] font-bold text-accent-light"
                title={name}
              >
                {name[0].toUpperCase()}
              </div>
            );
          })}
          {(task.assignees || []).length > 3 && (
            <span className="w-5 h-5 rounded-full bg-surface-elevated border border-surface flex items-center justify-center text-[9px] text-text-muted">
              +{task.assignees.length - 3}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export default TaskCard;
