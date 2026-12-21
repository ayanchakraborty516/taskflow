import React, { useState, useRef, useEffect } from 'react';
import { ChevronsUpDown, Check, Plus, Building2 } from 'lucide-react';
import { useWorkspace } from '../hooks/useWorkspace.js';
import Badge from '../../../components/ui/Badge.jsx';
import CreateWorkspaceDialog from './CreateWorkspaceDialog.jsx';

const roleBadgeVariants = {
  OWNER: 'default',
  ADMIN: 'warning',
  MEMBER: 'neutral',
  VIEWER: 'neutral',
};

export const WorkspaceSwitcher = ({ className = '', position = 'bottom' }) => {
  const { workspaces, activeWorkspace, activeWorkspaceId, selectWorkspace, isEmpty } =
    useWorkspace();

  const [isOpen, setIsOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const containerRef = useRef(null);

  // Close dropdown on click outside
  useEffect(() => {
    const handleOutsideClick = e => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen]);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = e => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const initials = activeWorkspace?.name
    ? activeWorkspace.name
        .split(' ')
        .map(w => w[0])
        .join('')
        .substring(0, 2)
        .toUpperCase()
    : 'TF';

  const dropdownPlacementClass =
    position === 'bottom' ? 'bottom-full mb-2 left-0' : 'top-full mt-2 left-0';

  return (
    <>
      <div ref={containerRef} className={`relative w-full ${className}`}>
        {/* Trigger Button */}
        <button
          type="button"
          data-testid="workspace-switcher-button"
          onClick={() => setIsOpen(prev => !prev)}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          className="w-full flex items-center justify-between gap-2.5 p-2 rounded-lg bg-surface-elevated/50 hover:bg-surface-elevated border border-border-subtle hover:border-text-muted/40 transition-colors duration-150 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent select-none"
        >
          <span className="sr-only">Select workspace</span>
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              aria-hidden="true"
              className="w-7 h-7 rounded-md bg-accent/20 border border-accent/40 text-accent-light font-semibold text-xs flex items-center justify-center shrink-0"
            >
              {isEmpty ? <Building2 className="w-3.5 h-3.5" /> : initials}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-text-primary truncate">
                {activeWorkspace ? activeWorkspace.name : 'No Workspace'}
              </span>
              <span aria-hidden="true" className="text-[10px] text-text-muted truncate">
                {activeWorkspace?.slug || 'Create or select'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            {activeWorkspace?.role && (
              <Badge
                variant={roleBadgeVariants[activeWorkspace.role] || 'neutral'}
                className="text-[9px] px-1 py-0 uppercase tracking-wider font-semibold"
              >
                {activeWorkspace.role}
              </Badge>
            )}
            <ChevronsUpDown className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
          </div>
        </button>

        {/* Dropdown Menu */}
        {isOpen && (
          <div
            className={`absolute z-40 w-full min-w-[220px] sm:w-64 bg-surface border border-border-subtle rounded-xl shadow-2xl p-1.5 space-y-1 ${dropdownPlacementClass}`}
          >
            <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted border-b border-border-subtle/60">
              Workspaces ({workspaces.length})
            </div>

            <div
              role="listbox"
              aria-label="Workspaces"
              className="max-h-56 overflow-y-auto space-y-0.5 py-1"
            >
              {workspaces.length === 0 ? (
                <div className="px-3 py-3 text-center text-xs text-text-muted">
                  No workspaces found
                </div>
              ) : (
                workspaces.map(ws => {
                  const isSelected = ws.id === activeWorkspaceId;
                  const wsInitials = ws.name
                    ? ws.name
                        .split(' ')
                        .map(w => w[0])
                        .join('')
                        .substring(0, 2)
                        .toUpperCase()
                    : 'TF';

                  return (
                    <button
                      key={ws.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        selectWorkspace(ws.id);
                        setIsOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors ${
                        isSelected
                          ? 'bg-surface-elevated text-text-primary font-medium border-l-2 border-accent'
                          : 'text-text-muted hover:text-text-primary hover:bg-surface-elevated/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-6 h-6 rounded bg-surface-elevated border border-border-subtle flex items-center justify-center text-[10px] font-semibold text-accent shrink-0">
                          {wsInitials}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="truncate text-text-primary">{ws.name}</span>
                          <span className="text-[10px] text-text-muted truncate">
                            {ws.slug}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {ws.role && (
                          <Badge
                            variant={roleBadgeVariants[ws.role] || 'neutral'}
                            className="text-[8px] px-1 py-0 font-medium"
                          >
                            {ws.role}
                          </Badge>
                        )}
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="pt-1 border-t border-border-subtle/60">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setIsCreateOpen(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-accent hover:bg-accent/10 transition-colors"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Create Workspace</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create Workspace Modal Dialog */}
      <CreateWorkspaceDialog
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
      />
    </>
  );
};

export default WorkspaceSwitcher;
