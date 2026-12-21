import React from 'react';
import { Link } from 'react-router-dom';
import { Users, Calendar, ArrowRight } from 'lucide-react';
import Badge from '../../../components/ui/Badge.jsx';

/**
 * Status badge color mapping
 */
const STATUS_BADGES = {
  ACTIVE: { variant: 'success', label: 'Active' },
  COMPLETED: { variant: 'default', label: 'Completed' },
  ARCHIVED: { variant: 'warning', label: 'Archived' },
};

export const ProjectCard = ({ project }) => {
  if (!project) return null;

  const statusInfo = STATUS_BADGES[project.status] || {
    variant: 'neutral',
    label: project.status || 'Active',
  };

  const formattedDate = project.createdAt
    ? new Date(project.createdAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : null;

  return (
    <div
      data-testid={`project-card-${project.id}`}
      className="group relative flex flex-col justify-between p-5 rounded-xl border border-border-subtle bg-surface hover:border-text-muted/40 transition-all duration-200 hover:shadow-lg hover:shadow-black/20"
    >
      <div>
        {/* Header: Key & Status */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-mono font-bold bg-accent/15 text-accent-light border border-accent/30 tracking-wider">
            {project.key}
          </span>
          <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
        </div>

        {/* Project Title */}
        <h3 className="text-base font-semibold text-text-primary group-hover:text-accent-light transition-colors line-clamp-1">
          <Link
            to={`/projects/${project.id}`}
            className="focus:outline-none focus-visible:underline"
          >
            {project.name}
          </Link>
        </h3>

        {/* Description */}
        <p className="mt-1.5 text-xs text-text-muted line-clamp-2 min-h-[2rem] leading-relaxed">
          {project.description || 'No description provided.'}
        </p>
      </div>

      {/* Footer: Metadata & Navigate link */}
      <div className="mt-5 pt-3 border-t border-border-subtle flex items-center justify-between text-xs text-text-muted">
        <div className="flex items-center gap-3">
          {project.memberCount !== undefined && (
            <div
              className="flex items-center gap-1.5"
              title={`${project.memberCount} members`}
            >
              <Users className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
              <span>{project.memberCount}</span>
            </div>
          )}
          {formattedDate && (
            <div
              className="flex items-center gap-1.5"
              title={`Created on ${formattedDate}`}
            >
              <Calendar className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
              <span>{formattedDate}</span>
            </div>
          )}
        </div>

        <Link
          to={`/projects/${project.id}`}
          className="inline-flex items-center gap-1 text-xs font-medium text-accent-light hover:text-white transition-colors"
          aria-label={`Open project ${project.name}`}
        >
          <span>View</span>
          <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  );
};

export default ProjectCard;
