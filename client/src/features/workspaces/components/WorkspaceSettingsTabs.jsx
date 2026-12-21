import React, { useState } from 'react';
import {
  Settings,
  Users,
  Mail,
  AlertTriangle,
  ArrowRightLeft,
  LogOut,
  Check,
} from 'lucide-react';
import { useWorkspace } from '../hooks/useWorkspace.js';
import WorkspaceMemberList from './WorkspaceMemberList.jsx';
import WorkspaceInvitationList from './WorkspaceInvitationList.jsx';
import LeaveWorkspaceDialog from './LeaveWorkspaceDialog.jsx';
import TransferOwnershipDialog from './TransferOwnershipDialog.jsx';
import Input from '../../../components/ui/Input.jsx';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { ApiError } from '../../../lib/api/apiError.js';

export const WorkspaceSettingsTabs = () => {
  const { activeWorkspace, activeWorkspaceId, currentUserRole, updateWorkspace } =
    useWorkspace();

  const [activeTab, setActiveTab] = useState('general');
  const [members, setMembers] = useState([]);

  // General tab rename state
  const [name, setName] = useState(activeWorkspace?.name || '');
  const [isSavingName, setIsSavingName] = useState(false);
  const [nameError, setNameError] = useState(null);
  const [nameSuccess, setNameSuccess] = useState(false);
  const successTimerRef = React.useRef(null);

  // Danger dialog states
  const [isLeaveOpen, setIsLeaveOpen] = useState(false);
  const [isTransferOpen, setIsTransferOpen] = useState(false);

  const isOwner = currentUserRole === 'OWNER';
  const isAdmin = currentUserRole === 'ADMIN';
  const canEditGeneral = isOwner || isAdmin;
  const canViewInvitations = isOwner || isAdmin;

  React.useEffect(() => {
    if (activeWorkspace?.name) {
      setName(activeWorkspace.name);
      setNameError(null);
      setNameSuccess(false);
    }
  }, [activeWorkspace?.name, activeWorkspaceId]);

  React.useEffect(() => {
    // Clear cached members on workspace change to prevent cross-workspace leakage
    setMembers([]);
    if (!canViewInvitations && activeTab === 'invitations') {
      setActiveTab('general');
    }
  }, [activeWorkspaceId, canViewInvitations, activeTab]);

  React.useEffect(() => {
    return () => {
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
      }
    };
  }, []);

  const handleUpdateName = async e => {
    e.preventDefault();
    if (!canEditGeneral || !activeWorkspaceId) return;

    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Workspace name cannot be empty');
      return;
    }
    if (trimmed.length > 64) {
      setNameError('Workspace name cannot exceed 64 characters');
      return;
    }

    setIsSavingName(true);
    setNameError(null);
    setNameSuccess(false);

    try {
      await updateWorkspace(activeWorkspaceId, { name: trimmed });
      setNameSuccess(true);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      successTimerRef.current = setTimeout(() => setNameSuccess(false), 3000);
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setNameError(apiErr.message || 'Failed to update workspace name.');
    } finally {
      setIsSavingName(false);
    }
  };

  if (!activeWorkspace) {
    return (
      <div className="p-4 rounded-lg bg-surface-elevated/40 border border-border-subtle text-xs text-text-muted">
        No active workspace selected. Select or create a workspace to view settings.
      </div>
    );
  }

  const tabs = [
    { id: 'general', label: 'General', icon: Settings },
    { id: 'members', label: 'Members', icon: Users },
    ...(canViewInvitations
      ? [{ id: 'invitations', label: 'Invitations', icon: Mail }]
      : []),
    { id: 'danger', label: 'Danger Zone', icon: AlertTriangle },
  ];

  return (
    <div className="space-y-6">
      {/* Tab Navigation */}
      <div
        role="tablist"
        aria-label="Workspace Settings Sections"
        className="flex items-center gap-1 border-b border-border-subtle overflow-x-auto pb-px"
        onKeyDown={e => {
          const idx = tabs.findIndex(t => t.id === activeTab);
          if (idx === -1) return;
          let nextIdx = idx;
          if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
          else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = tabs.length - 1;
          else return;
          e.preventDefault();
          const nextTab = tabs[nextIdx];
          setActiveTab(nextTab.id);
          document.getElementById(`tab-${nextTab.id}`)?.focus();
        }}
      >
        {tabs.map(tab => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={isSelected}
              aria-controls={`tabpanel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                isSelected
                  ? 'border-accent text-accent'
                  : 'border-transparent text-text-muted hover:text-text-primary hover:border-border-subtle'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Panel: General */}
      {activeTab === 'general' && (
        <div
          role="tabpanel"
          id="tabpanel-general"
          aria-labelledby="tab-general"
          className="space-y-6"
        >
          <form onSubmit={handleUpdateName} className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <Input
                  label="Workspace Name"
                  value={name}
                  onChange={e => {
                    setName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  disabled={!canEditGeneral || isSavingName}
                  error={nameError}
                  hint={
                    canEditGeneral
                      ? 'Workspace name visible to all members (1-64 characters).'
                      : 'Only workspace Owners and Admins can update the workspace name.'
                  }
                />
              </div>
              {canEditGeneral && (
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isSavingName}
                  disabled={
                    isSavingName || name.trim() === activeWorkspace.name || !name.trim()
                  }
                  className="shrink-0 mb-1"
                >
                  Save Changes
                </Button>
              )}
            </div>

            {nameSuccess && (
              <div
                role="status"
                className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-800/40 flex items-center gap-2 text-xs text-emerald-300"
              >
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Workspace name updated successfully.</span>
              </div>
            )}

            <Input
              label="Workspace Slug"
              value={activeWorkspace.slug}
              onChange={() => {}}
              readOnly
              disabled
              hint="Unique URL namespace identifier (immutable after creation)."
            />

            <div className="p-3 rounded-lg bg-surface-elevated/40 border border-border-subtle text-xs space-y-1">
              <span className="text-text-muted">Your Current Workspace Role: </span>
              <Badge variant="default" className="text-[10px] uppercase font-semibold">
                {currentUserRole || 'MEMBER'}
              </Badge>
            </div>
          </form>
        </div>
      )}

      {/* Tab Panel: Members */}
      {activeTab === 'members' && (
        <div
          role="tabpanel"
          id="tabpanel-members"
          aria-labelledby="tab-members"
          className="space-y-4"
        >
          <WorkspaceMemberList
            workspaceId={activeWorkspaceId}
            onMembersLoaded={setMembers}
          />
        </div>
      )}

      {/* Tab Panel: Invitations */}
      {activeTab === 'invitations' && canViewInvitations && (
        <div
          role="tabpanel"
          id="tabpanel-invitations"
          aria-labelledby="tab-invitations"
          className="space-y-4"
        >
          <WorkspaceInvitationList workspaceId={activeWorkspaceId} />
        </div>
      )}

      {/* Tab Panel: Danger Zone */}
      {activeTab === 'danger' && (
        <div
          role="tabpanel"
          id="tabpanel-danger"
          aria-labelledby="tab-danger"
          className="space-y-4 pt-2"
        >
          {/* Transfer Ownership (Owner only) */}
          {isOwner && (
            <div className="p-4 rounded-xl border border-red-900/40 bg-red-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-red-300 text-sm font-semibold">
                  <ArrowRightLeft className="w-4 h-4 shrink-0" />
                  <span>Transfer Workspace Ownership</span>
                </div>
                <p className="text-xs text-text-muted max-w-lg">
                  Transfer full workspace ownership to another active team member. Your
                  role will be immediately demoted, and you will forfeit Owner privileges.
                </p>
              </div>
              <Button
                type="button"
                variant="danger"
                size="sm"
                icon={ArrowRightLeft}
                onClick={() => setIsTransferOpen(true)}
                className="shrink-0 self-start sm:self-auto"
              >
                Transfer Ownership
              </Button>
            </div>
          )}

          {/* Leave Workspace */}
          <div className="p-4 rounded-xl border border-border-subtle bg-surface-elevated/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-text-primary text-sm font-semibold">
                <LogOut className="w-4 h-4 shrink-0 text-amber-400" />
                <span>Leave Workspace</span>
              </div>
              <p className="text-xs text-text-muted max-w-lg">
                Relinquish your membership in this workspace. You will lose access to its
                projects and tasks. If you are the sole owner, you must transfer ownership
                first.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={LogOut}
              onClick={() => setIsLeaveOpen(true)}
              className="shrink-0 self-start sm:self-auto text-amber-400 border-amber-800/40 hover:bg-amber-950/30"
            >
              Leave Workspace
            </Button>
          </div>
        </div>
      )}

      {/* Leave Workspace Dialog */}
      <LeaveWorkspaceDialog
        isOpen={isLeaveOpen}
        onClose={() => setIsLeaveOpen(false)}
        workspaceId={activeWorkspaceId}
        workspaceName={activeWorkspace?.name}
      />

      {/* Transfer Ownership Dialog */}
      <TransferOwnershipDialog
        isOpen={isTransferOpen}
        onClose={() => setIsTransferOpen(false)}
        members={members}
        workspaceId={activeWorkspaceId}
        workspaceName={activeWorkspace?.name}
      />
    </div>
  );
};

export default WorkspaceSettingsTabs;
