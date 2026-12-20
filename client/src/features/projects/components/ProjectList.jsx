import React from 'react';
import ProjectCard from './ProjectCard.jsx';
import ProjectEmptyState from './ProjectEmptyState.jsx';

export const ProjectList = ({
  projects = [],
  isLoading = false,
  statusFilter = 'ALL',
  searchQuery = '',
  canCreate = false,
  onNewProjectClick,
}) => {
  if (isLoading) {
    return (
      <div
        data-testid="projects-loading-skeleton"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
      >
        {[1, 2, 3, 4, 5, 6].map(i => (
          <div
            key={i}
            className="h-44 rounded-xl border border-border-subtle bg-surface/60 animate-pulse p-5 flex flex-col justify-between"
          >
            <div>
              <div className="flex justify-between items-center mb-3">
                <div className="w-12 h-5 rounded bg-surface-elevated" />
                <div className="w-16 h-5 rounded-full bg-surface-elevated" />
              </div>
              <div className="w-3/4 h-5 rounded bg-surface-elevated mb-2" />
              <div className="w-full h-4 rounded bg-surface-elevated/60 mb-1" />
              <div className="w-2/3 h-4 rounded bg-surface-elevated/60" />
            </div>
            <div className="w-full h-4 rounded bg-surface-elevated/40" />
          </div>
        ))}
      </div>
    );
  }

  // Filter projects by searchQuery if provided
  const filteredProjects = projects.filter(p => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.trim().toLowerCase();
    return (
      p.name?.toLowerCase().includes(query) ||
      p.key?.toLowerCase().includes(query) ||
      p.description?.toLowerCase().includes(query)
    );
  });

  if (filteredProjects.length === 0) {
    const isFiltered = statusFilter !== 'ALL' || searchQuery.trim().length > 0;
    return (
      <ProjectEmptyState
        isFiltered={isFiltered}
        canCreate={canCreate}
        onNewProjectClick={onNewProjectClick}
      />
    );
  }

  return (
    <div
      data-testid="projects-grid"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
    >
      {filteredProjects.map(project => (
        <ProjectCard key={project.id} project={project} />
      ))}
    </div>
  );
};

export default ProjectList;
