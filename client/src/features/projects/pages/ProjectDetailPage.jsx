import React, { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  FolderKanban,
  Edit3,
  RefreshCw,
  Users,
  Calendar,
  Layers,
  Settings,
  AlertCircle,
  Clock,
  UserCheck,
} from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Card, {
  CardHeader,
  CardTitle,
  CardContent,
} from '../../../components/ui/Card.jsx';
import EmptyState from '../../../components/ui/EmptyState.jsx';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { useAuth } from '../../auth/hooks/useAuth.js';
import { useProject } from '../hooks/useProject.js';
import { useProjectMembers } from '../hooks/useProjectMembers.js';
import ProjectDetailsSkeleton from '../components/ProjectDetailsSkeleton.jsx';
import ProjectMemberList from '../components/ProjectMemberList.jsx';
import EditProjectDialog from '../components/EditProjectDialog.jsx';
import ProjectStatusDialog from '../components/ProjectStatusDialog.jsx';
import {
  canUpdateProject,
  canChangeProjectStatus,
  ProjectMemberRoles,
} from '../validation/projectPolicy.js';
import { useTasks } from '../../tasks/hooks/useTasks.js';
import TaskBoard from '../../tasks/components/TaskBoard.jsx';
import TaskList from '../../tasks/components/TaskList.jsx';
import TaskFilters from '../../tasks/components/TaskFilters.jsx';
import TaskEmptyState from '../../tasks/components/TaskEmptyState.jsx';
import TaskListSkeleton from '../../tasks/components/TaskListSkeleton.jsx';
import CreateTaskDialog from '../../tasks/components/CreateTaskDialog.jsx';
import TaskDetailDrawer from '../../tasks/components/TaskDetailDrawer.jsx';
import { canCreateTask, canReorderTask } from '../../tasks/utils/taskPolicy.js';

const STATUS_BADGES = {
  ACTIVE: { variant: 'success', label: 'Active' },
  COMPLETED: { variant: 'default', label: 'Completed' },
  ARCHIVED: { variant: 'warning', label: 'Archived' },
};

