import React, { useState, useEffect, useCallback, useContext } from 'react';
import {
  Users,
  AlertCircle,
  RefreshCw,
  UserPlus,
  ShieldAlert,
  UserMinus,
} from 'lucide-react';
import { workspaceApi } from '../api/workspaceApi.js';
import { useWorkspace } from '../hooks/useWorkspace.js';
import { AuthContext } from '../../../app/providers/AuthProvider.jsx';
import {
  canInviteRole,
  canManageMemberRole,
  canRemoveMember,
} from '../validation/workspacePolicy.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import InviteMemberDialog from './InviteMemberDialog.jsx';
import ChangeMemberRoleDialog from './ChangeMemberRoleDialog.jsx';
import RemoveMemberDialog from './RemoveMemberDialog.jsx';
import { ApiError } from '../../../lib/api/apiError.js';

const roleBadgeVariants = {
  OWNER: 'default',
  ADMIN: 'warning',
  MEMBER: 'neutral',
  VIEWER: 'neutral',
};

export const WorkspaceMemberList = ({ workspaceId, onMembersLoaded }) => {
  const auth = useContext(AuthContext);
  const currentUserId = auth?.user?.id;

  const { activeWorkspaceId, activeWorkspace, currentUserRole, refreshActiveWorkspace } =
    useWorkspace();
  const targetId = workspaceId || activeWorkspaceId;

  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Dialog states
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [roleDialogMember, setRoleDialogMember] = useState(null);
  const [removeDialogMember, setRemoveDialogMember] = useState(null);

  const fetchMembers = useCallback(async () => {
    if (!targetId) {
      setMembers([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const fetched = await workspaceApi.getWorkspaceMembers(targetId);
      const list = Array.isArray(fetched) ? fetched : [];
      setMembers(list);
      if (onMembersLoaded) {
        onMembersLoaded(list);
      }
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr);
    } finally {
      setIsLoading(false);
    }
  }, [targetId, onMembersLoaded]);

  useEffect(() => {
    fetchMembers();
  }, [fetchMembers]);

  const mayInvite =
    canInviteRole(currentUserRole, 'MEMBER') || canInviteRole(currentUserRole, 'ADMIN');

  if (!targetId) {
    return (
      <div className="p-4 rounded-lg bg-surface border border-border-subtle text-xs text-text-muted">
        Select a workspace to view its member roster.
      </div>
    );
  }

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-accent" aria-hidden="true" />
            <h4 className="text-sm font-semibold text-text-primary">Workspace Members</h4>
            <Badge variant="neutral" className="text-[10px] px-1.5 py-0">
              {members.length}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={RefreshCw}
              onClick={fetchMembers}
              disabled={isLoading}
              aria-label="Refresh member list"
            >
              Refresh
            </Button>

            {mayInvite && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                icon={UserPlus}
                onClick={() => setIsInviteOpen(true)}
              >
                Invite Member
              </Button>
            )}
          </div>
        </div>

        {/* Error state */}
        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 flex items-center justify-between gap-3 text-xs text-red-300"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>{error.message || 'Failed to load workspace members.'}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchMembers}
              className="text-xs py-1"
            >
              Retry
            </Button>
          </div>
        )}

        {/* Loading state */}
        {isLoading && (
          <div className="space-y-2 py-2">
            {[1, 2, 3].map(i => (
              <div
                key={i}
                className="h-14 rounded-lg bg-surface-elevated/40 animate-pulse border border-border-subtle"
              />
            ))}
          </div>
        )}

        {/* Member Roster List */}
        {!isLoading && !error && members.length === 0 && (
          <div className="p-6 text-center text-xs text-text-muted rounded-lg bg-surface border border-border-subtle">
            No members found in this workspace.
          </div>
        )}

        {!isLoading && !error && members.length > 0 && (
          <div className="border border-border-subtle rounded-lg overflow-hidden divide-y divide-border-subtle/60 bg-surface">
            {members.map(member => {
              const isSelf = member.userId === currentUserId;
              const memberInitials = member.displayName
                ? member.displayName
                    .split(' ')
                    .map(w => w[0])
                    .join('')
                    .substring(0, 2)
                    .toUpperCase()
                : (member.email?.[0] || 'U').toUpperCase();

              const joinedDate = member.joinedAt
                ? new Date(member.joinedAt).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })
                : null;

              // Policy checks for actions
              const mayManageRole =
                !isSelf &&
                (canManageMemberRole(currentUserRole, member.role, 'ADMIN') ||
                  canManageMemberRole(currentUserRole, member.role, 'MEMBER') ||
                  canManageMemberRole(currentUserRole, member.role, 'VIEWER'));

              const mayRemove = !isSelf && canRemoveMember(currentUserRole, member.role);

              return (
                <div
                  key={member.userId}
                  className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 gap-2 sm:gap-4 hover:bg-surface-elevated/30 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center text-xs font-semibold text-accent shrink-0">
                      {memberInitials}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-text-primary truncate">
                          {member.displayName || 'Unnamed User'}
                        </span>
                        {isSelf && (
                          <Badge variant="neutral" className="text-[9px] px-1 py-0">
                            You
                          </Badge>
                        )}
                      </div>
                      <span className="text-[11px] text-text-muted truncate">
                        {member.email}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    {joinedDate && (
                      <span className="hidden md:inline text-[11px] text-text-muted">
                        Joined {joinedDate}
                      </span>
                    )}

                    <Badge
                      variant={roleBadgeVariants[member.role] || 'neutral'}
                      className="text-[10px] font-semibold uppercase tracking-wider"
                    >
                      {member.role}
                    </Badge>

                    {/* Action buttons */}
                    <div className="flex items-center gap-1.5">
                      {mayManageRole && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          icon={ShieldAlert}
                          onClick={() => setRoleDialogMember(member)}
                          aria-label={`Change role for ${member.displayName || member.email}`}
                          className="text-xs py-1 px-2"
                        >
                          Role
                        </Button>
                      )}

                      {mayRemove && (
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          icon={UserMinus}
                          onClick={() => setRemoveDialogMember(member)}
                          aria-label={`Remove ${member.displayName || member.email} from workspace`}
                          className="text-xs py-1 px-2"
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Invite Member Dialog */}
      <InviteMemberDialog
        isOpen={isInviteOpen}
        onClose={() => setIsInviteOpen(false)}
        workspaceId={targetId}
        onSuccess={() => {
          fetchMembers();
          refreshActiveWorkspace();
        }}
      />

      {/* Change Member Role Dialog */}
      <ChangeMemberRoleDialog
        isOpen={Boolean(roleDialogMember)}
        onClose={() => setRoleDialogMember(null)}
        member={roleDialogMember}
        workspaceId={targetId}
        onSuccess={() => {
          fetchMembers();
          refreshActiveWorkspace();
        }}
      />

      {/* Remove Member Dialog */}
      <RemoveMemberDialog
        isOpen={Boolean(removeDialogMember)}
        onClose={() => setRemoveDialogMember(null)}
        member={removeDialogMember}
        workspaceId={targetId}
        workspaceName={activeWorkspace?.name}
        onSuccess={() => {
          fetchMembers();
          refreshActiveWorkspace();
        }}
      />
    </>
  );
};

export default WorkspaceMemberList;
