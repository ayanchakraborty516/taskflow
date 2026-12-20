import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  AlertCircle,
  Users,
  CheckSquare,
  MessageSquare,
  History,
  Info,
} from 'lucide-react';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import TaskAssigneeList from './TaskAssigneeList.jsx';
import SubtaskChecklist from './SubtaskChecklist.jsx';
import TaskComments from './TaskComments.jsx';
import TaskActivityTimeline from './TaskActivityTimeline.jsx';
import { useTask } from '../hooks/useTask.js';
import { useTaskAssignees } from '../hooks/useTaskAssignees.js';
import { useSubtasks } from '../hooks/useSubtasks.js';
import { useTaskComments } from '../hooks/useTaskComments.js';
import { useTaskActivities } from '../hooks/useTaskActivities.js';
import {
  STATUS_CONFIG,
  PRIORITY_CONFIG,
  formatDueDate,
  toUtcIsoString,
} from '../utils/taskFormatting.js';
import {
  canUpdateTaskDetails,
  canUpdateTaskStatus,
  canManageTaskAssignees,
  canCreateSubtask,
  canDeleteSubtask,
  canCreateComment,
  TaskStatuses,
  TaskPriorities,
} from '../utils/taskPolicy.js';

export const TaskDetailDrawer = ({
  isOpen,
  onClose,
  projectId,
  taskId,
  project,
  workspaceRole,
  projectMemberRole,
  currentUserId,
  projectMembers = [],
  onTaskUpdated,
}) => {
  const { task, isLoading, isNotFound, updateTask } = useTask(projectId, taskId);
  const { assignees, assignUser, unassignUser } = useTaskAssignees(
    projectId,
    taskId,
    task?.assignees
  );
  const {
    subtasks,
    progress,
    createSubtask,
    toggleSubtask,
    updateSubtaskTitle,
    deleteSubtask,
  } = useSubtasks(projectId, taskId, task?.subtasks);
  const { comments, addComment, editComment, deleteComment } = useTaskComments(
    projectId,
    taskId,
    task?.comments
  );
  const {
    activities,
    isLoading: isActivitiesLoading,
    refresh: refreshActivities,
  } = useTaskActivities(projectId, taskId);

  const [activeTab, setActiveTab] = useState('DETAILS');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('TODO');
  const [priority, setPriority] = useState('MEDIUM');
  const [dueDate, setDueDate] = useState('');
  const [syncedTaskKey, setSyncedTaskKey] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const closeButtonRef = useRef(null);
  const previousFocusRef = useRef(null);
  const wasOpenRef = useRef(false);
  const saveTimerRef = useRef(null);

  // Sync form fields immediately when loaded task data changes
  const taskSnapshotKey = task
    ? `${task.id}:${task.updatedAt || ''}:${task.title || ''}:${task.status || ''}:${task.priority || ''}:${task.dueDate || ''}:${task.description || ''}`
    : null;
  if (taskSnapshotKey && syncedTaskKey !== taskSnapshotKey) {
    setSyncedTaskKey(taskSnapshotKey);
    setTitle(task.title || '');
    setDescription(task.description || '');
    setStatus(task.status || 'TODO');
    setPriority(task.priority || 'MEDIUM');
    setDueDate(task.dueDate ? task.dueDate.split('T')[0] : '');
  }

  // Reset transient UI state when switching tasks or reopening drawer
  useEffect(() => {
    setActiveTab('DETAILS');
    setSaveSuccess(false);
    setSaveError(null);
  }, [isOpen, taskId]);

  // Manage drawer focus on open and restore trigger focus on close
  useEffect(() => {
    let focusTimer = null;
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      previousFocusRef.current =
        typeof document !== 'undefined' ? document.activeElement : null;
      focusTimer = setTimeout(() => {
        closeButtonRef.current?.focus();
      }, 0);
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && typeof target.focus === 'function' && target.isConnected !== false) {
        target.focus();
      }
    }

    return () => {
      if (focusTimer) clearTimeout(focusTimer);
    };
  }, [isOpen]);

  // Restore trigger focus and clear save banner timer on unmount
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const target = previousFocusRef.current;
        previousFocusRef.current = null;
        if (
          target &&
          typeof target.focus === 'function' &&
          target.isConnected !== false
        ) {
          target.focus();
        }
      }
    };
  }, []);

  // Handle ESC key
  useEffect(() => {
    const handleKeyDown = e => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isProjectActive = project?.status === 'ACTIVE';

  // Check if current user is reporter or assigned
  const isReporterOrAssignee =
    task?.reporterId === currentUserId ||
    (assignees || []).some(a => a.userId === currentUserId);

  const canEditDetails =
    isProjectActive &&
    canUpdateTaskDetails(workspaceRole, projectMemberRole, isReporterOrAssignee);
  const canEditStatus =
    isProjectActive && canUpdateTaskStatus(workspaceRole, projectMemberRole);
  const canManageAssignees =
    isProjectActive && canManageTaskAssignees(workspaceRole, projectMemberRole);
  const canSubtaskCreate =
    isProjectActive && canCreateSubtask(workspaceRole, projectMemberRole);
  const canSubtaskDelete =
    isProjectActive &&
    canDeleteSubtask(workspaceRole, projectMemberRole, isReporterOrAssignee);
  const canCommentPost =
    isProjectActive && canCreateComment(workspaceRole, projectMemberRole);

  const handleSaveDetails = async () => {
    if (!canEditDetails && !canEditStatus) return;
    setIsSaving(true);
    setSaveSuccess(false);
    setSaveError(null);
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    try {
      const payload = {};
      if (canEditDetails) {
        payload.title = title;
        payload.description = description || null;
        payload.priority = priority;
        payload.dueDate = dueDate ? toUtcIsoString(dueDate) : null;
      }
      if (canEditStatus) {
        payload.status = status;
      }

      const updated = await updateTask(payload);
      onTaskUpdated?.(updated);
      refreshActivities();
      setSaveSuccess(true);
      saveTimerRef.current = setTimeout(() => setSaveSuccess(false), 2000);
    } catch (err) {
      setSaveError(err?.message || 'Failed to save task details.');
    } finally {
      setIsSaving(false);
    }
  };

  const statusInfo = STATUS_CONFIG[task?.status || status] || {
    label: status,
    variant: 'neutral',
  };
  const priorityInfo =
    PRIORITY_CONFIG[task?.priority || priority] || PRIORITY_CONFIG.MEDIUM;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Task Details: ${task?.key || ''}`}
      className="fixed inset-0 z-50 overflow-hidden flex justify-end"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Container */}
      <div
        data-testid="task-detail-drawer"
        className="relative w-full sm:max-w-xl md:max-w-2xl bg-surface border-l border-border-subtle h-full shadow-2xl flex flex-col z-10 overflow-hidden"
      >
        {/* Drawer Header */}
        <div className="p-4 border-b border-border-subtle flex items-center justify-between gap-3 bg-surface-elevated/30">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold text-accent-light px-2 py-0.5 rounded bg-accent/15 border border-accent/30">
              {task?.key || 'TASK'}
            </span>
            <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
            <span
              className={`text-[10px] font-medium px-2 py-0.5 rounded border ${priorityInfo.badgeClass}`}
            >
              {priorityInfo.label}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!isProjectActive && (
              <span className="text-[11px] text-amber-400 bg-amber-950/40 px-2 py-0.5 rounded border border-amber-800/60">
                Project is {project?.status} (Read-only)
              </span>
            )}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="text-text-muted hover:text-text-primary p-1.5 rounded-lg hover:bg-surface-elevated transition-colors"
              aria-label="Close task details drawer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Not Found View */}
        {isNotFound ? (
          <div className="p-8 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
            <h3 className="text-base font-semibold text-text-primary">Task Not Found</h3>
            <p className="text-xs text-text-muted">
              This task may have been removed or you do not have permission to access it.
            </p>
          </div>
        ) : isLoading || !task ? (
          <div className="p-6 space-y-4 animate-pulse">
            <div className="h-6 bg-surface-elevated rounded w-3/4" />
            <div className="h-24 bg-surface-elevated/50 rounded w-full" />
            <div className="h-40 bg-surface-elevated/40 rounded w-full" />
          </div>
        ) : (
          <>
            {/* Drawer Tabs Navigation */}
            <div
              role="tablist"
              aria-label="Task detail sections"
              className="flex items-center gap-1 px-4 pt-2 border-b border-border-subtle overflow-x-auto text-xs"
            >
              {[
                { id: 'DETAILS', label: 'Details', icon: Info },
                {
                  id: 'SUBTASKS',
                  label: `Subtasks (${subtasks.length})`,
                  icon: CheckSquare,
                },
                {
                  id: 'COMMENTS',
                  label: `Comments (${comments.length})`,
                  icon: MessageSquare,
                },
                { id: 'ACTIVITY', label: 'Activity', icon: History },
              ].map(tab => {
                const isActive = activeTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center gap-1.5 px-3 py-2 border-b-2 font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'border-accent text-accent-light font-semibold'
                        : 'border-transparent text-text-muted hover:text-text-primary'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab Contents */}
            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* TAB 1: DETAILS */}
              {activeTab === 'DETAILS' && (
                <div className="space-y-5 text-xs">
                  {/* Task Title */}
                  <div>
                    <label
                      htmlFor="task-drawer-title"
                      className="block text-xs font-medium text-text-muted mb-1"
                    >
                      Title
                    </label>
                    {canEditDetails ? (
                      <input
                        id="task-drawer-title"
                        type="text"
                        value={title}
                        onChange={e => setTitle(e.target.value)}
                        className="w-full px-3 py-1.5 text-sm font-semibold bg-surface border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent"
                      />
                    ) : (
                      <h2
                        id="task-drawer-title"
                        className="text-sm font-semibold text-text-primary"
                      >
                        {task.title}
                      </h2>
                    )}
                  </div>

                  {/* Status & Priority Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="task-drawer-status"
                        className="block text-xs font-medium text-text-muted mb-1"
                      >
                        Status
                      </label>
                      {canEditStatus ? (
                        <select
                          id="task-drawer-status"
                          value={status}
                          onChange={e => setStatus(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent"
                        >
                          {Object.values(TaskStatuses).map(s => (
                            <option key={s} value={s}>
                              {STATUS_CONFIG[s]?.label || s}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-semibold text-text-primary">
                          {statusInfo.label}
                        </span>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="task-drawer-priority"
                        className="block text-xs font-medium text-text-muted mb-1"
                      >
                        Priority
                      </label>
                      {canEditDetails ? (
                        <select
                          id="task-drawer-priority"
                          value={priority}
                          onChange={e => setPriority(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent"
                        >
                          {Object.values(TaskPriorities).map(p => (
                            <option key={p} value={p}>
                              {PRIORITY_CONFIG[p]?.label || p}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-semibold text-text-primary">
                          {priorityInfo.label}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Due Date */}
                  <div>
                    <label
                      htmlFor="task-drawer-duedate"
                      className="block text-xs font-medium text-text-muted mb-1"
                    >
                      Due Date
                    </label>
                    {canEditDetails ? (
                      <input
                        id="task-drawer-duedate"
                        type="date"
                        value={dueDate}
                        onChange={e => setDueDate(e.target.value)}
                        className="w-full sm:w-60 px-2.5 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent"
                      />
                    ) : (
                      <span className="text-text-primary">
                        {formatDueDate(task.dueDate) || 'None'}
                      </span>
                    )}
                  </div>

                  {/* Description */}
                  <div>
                    <label
                      htmlFor="task-drawer-description"
                      className="block text-xs font-medium text-text-muted mb-1"
                    >
                      Description
                    </label>
                    {canEditDetails ? (
                      <textarea
                        id="task-drawer-description"
                        rows={4}
                        value={description}
                        onChange={e => setDescription(e.target.value)}
                        placeholder="Add context, details, and acceptance criteria..."
                        maxLength={10000}
                        className="w-full px-3 py-2 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent resize-none"
                      />
                    ) : (
                      <p className="text-text-primary whitespace-pre-wrap leading-relaxed bg-surface-elevated/30 p-3 rounded-lg border border-border-subtle/40">
                        {task.description || 'No description provided.'}
                      </p>
                    )}
                  </div>

                  {/* Save Details Button & Feedback */}
                  {(canEditDetails || canEditStatus) && (
                    <div className="space-y-2 pt-2">
                      {saveError && (
                        <div
                          role="alert"
                          className="p-2.5 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-400 flex items-start gap-2"
                        >
                          <AlertCircle
                            className="w-4 h-4 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{saveError}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-3">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={handleSaveDetails}
                          disabled={isSaving}
                          isLoading={isSaving}
                        >
                          Save Details
                        </Button>
                        {saveSuccess && (
                          <span className="text-xs text-emerald-400 font-medium animate-fade-in">
                            Changes saved successfully!
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Assignees Section */}
                  <div className="pt-4 border-t border-border-subtle space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                      <Users className="w-3.5 h-3.5 text-text-muted" />
                      <span>Task Assignees</span>
                    </div>
                    <TaskAssigneeList
                      assignees={assignees}
                      projectMembers={projectMembers}
                      onAssignUser={async uId => {
                        await assignUser(uId);
                        refreshActivities();
                      }}
                      onUnassignUser={async uId => {
                        await unassignUser(uId);
                        refreshActivities();
                      }}
                      canManage={canManageAssignees}
                      isProjectActive={isProjectActive}
                    />
                  </div>
                </div>
              )}

              {/* TAB 2: SUBTASKS */}
              {activeTab === 'SUBTASKS' && (
                <SubtaskChecklist
                  subtasks={subtasks}
                  progress={progress}
                  onCreateSubtask={async title => {
                    await createSubtask(title);
                    refreshActivities();
                  }}
                  onToggleSubtask={async (id, isDone) => {
                    await toggleSubtask(id, isDone);
                    refreshActivities();
                  }}
                  onUpdateSubtaskTitle={updateSubtaskTitle}
                  onDeleteSubtask={async id => {
                    await deleteSubtask(id);
                    refreshActivities();
                  }}
                  canCreate={canSubtaskCreate}
                  canToggle={isProjectActive}
                  canDelete={canSubtaskDelete}
                  isProjectActive={isProjectActive}
                />
              )}

              {/* TAB 3: COMMENTS */}
              {activeTab === 'COMMENTS' && (
                <TaskComments
                  comments={comments}
                  currentUserId={currentUserId}
                  workspaceRole={workspaceRole}
                  projectMemberRole={projectMemberRole}
                  onAddComment={async c => {
                    await addComment(c);
                    refreshActivities();
                  }}
                  onEditComment={editComment}
                  onDeleteComment={deleteComment}
                  canComment={canCommentPost}
                  isProjectActive={isProjectActive}
                />
              )}

              {/* TAB 4: ACTIVITY */}
              {activeTab === 'ACTIVITY' && (
                <TaskActivityTimeline
                  activities={activities}
                  isLoading={isActivitiesLoading}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default TaskDetailDrawer;
