import React from 'react';
import { Search } from 'lucide-react';

const STATUS_TABS = [
  { id: 'ALL', label: 'All Projects' },
  { id: 'ACTIVE', label: 'Active' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'ARCHIVED', label: 'Archived' },
];

export const ProjectFilters = ({
  statusFilter = 'ALL',
  onStatusChange,
  searchQuery = '',
  onSearchChange,
}) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      {/* Status Tabs */}
      <div
        role="tablist"
        aria-label="Filter projects by status"
        className="flex items-center gap-1 p-1 bg-surface-elevated/50 rounded-lg border border-border-subtle overflow-x-auto"
      >
        {STATUS_TABS.map(tab => {
          const isActive = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => onStatusChange(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap select-none ${
                isActive
                  ? 'bg-accent text-white shadow-sm font-semibold'
                  : 'text-text-muted hover:text-text-primary hover:bg-surface-elevated'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Search Input */}
      <div className="relative sm:w-64">
        <Search
          className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={e => onSearchChange(e.target.value)}
          placeholder="Search by name or key..."
          aria-label="Search projects"
          className="w-full pl-9 pr-3 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-colors"
        />
      </div>
    </div>
  );
};

export default ProjectFilters;
