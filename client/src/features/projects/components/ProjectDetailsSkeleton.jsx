import React from 'react';

export const ProjectDetailsSkeleton = () => {
  return (
    <div data-testid="project-detail-skeleton" className="space-y-6 animate-pulse">
      {/* Breadcrumb skeleton */}
      <div className="w-48 h-4 rounded bg-surface-elevated" />

      {/* Header skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border-subtle">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <div className="w-16 h-6 rounded bg-surface-elevated" />
            <div className="w-48 h-7 rounded bg-surface-elevated" />
            <div className="w-20 h-6 rounded-full bg-surface-elevated" />
          </div>
          <div className="w-72 h-4 rounded bg-surface-elevated/60" />
        </div>
        <div className="flex items-center gap-2">
          <div className="w-24 h-9 rounded-lg bg-surface-elevated" />
          <div className="w-28 h-9 rounded-lg bg-surface-elevated" />
        </div>
      </div>

      {/* Tabs skeleton */}
      <div className="flex items-center gap-2 border-b border-border-subtle pb-2">
        <div className="w-20 h-8 rounded bg-surface-elevated" />
        <div className="w-20 h-8 rounded bg-surface-elevated" />
        <div className="w-20 h-8 rounded bg-surface-elevated" />
        <div className="w-20 h-8 rounded bg-surface-elevated" />
      </div>

      {/* Content skeleton card */}
      <div className="h-64 rounded-xl border border-border-subtle bg-surface/50 p-6 space-y-4">
        <div className="w-1/3 h-5 rounded bg-surface-elevated" />
        <div className="w-full h-4 rounded bg-surface-elevated/60" />
        <div className="w-3/4 h-4 rounded bg-surface-elevated/60" />
      </div>
    </div>
  );
};

export default ProjectDetailsSkeleton;
