import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckSquare,
  Search,
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import Card from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import { useWorkspace } from '../features/workspaces/hooks/useWorkspace.js';
import { WorkspaceEmptyState } from '../features/workspaces/components/WorkspaceEmptyState.jsx';
import { dashboardApi } from '../features/dashboard/api/dashboardApi.js';
import {
  STATUS_CONFIG,
  PRIORITY_CONFIG,
  formatDueDate,
  isDueDateOverdue,
} from '../features/tasks/utils/taskFormatting.js';

export const MyTasksPage = () => {
  const { activeWorkspaceId, isEmpty, isLoading: isWsLoading } = useWorkspace();

  const [tasks, setTasks] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [scope, setScope] = useState('assigned');
  const [status, setStatus] = useState('ALL');
  const [priority, setPriority] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);
  const loadedWorkspaceIdRef = useRef(null);

  // Debounce search consistently with useTasks (200ms while typing, immediate clear)
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search) return;
    const timer = setTimeout(
      () => {
        setSearch(trimmed);
        setPage(1);
      },
      trimmed ? 200 : 0
    );
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  const loadTasks = useCallback(async () => {
    const currentEpoch = ++operationEpoch.current;
    if (activeAbortController.current) {
      activeAbortController.current.abort();
      activeAbortController.current = null;
    }

    if (!activeWorkspaceId) {
      loadedWorkspaceIdRef.current = null;
      setTasks([]);
      setPagination({ page: 1, total: 0, totalPages: 1 });
      setError(null);
      setIsLoading(false);
      return;
    }

    const abortController = new AbortController();
    activeAbortController.current = abortController;

    if (loadedWorkspaceIdRef.current !== activeWorkspaceId) {
      setTasks([]);
    }
    setIsLoading(true);
    setError(null);

    try {
      const res = await dashboardApi.getMyTasks(
        activeWorkspaceId,
        {
          page,
          limit: 20,
          scope,
          status,
          priority,
          search: search || undefined,
          overdue: overdueOnly ? 'true' : undefined,
          sortBy: 'dueDate',
          sortOrder: 'asc',
        },
        { signal: abortController.signal }
      );
      if (currentEpoch !== operationEpoch.current || abortController.signal.aborted) {
        return;
      }
      loadedWorkspaceIdRef.current = activeWorkspaceId;
      setTasks(res.tasks || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err) {
      if (
        currentEpoch !== operationEpoch.current ||
        abortController.signal.aborted ||
        err?.isAborted ||
        err?.name === 'AbortError'
      ) {
        return;
      }
      setError(err?.message || 'Failed to load your tasks.');
    } finally {
      if (currentEpoch === operationEpoch.current) {
        setIsLoading(false);
        if (activeAbortController.current === abortController) {
          activeAbortController.current = null;
        }
      }
    }
  }, [activeWorkspaceId, page, scope, status, priority, search, overdueOnly]);

  useEffect(() => {
    loadTasks();
    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadTasks]);

  if (isWsLoading) {
    return (
      <div className="h-48 animate-pulse bg-surface rounded-xl border border-border-subtle" />
    );
  }

  if (isEmpty) {
    return <WorkspaceEmptyState />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-text-primary">My Tasks</h2>
          <p className="text-sm text-text-muted mt-1">
            Personal work queue across all authorized projects in this workspace.
          </p>
        </div>

        {/* Scope Switcher */}
        <div
          role="tablist"
          aria-label="Task scope"
          className="inline-flex rounded-lg border border-border-subtle bg-surface p-0.5 text-xs"
        >
          {[
            { id: 'assigned', label: 'Assigned to me' },
            { id: 'reported', label: 'Reported by me' },
            { id: 'all', label: 'All mine' },
          ].map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={scope === item.id}
              onClick={() => {
                setScope(item.id);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                scope === item.id
                  ? 'bg-accent text-white'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search
            className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            placeholder="Search by key or title..."
            aria-label="Search my tasks"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent"
          />
        </div>

        <select
          value={status}
          onChange={e => {
            setStatus(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="px-2.5 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent"
        >
          <option value="ALL">All Statuses</option>
          {Object.entries(STATUS_CONFIG).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>

        <select
          value={priority}
          onChange={e => {
            setPriority(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by priority"
          className="px-2.5 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent"
        >
          <option value="ALL">All Priorities</option>
          {Object.entries(PRIORITY_CONFIG).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-1.5 text-xs text-text-muted cursor-pointer px-2 py-1.5">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={e => {
              setOverdueOnly(e.target.checked);
              setPage(1);
            }}
            className="rounded border-border-subtle accent-accent"
          />
          Overdue only
        </label>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-red-300 text-xs"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {error}
          </span>
          <Button variant="secondary" size="sm" onClick={loadTasks}>
            Retry
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2 animate-pulse">
          {[1, 2, 3, 4].map(i => (
            <div
              key={i}
              className="h-14 bg-surface rounded-xl border border-border-subtle"
            />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <EmptyState
          icon={CheckSquare}
          title="No matching tasks"
          description={
            scope === 'assigned'
              ? 'Tasks assigned to you across workspace projects will appear here.'
              : 'No tasks match your current filters.'
          }
          action={
            <Link to="/projects">
              <Button variant="secondary" size="sm">
                Browse Projects
              </Button>
            </Link>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-border-subtle">
            {tasks.map(t => {
              const sCfg = STATUS_CONFIG[t.status] || STATUS_CONFIG.TODO;
              const pCfg = PRIORITY_CONFIG[t.priority] || PRIORITY_CONFIG.MEDIUM;
              const overdue = isDueDateOverdue(t.dueDate, t.status);
              const subTotal = t.subtasks?.length || 0;
              const subDone = t.subtasks?.filter(s => s.isCompleted).length || 0;

              return (
                <Link
                  key={t.id}
                  to={`/projects/${t.projectId}?tab=TASKS&taskId=${t.id}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 hover:bg-surface-elevated/50 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-accent-light">
                        {t.key}
                      </span>
                      <span className="text-sm font-medium text-text-primary truncate">
                        {t.title}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-muted">
                      <span>{t.project?.name}</span>
                      {subTotal > 0 && (
                        <span className="font-mono">
                          Subtasks {subDone}/{subTotal}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px]">
                    <span
                      className={`px-2 py-0.5 rounded-full border ${sCfg.badgeClass}`}
                    >
                      {sCfg.label}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full border ${pCfg.badgeClass}`}
                    >
                      {pCfg.label}
                    </span>
                    {t.dueDate && (
                      <span
                        className={`inline-flex items-center gap-1 font-mono ${
                          overdue ? 'text-red-400 font-semibold' : 'text-text-muted'
                        }`}
                      >
                        <Calendar className="w-3 h-3" aria-hidden="true" />
                        {formatDueDate(t.dueDate)}
                      </span>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>

          {pagination.totalPages > 1 && (
            <div className="px-4 py-3 border-t border-border-subtle flex items-center justify-between text-xs text-text-muted">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total}{' '}
                tasks)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={ChevronLeft}
                  disabled={pagination.page <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                >
                  Prev
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={ChevronRight}
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage(p => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};

export default MyTasksPage;