export const ProjectDetailPage = () => {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { currentUserRole: workspaceRole } = useWorkspace();
  const { user } = useAuth();

  const {
    project,
    isLoading: isProjectLoading,
    isNotFound,
    refresh: refreshProject,
  } = useProject(projectId);

  const {
    members,
    leadsCount,
    isLoading: isMembersLoading,
    refresh: refreshMembers,
  } = useProjectMembers(projectId);

  const {
    tasks,
    isLoading: isTasksLoading,
    error: tasksError,
    statusFilter,
    priorityFilter,
    sortBy,
    sortOrder,
    setStatusFilter,
    setPriorityFilter,
    setSortBy,
    setSortOrder,
    createTask,
    reorderTask,
    updateTaskInState,
    refresh: refreshTasks,
  } = useTasks(projectId);

  const [activeTab, setActiveTab] = useState('OVERVIEW');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  const [viewMode, setViewMode] = useState('board');
  const [taskSearch, setTaskSearch] = useState('');
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);

  // Determine current user's role inside the project
  const currentMember = members.find(m => m.userId === user?.id);
  const projectMemberRole = currentMember?.role || null;

  const isProjectActive = project?.status === 'ACTIVE';

  // Authorization checks
  const canEdit = canUpdateProject(workspaceRole, projectMemberRole);
  const canChangeStatus = canChangeProjectStatus(workspaceRole, projectMemberRole);
  const canCreate = isProjectActive && canCreateTask(workspaceRole, projectMemberRole);
  const canMove = isProjectActive && canReorderTask(workspaceRole, projectMemberRole);

  const filteredTasks = tasks.filter(t => {
    if (!taskSearch.trim()) return true;
    const q = taskSearch.trim().toLowerCase();
    return (
      t.title?.toLowerCase().includes(q) ||
      t.key?.toLowerCase().includes(q) ||
      t.description?.toLowerCase().includes(q)
    );
  });

  // Handle 404 Anti-Enumeration or Not Found cleanly
  if (isNotFound) {
    return (
      <div className="py-12">
        <EmptyState
          icon={AlertCircle}
          title="Project Not Found"
          description="The requested project does not exist in this workspace, or you do not have permission to access it."
          action={
            <Button
              variant="primary"
              size="sm"
              icon={ArrowLeft}
              onClick={() => navigate('/projects')}
            >
              Back to Projects
            </Button>
          }
        />
      </div>
    );
  }

  if (isProjectLoading || !project) {
    return <ProjectDetailsSkeleton />;
  }

  const statusInfo = STATUS_BADGES[project.status] || {
    variant: 'neutral',
    label: project.status || 'Active',
  };

  const formattedCreated = project.createdAt
    ? new Date(project.createdAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Unknown';

  const formattedUpdated = project.updatedAt
    ? new Date(project.updatedAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Unknown';

  const leads = members.filter(m => m.role === ProjectMemberRoles.LEAD);

  return (
    <div className="space-y-6">
      {/* Navigation Breadcrumbs */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-xs text-text-muted"
      >
        <Link
          to="/projects"
          className="hover:text-text-primary transition-colors flex items-center gap-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Projects</span>
        </Link>
        <span>/</span>
        <span className="font-mono text-accent-light font-semibold">{project.key}</span>
        <span>/</span>
        <span className="text-text-primary font-medium truncate max-w-[200px] sm:max-w-md">
          {project.name}
        </span>
      </nav>

      {/* Project Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border-subtle">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-mono font-bold bg-accent/15 text-accent-light border border-accent/30 tracking-wider">
              {project.key}
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-text-primary">
              {project.name}
            </h1>
            <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
          </div>
          {project.description && (
            <p className="text-xs sm:text-sm text-text-muted max-w-2xl leading-relaxed mt-1">
              {project.description}
            </p>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <Button
              variant="outline"
              size="sm"
              icon={Edit3}
              onClick={() => setIsEditOpen(true)}
            >
              Edit Details
            </Button>
          )}

          {canChangeStatus && (
            <Button
              variant="outline"
              size="sm"
              icon={RefreshCw}
              onClick={() => setIsStatusOpen(true)}
            >
              Change Status
            </Button>
          )}
        </div>
      </div>

      {/* Project Tabs Header */}
      <div
        role="tablist"
        aria-label="Project details navigation"
        className="flex items-center gap-1 border-b border-border-subtle pb-px overflow-x-auto"
      >
        {[
          { id: 'OVERVIEW', label: 'Overview', icon: FolderKanban },
          { id: 'TASKS', label: 'Tasks', icon: Layers },
          { id: 'MEMBERS', label: `Members (${members.length})`, icon: Users },
          { id: 'SETTINGS', label: 'Settings', icon: Settings },
        ].map(tab => {
          const isActive = activeTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 transition-all whitespace-nowrap select-none ${
                isActive
                  ? 'border-accent text-accent-light font-semibold'
                  : 'border-transparent text-text-muted hover:text-text-primary hover:border-border'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      {/* 1. OVERVIEW TAB */}
      {activeTab === 'OVERVIEW' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>About Project</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-xs leading-relaxed">
                <div>
                  <h4 className="font-semibold text-text-primary mb-1">Description</h4>
                  <p className="text-text-muted">
                    {project.description || 'No description provided for this project.'}
                  </p>
                </div>

                <div className="pt-3 border-t border-border-subtle grid grid-cols-2 gap-4">
                  <div>
                    <span className="text-text-muted block text-[11px]">Project Key</span>
                    <span className="font-mono font-bold text-accent-light text-xs">
                      {project.key}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted block text-[11px]">
                      Lifecycle Status
                    </span>
                    <Badge variant={statusInfo.variant} className="mt-0.5">
                      {statusInfo.label}
                    </Badge>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Quick Task Summary Preview */}
            <Card>
              <CardHeader>
                <CardTitle>Sprint & Task Activity</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="p-4 rounded-lg bg-surface-elevated/40 border border-border-subtle flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-accent/20 border border-accent/40 flex items-center justify-center text-accent">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-semibold text-text-primary">
                        Task Board Integration
                      </p>
                      <p className="text-text-muted text-[11px]">
                        Kanban board and task drawer will be connected in Phase 5.4B.
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveTab('TASKS')}
                  >
                    View Board
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Sidebar / Meta Details */}
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Leadership & Team</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div>
                  <span className="text-text-muted text-[11px] block mb-1">
                    Project Lead{leads.length > 1 ? 's' : ''}
                  </span>
                  {leads.length > 0 ? (
                    <div className="space-y-1.5">
                      {leads.map(l => (
                        <div key={l.userId} className="flex items-center gap-2">
                          <UserCheck className="w-3.5 h-3.5 text-accent-light shrink-0" />
                          <span className="font-medium text-text-primary">
                            {l.user?.displayName || l.displayName || 'Lead'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span className="text-amber-400 font-medium">No Lead Appointed</span>
                  )}
                </div>

                <div className="pt-2 border-t border-border-subtle">
                  <span className="text-text-muted text-[11px] block">Total Members</span>
                  <span className="text-text-primary font-semibold">
                    {members.length} member{members.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="pt-2 border-t border-border-subtle space-y-1">
                  <div className="flex items-center justify-between text-text-muted text-[11px]">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> Created
                    </span>
                    <span>{formattedCreated}</span>
                  </div>
                  <div className="flex items-center justify-between text-text-muted text-[11px]">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Last Updated
                    </span>
                    <span>{formattedUpdated}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* 2. TASKS TAB (Board / List View & Management) */}
      {activeTab === 'TASKS' && (
        <div className="space-y-4">
          <TaskFilters
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            statusFilter={statusFilter}
            onStatusChange={setStatusFilter}
            priorityFilter={priorityFilter}
            onPriorityChange={setPriorityFilter}
            searchQuery={taskSearch}
            onSearchChange={setTaskSearch}
            onNewTaskClick={() => setIsCreateTaskOpen(true)}
            canCreate={canCreate}
            isProjectActive={isProjectActive}
          />

          {tasksError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-400 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{tasksError.message || 'Failed to load tasks.'}</span>
            </div>
          )}

          {isTasksLoading ? (
            <TaskListSkeleton viewMode={viewMode} />
          ) : filteredTasks.length === 0 ? (
            <TaskEmptyState
              isFiltered={
                statusFilter !== 'ALL' ||
                priorityFilter !== 'ALL' ||
                Boolean(taskSearch.trim())
              }
              canCreate={canCreate}
              onNewTaskClick={() => setIsCreateTaskOpen(true)}
            />
          ) : viewMode === 'board' ? (
            <TaskBoard
              tasks={filteredTasks}
              onSelectTask={setSelectedTask}
              onReorderTask={reorderTask}
              onQuickCreate={() => setIsCreateTaskOpen(true)}
              canCreate={canCreate}
              canMove={canMove}
              isProjectActive={isProjectActive}
            />
          ) : (
            <TaskList
              tasks={filteredTasks}
              onSelectTask={setSelectedTask}
              sortBy={sortBy}
              sortOrder={sortOrder}
              onSortChange={(col, ord) => {
                setSortBy(col);
                setSortOrder(ord);
              }}
            />
          )}
        </div>
      )}

      {/* 3. MEMBERS TAB */}
      {activeTab === 'MEMBERS' && (
        <ProjectMemberList
          project={project}
          members={members}
          leadsCount={leadsCount}
          isLoading={isMembersLoading}
          workspaceRole={workspaceRole}
          currentUserId={user?.id}
          onMemberAdded={refreshMembers}
          onMemberUpdated={refreshMembers}
          onMemberRemoved={refreshMembers}
          onLeftProject={() => navigate('/projects')}
        />
      )}

      {/* 4. SETTINGS TAB */}
      {activeTab === 'SETTINGS' && (
        <div className="space-y-6 max-w-2xl">
          <Card>
            <CardHeader>
              <CardTitle>Project Settings & Metadata</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
                <div>
                  <p className="font-semibold text-text-primary">Edit Project Info</p>
                  <p className="text-text-muted text-[11px]">
                    Change the display name or project description.
                  </p>
                </div>
                {canEdit ? (
                  <Button
                    variant="outline"
                    size="sm"
                    icon={Edit3}
                    onClick={() => setIsEditOpen(true)}
                  >
                    Edit
                  </Button>
                ) : (
                  <span className="text-text-muted text-xs">Requires Lead or Admin</span>
                )}
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-text-primary">Lifecycle Status</p>
                  <p className="text-text-muted text-[11px]">
                    Archive this project to freeze tasks, or mark completed.
                  </p>
                </div>
                {canChangeStatus ? (
                  <Button
                    variant="outline"
                    size="sm"
                    icon={RefreshCw}
                    onClick={() => setIsStatusOpen(true)}
                  >
                    Change Status
                  </Button>
                ) : (
                  <span className="text-text-muted text-xs">Requires Lead or Admin</span>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Dialog Modals */}
      {isEditOpen && (
        <EditProjectDialog
          isOpen={isEditOpen}
          onClose={() => setIsEditOpen(false)}
          onSuccess={() => {
            refreshProject();
            setIsEditOpen(false);
          }}
          project={project}
        />
      )}

      {isStatusOpen && (
        <ProjectStatusDialog
          isOpen={isStatusOpen}
          onClose={() => setIsStatusOpen(false)}
          onSuccess={() => {
            refreshProject();
            setIsStatusOpen(false);
          }}
          project={project}
        />
      )}

      {/* Task Creation Modal */}
      {isCreateTaskOpen && (
        <CreateTaskDialog
          isOpen={isCreateTaskOpen}
          onClose={() => setIsCreateTaskOpen(false)}
          onCreateTask={createTask}
          onSuccess={() => {
            setIsCreateTaskOpen(false);
            refreshTasks();
          }}
        />
      )}

      {/* Task Detail Drawer */}
      {selectedTask && (
        <TaskDetailDrawer
          isOpen={Boolean(selectedTask)}
          onClose={() => setSelectedTask(null)}
          projectId={projectId}
          taskId={selectedTask.id}
          project={project}
          workspaceRole={workspaceRole}
          projectMemberRole={projectMemberRole}
          currentUserId={user?.id}
          projectMembers={members}
          onTaskUpdated={updated => {
            updateTaskInState(updated.id, updated);
            refreshTasks();
          }}
        />
      )}
    </div>
  );
};

export default ProjectDetailPage;
