import React from 'react';
import { Kanban, List, Plus, Search } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { PRIORITY_CONFIG } from '../utils/taskFormatting.js';

export const TaskFilters = ({
  viewMode = 'board',
  onViewModeChange,
  statusFilter = 'ALL',
  onStatusChange,
  priorityFilter = 'ALL',
  onPriorityChange,
  searchQuery = '',
  onSearchChange,
  onNewTaskClick,
  canCreate = true,
  isProjectActive = true,
}) => {
  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-border-subtle">
      {/* Left: View Mode Toggle & Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Board / List View Switcher */}
        <div
          role="group"
          aria-label="View mode toggle"
          className="flex items-center p-0.5 rounded-lg border border-border-subtle bg-surface-elevated/40"
        >
          <button
            type="button"
            aria-pressed={viewMode === 'board'}
            onClick={() => onViewModeChange?.('board')}
            className={`p-1.5 rounded-md text-xs flex items-center gap-1.5 transition-colors ${
              viewMode === 'board'
                ? 'bg-accent text-white shadow-sm font-semibold'
                : 'text-text-muted hover:text-text-primary'
            }`}
            title="Kanban Board View"
          >
            <Kanban className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Board</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'list'}
            onClick={() => onViewModeChange?.('list')}
            className={`p-1.5 rounded-md text-xs flex items-center gap-1.5 transition-colors ${
              viewMode === 'list'
                ? 'bg-accent text-white shadow-sm font-semibold'
                : 'text-text-muted hover:text-text-primary'
            }`}
            title="List Table View"
          >
            <List className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">List</span>
          </button>
        </div>

        {/* Priority Filter */}
        <select
          value={priorityFilter}
          onChange={e => onPriorityChange?.(e.target.value)}
          aria-label="Filter by priority"
          className="px-2.5 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent"
        >
          <option value="ALL">All Priorities</option>
          {Object.entries(PRIORITY_CONFIG).map(([key, config]) => (
            <option key={key} value={key}>
              {config.label} Priority
            </option>
          ))}
        </select>

        {/* Status Filter (List view, or show clear chip in Board view if active) */}
        {viewMode === 'list' ? (
          <select
            value={statusFilter}
            onChange={e => onStatusChange?.(e.target.value)}
            aria-label="Filter by status"
            className="px-2.5 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent"
          >
            <option value="ALL">All Statuses</option>
            <option value="TODO">To Do</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="IN_REVIEW">In Review</option>
            <option value="DONE">Done</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        ) : (
          statusFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => onStatusChange?.('ALL')}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-accent/15 border border-accent/40 text-accent-light hover:bg-accent/25 transition-colors"
            >
              Status: {statusFilter} ×
            </button>
          )
        )}
      </div>

      {/* Right: Search Input & New Task Button */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 sm:w-60">
          <Search
            className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={e => onSearchChange?.(e.target.value)}
            maxLength={200}
            placeholder="Search project tasks..."
            aria-label="Search project tasks"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent"
          />
        </div>

        {canCreate && isProjectActive && (
          <Button
            variant="primary"
            size="sm"
            icon={Plus}
            onClick={onNewTaskClick}
            title="Create task"
          >
            New Task
          </Button>
        )}
      </div>
    </div>
  );
};

export default TaskFilters;
