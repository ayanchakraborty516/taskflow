import React, { useState } from 'react';
import { Building2, Plus } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import CreateWorkspaceDialog from './CreateWorkspaceDialog.jsx';

export const WorkspaceEmptyState = ({ className = '' }) => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <>
      <div
        className={`flex flex-col items-center justify-center p-8 sm:p-12 text-center rounded-xl bg-surface border border-border-subtle ${className}`}
      >
        <div className="w-12 h-12 rounded-xl bg-accent/20 border border-accent/40 flex items-center justify-center text-accent mb-4">
          <Building2 className="w-6 h-6" aria-hidden="true" />
        </div>
        <h3 className="text-base sm:text-lg font-semibold text-text-primary tracking-tight">
          No Workspaces Found
        </h3>
        <p className="text-xs sm:text-sm text-text-muted max-w-md mt-1 mb-6 leading-relaxed">
          You are not currently a member of any workspace. Create your first workspace to
          organize projects, collaborate with your team, and track tasks.
        </p>
        <Button
          type="button"
          variant="primary"
          icon={Plus}
          onClick={() => setIsDialogOpen(true)}
        >
          Create your first workspace
        </Button>
      </div>

      <CreateWorkspaceDialog
        isOpen={isDialogOpen}
        onClose={() => setIsDialogOpen(false)}
      />
    </>
  );
};

export default WorkspaceEmptyState;
