import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, AlertCircle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { useProjects } from '../hooks/useProjects.js';
import ProjectList from '../components/ProjectList.jsx';
import ProjectFilters from '../components/ProjectFilters.jsx';
import CreateProjectDialog from '../components/CreateProjectDialog.jsx';
import { canCreateProject } from '../validation/projectPolicy.js';

export const ProjectsPage = () => {
  const navigate = useNavigate();
  const { activeWorkspace, currentUserRole, isEmpty: isWorkspaceEmpty } = useWorkspace();
  const { projects, statusFilter, isLoading, error, setStatusFilter, refresh } =
    useProjects();

  const [searchQuery, setSearchQuery] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const canCreate = canCreateProject(currentUserRole);

  const handleProjectCreated = created => {
    setIsCreateOpen(false);
    refresh();
    if (created?.id) {
      navigate(`/projects/${created.id}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border-subtle">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-text-primary">
            Projects
          </h2>
          <p className="text-xs sm:text-sm text-text-muted mt-1">
            {activeWorkspace
              ? `Collaborative projects in ${activeWorkspace.name}`
              : 'Organize work across initiatives, sprints, and team milestones.'}
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          icon={Plus}
          onClick={() => setIsCreateOpen(true)}
          disabled={!canCreate || isWorkspaceEmpty}
          title={
            !canCreate
              ? 'Workspace Viewers cannot create projects.'
              : isWorkspaceEmpty
                ? 'Create a workspace first.'
                : 'Create a new project'
          }
        >
          New Project
        </Button>
      </div>

      {/* Error alert */}
      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-400 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error.message || 'Failed to load projects.'}</span>
        </div>
      )}

      {/* Filters and Search Bar */}
      <ProjectFilters
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      {/* Project Grid / Empty State */}
      <ProjectList
        projects={projects}
        isLoading={isLoading}
        statusFilter={statusFilter}
        searchQuery={searchQuery}
        canCreate={canCreate}
        onNewProjectClick={() => setIsCreateOpen(true)}
      />

      {/* Create Project Modal */}
      {isCreateOpen && (
        <CreateProjectDialog
          isOpen={isCreateOpen}
          onClose={() => setIsCreateOpen(false)}
          onSuccess={handleProjectCreated}
        />
      )}
    </div>
  );
};

export default ProjectsPage;
