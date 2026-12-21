import React, { useState, useEffect, useContext } from 'react';
import { X, ArrowRightLeft, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { useWorkspace } from '../hooks/useWorkspace.js';
import { AuthContext } from '../../../app/providers/AuthProvider.jsx';
import { ApiError } from '../../../lib/api/apiError.js';

export const TransferOwnershipDialog = ({
  isOpen,
  onClose,
  onSuccess,
  members = [],
  workspaceId: propWorkspaceId,
  workspaceName: propWorkspaceName,
}) => {
  const { activeWorkspaceId, activeWorkspace, transferOwnership } = useWorkspace();
  const auth = useContext(AuthContext);
  const user = auth?.user;
  const workspaceId = propWorkspaceId || activeWorkspaceId;
  const workspaceName = propWorkspaceName || activeWorkspace?.name || 'this workspace';

  const [targetUserId, setTargetUserId] = useState('');
  const [demoteToRole, setDemoteToRole] = useState('ADMIN');
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Filter members: must be a different user, active, and not already OWNER
  const eligibleMembers = members.filter(
    m =>
      m.role !== 'OWNER' &&
      (!user?.id || m.userId !== user.id) &&
      m.isActive !== false &&
      m.user?.isActive !== false
  );

  useEffect(() => {
    if (isOpen) {
      setTargetUserId(eligibleMembers[0]?.userId || '');
      setDemoteToRole('ADMIN');
      setIsConfirmed(false);
      setError(null);
      setIsSubmitting(false);
    }
  }, [isOpen, members]);

  useEffect(() => {
    const handleKeyDown = e => {
      if (e.key === 'Escape' && isOpen && !isSubmitting) {
        onClose();
      }
    };

    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const targetMember = members.find(m => m.userId === targetUserId);

  const handleSubmit = async e => {
    e.preventDefault();
    if (!targetUserId || !isConfirmed) return;

    setIsSubmitting(true);
    setError(null);

    try {
      const result = await transferOwnership(workspaceId, {
        targetUserId,
        demoteToRole,
      });

      if (onSuccess) {
        onSuccess(result);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      if (apiErr.code === 'CANNOT_TRANSFER_TO_SELF') {
        setError('Cannot transfer ownership to yourself.');
      } else if (apiErr.code === 'TARGET_USER_INACTIVE') {
        setError('The selected member account is inactive.');
      } else {
        setError(apiErr.message || 'Failed to transfer workspace ownership.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="transfer-ownership-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity"
        onClick={() => {
          if (!isSubmitting) onClose();
        }}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-md bg-surface border border-border-subtle rounded-xl shadow-2xl p-6 z-10 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-red-950/40 border border-red-800/60 flex items-center justify-center text-red-400">
              <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="transfer-ownership-dialog-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Transfer Ownership
              </h2>
              <p className="text-xs text-text-muted">
                Transfer primary control of {workspaceName}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-300"
          >
            {error}
          </div>
        )}

        <div className="p-3 rounded-lg bg-amber-950/30 border border-amber-800/40 text-amber-300 flex items-start gap-2.5 text-xs leading-relaxed">
          <AlertTriangle
            className="w-4 h-4 shrink-0 text-amber-400 mt-0.5"
            aria-hidden="true"
          />
          <span>
            <strong>Warning:</strong> Transferring ownership is permanent. The chosen
            member will become the <strong>OWNER</strong>, and your role will immediately
            be changed to <strong>{demoteToRole}</strong>.
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="transfer-target"
              className="text-xs font-medium text-text-primary"
            >
              Select New Owner <span className="text-accent">*</span>
            </label>
            {eligibleMembers.length === 0 ? (
              <div className="p-3 rounded-lg bg-surface-elevated/40 border border-border-subtle text-xs text-text-muted">
                No eligible members available to transfer ownership to. Invite and add
                team members first.
              </div>
            ) : (
              <select
                id="transfer-target"
                name="targetUserId"
                value={targetUserId}
                onChange={e => setTargetUserId(e.target.value)}
                disabled={isSubmitting}
                className="w-full bg-surface-elevated text-text-primary text-sm rounded-lg border border-border-subtle py-2 px-3 focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
              >
                {eligibleMembers.map(m => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName ? `${m.displayName} (${m.email})` : m.email} — {m.role}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="demote-role"
              className="text-xs font-medium text-text-primary"
            >
              Your New Role After Transfer <span className="text-accent">*</span>
            </label>
            <select
              id="demote-role"
              name="demoteToRole"
              value={demoteToRole}
              onChange={e => setDemoteToRole(e.target.value)}
              disabled={isSubmitting}
              className="w-full bg-surface-elevated text-text-primary text-sm rounded-lg border border-border-subtle py-2 px-3 focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
            >
              <option value="ADMIN">Admin (can manage members & projects)</option>
              <option value="MEMBER">Member (standard project collaborator)</option>
              <option value="VIEWER">Viewer (read-only project observer)</option>
            </select>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-lg bg-surface-elevated/40 border border-border-subtle cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isConfirmed}
              onChange={e => setIsConfirmed(e.target.checked)}
              disabled={isSubmitting || eligibleMembers.length === 0}
              className="mt-0.5 text-accent focus:ring-accent rounded border-border-subtle"
            />
            <span className="text-xs text-text-muted">
              I understand that I am transferring ownership to{' '}
              <strong className="text-text-primary">
                {targetMember?.displayName ||
                  targetMember?.email ||
                  'the selected member'}
              </strong>{' '}
              and will immediately forfeit Owner privileges.
            </span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-border-subtle">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              icon={ArrowRightLeft}
              isLoading={isSubmitting}
              disabled={
                isSubmitting ||
                !targetUserId ||
                !isConfirmed ||
                eligibleMembers.length === 0
              }
            >
              Transfer Ownership
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default TransferOwnershipDialog;
