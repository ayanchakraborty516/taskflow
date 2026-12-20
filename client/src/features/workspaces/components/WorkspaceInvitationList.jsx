import React, { useState, useEffect, useCallback } from 'react';
import { Mail, RefreshCw, AlertCircle, XCircle } from 'lucide-react';
import { workspaceApi } from '../api/workspaceApi.js';
import { useWorkspace } from '../hooks/useWorkspace.js';
import { canRevokeInvitation } from '../validation/workspacePolicy.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import { ApiError } from '../../../lib/api/apiError.js';

const statusBadgeVariants = {
  PENDING: 'warning',
  ACCEPTED: 'success',
  DECLINED: 'neutral',
  REVOKED: 'danger',
  EXPIRED: 'neutral',
};

const roleBadgeVariants = {
  ADMIN: 'warning',
  MEMBER: 'neutral',
  VIEWER: 'neutral',
};

export const WorkspaceInvitationList = ({ workspaceId }) => {
  const { activeWorkspaceId, currentUserRole } = useWorkspace();
  const targetId = workspaceId || activeWorkspaceId;

  const [invitations, setInvitations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [revokingId, setRevokingId] = useState(null);

  const fetchInvitations = useCallback(async () => {
    if (!targetId) {
      setInvitations([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await workspaceApi.getInvitations(targetId);
      setInvitations(Array.isArray(result) ? result : []);
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr);
    } finally {
      setIsLoading(false);
    }
  }, [targetId]);

  useEffect(() => {
    fetchInvitations();
  }, [fetchInvitations]);

  const handleRevoke = async invitationId => {
    if (!targetId || !invitationId) return;

    setRevokingId(invitationId);
    setError(null);

    try {
      await workspaceApi.revokeInvitation(targetId, invitationId);
      setInvitations(prev =>
        prev.map(inv => (inv.id === invitationId ? { ...inv, status: 'REVOKED' } : inv))
      );
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr);
    } finally {
      setRevokingId(null);
    }
  };

  if (!targetId) {
    return (
      <div className="p-4 rounded-lg bg-surface border border-border-subtle text-xs text-text-muted">
        Select a workspace to view invitations.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Mail className="w-4 h-4 text-accent" aria-hidden="true" />
          <h4 className="text-sm font-semibold text-text-primary">
            Workspace Invitations
          </h4>
          <Badge variant="neutral" className="text-[10px] px-1.5 py-0">
            {invitations.length}
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          icon={RefreshCw}
          onClick={fetchInvitations}
          disabled={isLoading}
          aria-label="Refresh invitations list"
        >
          Refresh
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 flex items-center justify-between gap-3 text-xs text-red-300"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" aria-hidden="true" />
            <span>{error.message || 'Failed to load workspace invitations.'}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchInvitations}
            className="text-xs py-1"
          >
            Retry
          </Button>
        </div>
      )}

      {isLoading && (
        <div className="space-y-2 py-2">
          {[1, 2].map(i => (
            <div
              key={i}
              className="h-14 rounded-lg bg-surface-elevated/40 animate-pulse border border-border-subtle"
            />
          ))}
        </div>
      )}

      {!isLoading && !error && invitations.length === 0 && (
        <div className="p-6 text-center text-xs text-text-muted rounded-lg bg-surface border border-border-subtle">
          No invitations issued for this workspace.
        </div>
      )}

      {!isLoading && !error && invitations.length > 0 && (
        <div className="border border-border-subtle rounded-lg overflow-hidden divide-y divide-border-subtle/60 bg-surface">
          {invitations.map(inv => {
            const isPending = inv.status === 'PENDING';
            const mayRevoke = isPending && canRevokeInvitation(currentUserRole, inv.role);

            const expiresFormatted = inv.expiresAt
              ? new Date(inv.expiresAt).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })
              : null;

            return (
              <div
                key={inv.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 gap-2 sm:gap-4 hover:bg-surface-elevated/30 transition-colors"
              >
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-text-primary break-all">
                      {inv.email}
                    </span>
                    <Badge
                      variant={roleBadgeVariants[inv.role] || 'neutral'}
                      className="text-[9px] font-semibold uppercase tracking-wider"
                    >
                      {inv.role}
                    </Badge>
                    <Badge
                      variant={statusBadgeVariants[inv.status] || 'neutral'}
                      className="text-[9px] font-semibold uppercase tracking-wider"
                    >
                      {inv.status}
                    </Badge>
                  </div>
                  <span className="text-[11px] text-text-muted mt-0.5">
                    {inv.inviter?.displayName
                      ? `Invited by ${inv.inviter.displayName}`
                      : 'Invited by workspace administrator'}
                    {expiresFormatted ? ` • Expires ${expiresFormatted}` : ''}
                  </span>
                </div>

                {mayRevoke && (
                  <div className="self-end sm:self-auto shrink-0">
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      icon={XCircle}
                      isLoading={revokingId === inv.id}
                      disabled={revokingId === inv.id}
                      onClick={() => handleRevoke(inv.id)}
                      className="text-xs py-1"
                    >
                      Revoke
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default WorkspaceInvitationList;
