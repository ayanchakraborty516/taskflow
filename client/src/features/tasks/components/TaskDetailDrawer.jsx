import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  AlertCircle,
  Users,
  CheckSquare,
  MessageSquare,
  History,
  Info,
  Paperclip,
  Trash2,
} from 'lucide-react';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import TaskAssigneeList from './TaskAssigneeList.jsx';
import SubtaskChecklist from './SubtaskChecklist.jsx';
import TaskComments from './TaskComments.jsx';
import TaskActivityTimeline from './TaskActivityTimeline.jsx';
import TaskAttachments from './TaskAttachments.jsx';
import { useTask } from '../hooks/useTask.js';
import { useTaskAssignees } from '../hooks/useTaskAssignees.js';
import { useSubtasks } from '../hooks/useSubtasks.js';
import { useTaskComments } from '../hooks/useTaskComments.js';
import { useTaskActivities } from '../hooks/useTaskActivities.js';
import { taskApi } from '../api/taskApi.js';
import { getSocket } from '../../../lib/realtime/socketClient.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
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
  canUpdateSubtask,
  canDeleteSubtask,
  canCreateComment,
  TaskStatuses,
  TaskPriorities,
} from '../utils/taskPolicy.js';
import { validateUpdateTaskForm } from '../utils/taskValidation.js';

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
  onTaskDeleted,
}) => {
  const { activeWorkspaceId } = useWorkspace();
  const {
    task,
    isLoading,
    isNotFound,
    error: taskError,
    refresh: refreshTask,
    updateTask,
    applyTaskUpdate,
  } = useTask(projectId, taskId);
  const {
    assignees,
    assignUser,
    unassignUser,
    refresh: refreshAssignees,
  } = useTaskAssignees(projectId, taskId, task?.assignees);
  const {
    subtasks,
    progress,
    createSubtask,
    toggleSubtask,
    updateSubtaskTitle,
    deleteSubtask,
    refresh: refreshSubtasks,
  } = useSubtasks(projectId, taskId, task?.subtasks);
  const {
    comments,
    addComment,
    editComment,
    deleteComment,
    refresh: refreshComments,
  } = useTaskComments(projectId, taskId, task?.comments);
  const {
    activities,
    isLoading: isActivitiesLoading,
    refresh: refreshActivities,
  } = useTaskActivities(projectId, taskId);

  const [activeTab, setActiveTab] = useState('DETAILS');
  const [edits, setEdits] = useState({});
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [isConfirmDelete, setIsConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const closeButtonRef = useRef(null);
  const previousFocusRef = useRef(null);
  const wasOpenRef = useRef(false);
  const saveTimerRef = useRef(null);

  // Keep drafts only for fields the user changed. Untouched fields follow
  // the current server values even while a teammate is moving the card.
  const saved = {
    title: task?.title || '',
    description: task?.description || '',
    status: task?.status || 'TODO',
    priority: task?.priority || 'MEDIUM',
    dueDate: task?.dueDate?.split('T')[0] || '',
  };
  const { title, description, status, priority, dueDate } = { ...saved, ...edits };
  const editField = (field, value) => {
    setSaveSuccess(false);
    setSaveError(null);
    setEdits(previous => {
      const next = { ...previous, [field]: value };
      if (value === saved[field]) delete next[field];
      return next;
    });
  };

  useEffect(() => {
    if (!isOpen || !taskId) return;
    const socket = getSocket();
    if (!socket) return;

    // The project page owns the room. Only update this drawer's task.
    const onTaskUpdate = ({ task: updated }) => {
      if (
        updated?.id !== taskId ||
        updated.projectId !== projectId ||
        updated.workspaceId !== activeWorkspaceId
      )
        return;
      applyTaskUpdate(updated);
      refreshActivities();
    };
    const forThisTask = refresh => payload => {
      if (
        payload?.taskId !== taskId ||
        (payload.projectId && payload.projectId !== projectId) ||
        (payload.workspaceId && payload.workspaceId !== activeWorkspaceId)
      )
        return;
      refresh?.();
      refreshActivities();
    };
    const handlers = {
      'task:updated': onTaskUpdate,
      'task:reordered': onTaskUpdate,
      'subtask:updated': forThisTask(refreshSubtasks),
      'assignee:updated': forThisTask(refreshAssignees),
      'comment:updated': forThisTask(refreshComments),
      'attachment:updated': forThisTask(),
    };
    for (const [event, handler] of Object.entries(handlers)) socket.on(event, handler);
    return () => {
      for (const [event, handler] of Object.entries(handlers)) socket.off(event, handler);
    };
  }, [
    isOpen,
    activeWorkspaceId,
    projectId,
    taskId,
    applyTaskUpdate,
    refreshAssignees,
    refreshSubtasks,
    refreshComments,
    refreshActivities,
  ]);

  // Reset transient UI state when switching tasks or reopening drawer
  useEffect(() => {
    setEdits({});
    setActiveTab('DETAILS');
    setSaveSuccess(false);
    setSaveError(null);
    setIsConfirmDelete(false);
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

  const usersMap = React.useMemo(() => {
    const map = {};
    for (const m of projectMembers || []) {
      const name = m.user?.displayName || m.displayName || m.email;
      if (m.userId && name) map[m.userId] = name;
    }
    for (const a of assignees || []) {
      if (a.userId && a.displayName) map[a.userId] = a.displayName;
    }
    if (task?.reporter?.id && task?.reporter?.displayName) {
      map[task.reporter.id] = task.reporter.displayName;
    }
    return map;
  }, [projectMembers, assignees, task?.reporter]);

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
  const canSubtaskToggle =
    isProjectActive &&
    canUpdateSubtask({
      workspaceRole,
      projectMemberRole,
      isReporterOrAssignee,
      hasTitleChange: false,
    });
  const canSubtaskEditTitle =
    isProjectActive &&
    canUpdateSubtask({
      workspaceRole,
      projectMemberRole,
      isReporterOrAssignee,
      hasTitleChange: true,
    });
  const canSubtaskDelete =
    isProjectActive &&
    canDeleteSubtask(workspaceRole, projectMemberRole, isReporterOrAssignee);
  const canDeleteCurrentTask =
    isProjectActive && canManageTaskAssignees(workspaceRole, projectMemberRole);
  const canCommentPost =
    isProjectActive && canCreateComment(workspaceRole, projectMemberRole);

  const changes = Object.fromEntries(
    Object.entries(edits).filter(
      ([field, value]) =>
        value !== saved[field] && (field === 'status' ? canEditStatus : canEditDetails)
    )
  );
  const hasChanges = Object.keys(changes).length > 0;
  const handleSaveDetails = async () => {
    if (!hasChanges || isSaving) return;
    setSaveSuccess(false);
    setSaveError(null);

    const payload = { ...changes };
    if (payload.description === '') payload.description = null;
    if ('dueDate' in payload) payload.dueDate = dueDate ? toUtcIsoString(dueDate) : null;

    const { isValid, errors } = validateUpdateTaskForm(payload);
    if (!isValid) {
      setSaveError(Object.values(errors)[0]);
      return;
    }

    setIsSaving(true);
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    try {
      const updated = await updateTask(payload);
      setEdits(previous => {
        const next = { ...previous };
        for (const [field, value] of Object.entries(changes)) {
          if (next[field] === value) delete next[field];
        }
        return next;
      });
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

  const handleDeleteTask = async () => {
    if (!canDeleteCurrentTask || !activeWorkspaceId || !projectId || !taskId) return;
    setIsDeleting(true);
    setSaveError(null);
    try {
      await taskApi.deleteTask(activeWorkspaceId, projectId, taskId);
      onTaskDeleted?.(taskId);
      onClose?.();
    } catch (err) {
      setSaveError(err?.message || 'Failed to delete task.');
      setIsConfirmDelete(false);
    } finally {
      setIsDeleting(false);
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

        {/* Not Found / Error View */}
        {isNotFound ? (
          <div className="p-8 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
            <h3 className="text-base font-semibold text-text-primary">Task Not Found</h3>
            <p className="text-xs text-text-muted">
              This task may have been removed or you do not have permission to access it.
            </p>
          </div>
        ) : taskError && !task ? (
          <div role="alert" className="p-8 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
            <h3 className="text-base font-semibold text-text-primary">
              Failed to load task
            </h3>
            <p className="text-xs text-text-muted">
              {taskError.message ||
                'An unexpected error occurred while loading this task.'}
            </p>
            <Button variant="secondary" size="sm" onClick={() => refreshTask()}>
              Retry
            </Button>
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
                { id: 'FILES', label: 'Files', icon: Paperclip },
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
                        disabled={isSaving}
                        onChange={e => editField('title', e.target.value)}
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
                          disabled={isSaving}
                          onChange={e => editField('status', e.target.value)}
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
                          disabled={isSaving}
                          onChange={e => editField('priority', e.target.value)}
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
                        disabled={isSaving}
                        onChange={e => editField('dueDate', e.target.value)}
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
                        disabled={isSaving}
                        onChange={e => editField('description', e.target.value)}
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
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={handleSaveDetails}
                            disabled={isSaving || !hasChanges}
                            isLoading={isSaving}
                          >
                            Save Details
                          </Button>
                          {saveSuccess && (
                            <span
                              role="status"
                              aria-live="polite"
                              className="text-xs text-emerald-400 font-medium"
                            >
                              Changes saved successfully!
                            </span>
                          )}
                        </div>
                        {canDeleteCurrentTask && (
                          <div className="flex items-center gap-2">
                            {isConfirmDelete ? (
                              <>
                                <Button
                                  variant="danger"
                                  size="sm"
                                  isLoading={isDeleting}
                                  disabled={isDeleting}
                                  onClick={handleDeleteTask}
                                >
                                  Confirm Delete
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={isDeleting}
                                  onClick={() => setIsConfirmDelete(false)}
                                >
                                  Cancel
                                </Button>
                              </>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={Trash2}
                                onClick={() => setIsConfirmDelete(true)}
                                className="text-red-400 hover:text-red-300 hover:bg-red-950/30"
                              >
                                Delete Task
                              </Button>
                            )}
                          </div>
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
                  canToggle={canSubtaskToggle}
                  canEditTitle={canSubtaskEditTitle}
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
                  onEditComment={async (id, content) => {
                    await editComment(id, content);
                    refreshActivities();
                  }}
                  onDeleteComment={async id => {
                    await deleteComment(id);
                    refreshActivities();
                  }}
                  canComment={canCommentPost}
                  isProjectActive={isProjectActive}
                />
              )}

              {/* TAB 4: FILES */}
              {activeTab === 'FILES' && (
                <TaskAttachments
                  workspaceId={activeWorkspaceId}
                  projectId={projectId}
                  taskId={taskId}
                  currentUserId={currentUserId}
                  canUpload={canSubtaskCreate}
                  canDeleteAny={canDeleteCurrentTask}
                  isProjectActive={isProjectActive}
                  onChanged={refreshActivities}
                />
              )}

              {/* TAB 5: ACTIVITY */}
              {activeTab === 'ACTIVITY' && (
                <TaskActivityTimeline
                  activities={activities}
                  isLoading={isActivitiesLoading}
                  usersMap={usersMap}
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
