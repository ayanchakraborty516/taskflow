import React, { useState } from 'react';
import { Users, UserPlus, ShieldCheck, LogOut, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import AddProjectMemberDialog from './AddProjectMemberDialog.jsx';
import ChangeProjectRoleDialog from './ChangeProjectRoleDialog.jsx';
import RemoveProjectMemberDialog from './RemoveProjectMemberDialog.jsx';
import LeaveProjectDialog from './LeaveProjectDialog.jsx';
import {
  ProjectMemberRoles,
  canManageProjectMembers,
} from '../validation/projectPolicy.js';

const ROLE_BADGES = {
  LEAD: { variant: 'default', label: 'Lead' },
  CONTRIBUTOR: { variant: 'success', label: 'Contributor' },
  VIEWER: { variant: 'neutral', label: 'Viewer' },
};

export const ProjectMemberList = ({
  project,
  members = [],
  leadsCount = 0,
  isLoading = false,
  workspaceRole,
  currentUserId,
  onMemberAdded,
  onMemberUpdated,
  onMemberRemoved,
  onLeftProject,
}) => {
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [selectedMemberForRole, setSelectedMemberForRole] = useState(null);
  const [selectedMemberForRemove, setSelectedMemberForRemove] = useState(null);
  const [isLeaveOpen, setIsLeaveOpen] = useState(false);

  // Determine current user's membership in the project
  const currentMember = members.find(m => m.userId === currentUserId);
  const projectMemberRole = currentMember?.role || null;

  // Authorization check for managing members
  const canManage = canManageProjectMembers(workspaceRole, projectMemberRole);
  const isWorkspaceAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);

  if (isLoading) {
    return (
      <div data-testid="members-loading-skeleton" className="space-y-3 animate-pulse">
        {[1, 2, 3].map(i => (
          <div
            key={i}
            className="h-16 rounded-lg border border-border-subtle bg-surface/50 p-4 flex items-center justify-between"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-surface-elevated" />
              <div className="space-y-1">
                <div className="w-28 h-4 rounded bg-surface-elevated" />
                <div className="w-36 h-3 rounded bg-surface-elevated/60" />
              </div>
            </div>
            <div className="w-16 h-6 rounded bg-surface-elevated" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Zero Lead Warning Banner (Policy B Administrative Recovery) */}
      {leadsCount === 0 && members.length > 0 && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-950/30 border border-amber-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-300">
                Administrative Attention Needed: No Project Lead
              </p>
              <p className="text-amber-200/80 mt-0.5">
                {isWorkspaceAdmin
                  ? 'This project has no active Lead. As a Workspace Administrator, you can assign a Lead below to recover leadership.'
                  : 'This project currently has no active Lead. A Workspace Owner or Admin can assign a new Lead.'}
              </p>
            </div>
          </div>
          {isWorkspaceAdmin && (
            <Button
              variant="outline"
              size="sm"
              icon={ShieldCheck}
              onClick={() => {
                if (members.length > 0) {
                  setSelectedMemberForRole(members[0]);
                } else {
                  setIsAddOpen(true);
                }
              }}
              className="border-amber-700/60 text-amber-300 hover:bg-amber-900/30 shrink-0"
            >
              Appoint Lead
            </Button>
          )}
        </div>
      )}

      {/* Header with Member Count & Add Member button */}
      <div className="flex items-center justify-between gap-4 pb-2 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-text-muted" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-text-primary">
            Team Members ({members.length})
          </h3>
        </div>

        <div className="flex items-center gap-2">
          {currentMember && (
            <Button
              variant="ghost"
              size="sm"
              icon={LogOut}
              onClick={() => setIsLeaveOpen(true)}
              className="text-text-muted hover:text-red-400"
            >
              Leave Project
            </Button>
          )}

          {canManage && (
            <Button
              variant="primary"
              size="sm"
              icon={UserPlus}
              onClick={() => setIsAddOpen(true)}
            >
              Add Member
            </Button>
          )}
        </div>
      </div>

      {/* Member Roster List */}
      <div
        data-testid="project-member-list"
        className="rounded-xl border border-border-subtle bg-surface divide-y divide-border-subtle overflow-hidden"
      >
        {members.map(member => {
          const user = member.user || member;
          const isSelf = member.userId === currentUserId;
          const roleBadge = ROLE_BADGES[member.role] || {
            variant: 'neutral',
            label: member.role,
          };

          return (
            <div
              key={member.userId}
              data-testid={`member-row-${member.userId}`}
              className="p-4 flex items-center justify-between gap-4 hover:bg-surface-elevated/40 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-accent/15 border border-accent/30 flex items-center justify-center font-semibold text-accent-light text-xs shrink-0">
                  {user.displayName ? user.displayName.slice(0, 2).toUpperCase() : 'U'}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-text-primary truncate">
                      {user.displayName || 'Unknown User'}
                    </span>
                    {isSelf && (
                      <span className="text-[10px] text-text-muted font-normal bg-surface-elevated px-1.5 py-0.5 rounded border border-border-subtle">
                        You
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-text-muted truncate">
                    {user.email || 'No email provided'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <Badge variant={roleBadge.variant}>{roleBadge.label}</Badge>

                {canManage && (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedMemberForRole(member)}
                      title="Change Role"
                      className="text-xs px-2 py-1 text-text-muted hover:text-text-primary"
                    >
                      Change Role
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedMemberForRemove(member)}
                      title="Remove Member"
                      className="text-xs px-2 py-1 text-red-400 hover:text-red-300 hover:bg-red-950/30"
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Dialogs */}
      {isAddOpen && (
        <AddProjectMemberDialog
          isOpen={isAddOpen}
          onClose={() => setIsAddOpen(false)}
          onSuccess={newMember => {
            if (onMemberAdded) onMemberAdded(newMember);
            setIsAddOpen(false);
          }}
          project={project}
          existingMembers={members}
        />
      )}

      {selectedMemberForRole && (
        <ChangeProjectRoleDialog
          isOpen={!!selectedMemberForRole}
          onClose={() => setSelectedMemberForRole(null)}
          onSuccess={updated => {
            if (onMemberUpdated) onMemberUpdated(updated);
            setSelectedMemberForRole(null);
          }}
          project={project}
          member={selectedMemberForRole}
          isLastLead={
            selectedMemberForRole.role === ProjectMemberRoles.LEAD && leadsCount <= 1
          }
        />
      )}

      {selectedMemberForRemove && (
        <RemoveProjectMemberDialog
          isOpen={!!selectedMemberForRemove}
          onClose={() => setSelectedMemberForRemove(null)}
          onSuccess={() => {
            if (onMemberRemoved) {
              onMemberRemoved(selectedMemberForRemove.userId);
            }
            setSelectedMemberForRemove(null);
          }}
          project={project}
          member={selectedMemberForRemove}
          isLastLead={
            selectedMemberForRemove.role === ProjectMemberRoles.LEAD && leadsCount <= 1
          }
        />
      )}

      {isLeaveOpen && (
        <LeaveProjectDialog
          isOpen={isLeaveOpen}
          onClose={() => setIsLeaveOpen(false)}
          onSuccess={() => {
            setIsLeaveOpen(false);
            if (onLeftProject) onLeftProject();
          }}
          project={project}
          isLastLead={projectMemberRole === ProjectMemberRoles.LEAD && leadsCount <= 1}
        />
      )}
    </div>
  );
};

export default ProjectMemberList;
