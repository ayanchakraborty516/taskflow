import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  FolderKanban,
  CheckSquare,
  Users,
  AlertTriangle,
  ArrowRight,
  Clock,
  Activity,
  AlertCircle,
  Plus,
} from 'lucide-react';
import Card, { CardHeader, CardTitle, CardContent } from '../components/ui/Card.jsx';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import { useWorkspace } from '../features/workspaces/hooks/useWorkspace.js';
import { WorkspaceEmptyState } from '../features/workspaces/components/WorkspaceEmptyState.jsx';
import { dashboardApi } from '../features/dashboard/api/dashboardApi.js';
import {
  STATUS_CONFIG,
  PRIORITY_CONFIG,
  formatDueDate,
  isDueDateOverdue,
  formatActivityEvent,
} from '../features/tasks/utils/taskFormatting.js';

export const DashboardPage = () => {
  const {
    activeWorkspace,
    activeWorkspaceId,
    isLoading: isWorkspaceLoading,
    isEmpty,
  } = useWorkspace();

  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);
  const loadedWorkspaceIdRef = useRef(null);

  const loadDashboard = useCallback(async () => {
    const currentEpoch = ++operationEpoch.current;
    if (activeAbortController.current) {
      activeAbortController.current.abort();
      activeAbortController.current = null;
    }

    if (!activeWorkspaceId) {
      loadedWorkspaceIdRef.current = null;
      setData(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    const abortController = new AbortController();
    activeAbortController.current = abortController;

    if (loadedWorkspaceIdRef.current !== activeWorkspaceId) {
      setData(null);
    }
    setIsLoading(true);
    setError(null);

    try {
      const res = await dashboardApi.getDashboard(activeWorkspaceId, {
        signal: abortController.signal,
      });
      if (currentEpoch !== operationEpoch.current || abortController.signal.aborted) {
        return;
      }
      loadedWorkspaceIdRef.current = activeWorkspaceId;
      setData(res);
    } catch (err) {
      if (
        currentEpoch !== operationEpoch.current ||
        abortController.signal.aborted ||
        err?.isAborted ||
        err?.name === 'AbortError'
      ) {
        return;
      }
      setError(err?.message || 'Failed to load workspace dashboard.');
    } finally {
      if (currentEpoch === operationEpoch.current) {
        setIsLoading(false);
        if (activeAbortController.current === abortController) {
          activeAbortController.current = null;
        }
      }
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    loadDashboard();
    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadDashboard]);

  if (isWorkspaceLoading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-16 bg-surface rounded-xl border border-border-subtle" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div
              key={i}
              className="h-28 bg-surface rounded-xl border border-border-subtle"
            />
          ))}
        </div>
      </div>
    );
  }

  if (isEmpty) {
    return <WorkspaceEmptyState />;
  }

  const totalTasks = data?.tasks?.total ?? 0;
  const doneTasks = data?.tasks?.byStatus?.DONE ?? 0;
  const completionPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-text-primary">
            {activeWorkspace ? activeWorkspace.name : 'Workspace Overview'}
          </h2>
          <p className="text-sm text-text-muted mt-1">
            {activeWorkspace ? (
              <>
                Real-time project and task metrics across{' '}
                <span className="font-mono text-text-primary/80">
                  {activeWorkspace.slug}
                </span>
                .
              </>
            ) : (
              'Live workspace summary and upcoming priorities.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeWorkspace && (
            <Badge variant="default" className="text-[10px] uppercase font-semibold">
              {activeWorkspace.role}
            </Badge>
          )}
          <Link to="/projects">
            <Button variant="primary" size="sm" icon={Plus}>
              Projects
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-red-950/40 border border-red-800/60 text-red-300 text-xs"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={loadDashboard}>
            Retry
          </Button>
        </div>
      )}

      {/* KPI Cards (100% database-backed) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-text-muted flex items-center gap-1.5">
              <FolderKanban
                className="w-3.5 h-3.5 text-accent-light"
                aria-hidden="true"
              />
              Projects
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-text-primary">
              {isLoading && !data ? '—' : (data?.projects?.total ?? 0)}
            </div>
            <p className="text-xs text-text-muted mt-1">
              {data?.projects?.byStatus?.ACTIVE ?? 0} active ·{' '}
              {data?.projects?.byStatus?.COMPLETED ?? 0} completed
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-text-muted flex items-center gap-1.5">
              <CheckSquare className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              Tasks
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-text-primary">
              {isLoading && !data ? '—' : totalTasks}
            </div>
            <p className="text-xs text-text-muted mt-1">
              {data?.tasks?.assignedToMe ?? 0} assigned to you · {completionPct}% done
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-text-muted flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              Overdue
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-text-primary">
              {isLoading && !data ? '—' : (data?.tasks?.overdue ?? 0)}
            </div>
            <p className="text-xs text-text-muted mt-1">Open tasks past their due date</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-text-muted flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
              Team Members
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-text-primary">
              {isLoading && !data ? '—' : (data?.members?.total ?? 0)}
            </div>
            <p className="text-xs text-text-muted mt-1">Active workspace collaborators</p>
          </CardContent>
        </Card>
      </div>

      {/* Status Breakdown & Recent Projects */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Task Status Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {Object.entries(STATUS_CONFIG).map(([key, cfg]) => {
              const count = data?.tasks?.byStatus?.[key] ?? 0;
              const pct = totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0;
              return (
                <div key={key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-text-primary">
                      <span className={`w-2 h-2 rounded-full ${cfg.dotClass}`} />
                      {cfg.label}
                    </span>
                    <span className="font-mono text-text-muted">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-surface-elevated overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${cfg.dotClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent Projects</CardTitle>
            <Link
              to="/projects"
              className="text-xs text-accent-light hover:text-accent inline-flex items-center gap-1"
            >
              View all <ArrowRight className="w-3 h-3" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent>
            {!data?.projects?.recent?.length ? (
              <div className="text-xs text-text-muted py-6 text-center">
                No projects yet. Create your first project to get started.
              </div>
            ) : (
              <div className="space-y-2">
                {data.projects.recent.map(p => (
                  <Link
                    key={p.id}
                    to={`/projects/${p.id}`}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-border-subtle/70 bg-surface-elevated/30 hover:bg-surface-elevated transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-accent/15 text-accent-light">
                          {p.key}
                        </span>
                        <span className="text-xs font-medium text-text-primary truncate">
                          {p.name}
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-0.5">
                        {p.taskCount} tasks · {p.memberCount} members
                      </p>
                    </div>
                    <Badge
                      variant={
                        p.status === 'ACTIVE'
                          ? 'success'
                          : p.status === 'COMPLETED'
                            ? 'default'
                            : 'warning'
                      }
                    >
                      {p.status}
                    </Badge>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Upcoming Due & Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-text-muted" aria-hidden="true" />
              Upcoming Deadlines
            </CardTitle>
            <Link
              to="/my-tasks"
              className="text-xs text-accent-light hover:text-accent inline-flex items-center gap-1"
            >
              My Tasks <ArrowRight className="w-3 h-3" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent>
            {!data?.upcomingDue?.length ? (
              <div className="text-xs text-text-muted py-6 text-center">
                No upcoming due dates scheduled.
              </div>
            ) : (
              <div className="space-y-2">
                {data.upcomingDue.map(t => {
                  const overdue = isDueDateOverdue(t.dueDate, t.status);
                  const prio = PRIORITY_CONFIG[t.priority] || PRIORITY_CONFIG.MEDIUM;
                  return (
                    <Link
                      key={t.id}
                      to={`/projects/${t.projectId}?tab=TASKS&taskId=${t.id}`}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-border-subtle/70 hover:bg-surface-elevated/60 transition-colors text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-text-muted">
                            {t.key}
                          </span>
                          <span className="text-text-primary font-medium truncate">
                            {t.title}
                          </span>
                        </div>
                        <span className={`text-[10px] ${prio.color}`}>
                          {prio.label} · {t.project?.name || ''}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-mono shrink-0 ${
                          overdue ? 'text-red-400 font-semibold' : 'text-text-muted'
                        }`}
                      >
                        {formatDueDate(t.dueDate)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-text-muted" aria-hidden="true" />
              Recent Activity
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!data?.recentActivity?.length ? (
              <div className="text-xs text-text-muted py-6 text-center">
                Task updates, comments, and assignments will appear here.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {data.recentActivity.map(a => (
                  <Link
                    key={a.id}
                    to={
                      a.task?.projectId
                        ? `/projects/${a.task.projectId}?tab=TASKS&taskId=${a.task.id}`
                        : '/projects'
                    }
                    className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-surface-elevated/50 transition-colors text-xs"
                  >
                    <div className="w-5 h-5 rounded-full bg-accent/15 text-accent-light flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
                      {a.actor?.displayName?.[0]?.toUpperCase() || 'A'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-text-primary leading-snug">
                        {formatActivityEvent(a)}
                        {a.task?.key && (
                          <span className="ml-1 font-mono text-[10px] text-accent-light">
                            ({a.task.key})
                          </span>
                        )}
                      </p>
                      <span className="text-[10px] text-text-muted">
                        {new Date(a.createdAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default DashboardPage;
