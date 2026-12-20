import React from 'react';
import { FolderKanban, Plus, SearchX } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import EmptyState from '../../../components/ui/EmptyState.jsx';

export const ProjectEmptyState = ({
  isFiltered = false,
  canCreate = false,
  onNewProjectClick,
}) => {
  if (isFiltered) {
    return (
      <EmptyState
        icon={SearchX}
        title="No matching projects"
        description="We couldn't find any projects matching your current filters or search term."
      />
    );
  }

  return (
    <EmptyState
      icon={FolderKanban}
      title="No projects created yet"
      description="Collaborate with your team, manage sprints, and track milestones by creating your first project in this workspace."
      action={
        canCreate && onNewProjectClick ? (
          <Button variant="primary" size="sm" icon={Plus} onClick={onNewProjectClick}>
            Create First Project
          </Button>
        ) : null
      }
    />
  );
};

export default ProjectEmptyState;
