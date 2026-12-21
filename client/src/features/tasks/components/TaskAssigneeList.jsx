import React, { useState } from 'react';
import { UserPlus, UserX, AlertCircle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';

export const TaskAssigneeList = ({
  assignees = [],
  projectMembers = [],
  onAssignUser,
  onUnassignUser,
  canManage = false,
  isProjectActive = true,
}) => {
  const [selectedUserId, setSelectedUserId] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [error, setError] = useState(null);

  const assignedIds = new Set(assignees.map(a => a.userId));
  const eligibleCandidates = (projectMembers || []).filter(
    m => !assignedIds.has(m.userId)
  );

  const handleAssign = async () => {
    if (!selectedUserId) return;
    setIsAdding(true);
    setError(null);
    try {
      await onAssignUser?.(selectedUserId);
      setSelectedUserId('');
    } catch (err) {
      setError(err?.message || 'Failed to assign member.');
    } finally {
      setIsAdding(false);
    }
  };

  const handleUnassign = async userId => {
    setError(null);
    try {
      await onUnassignUser?.(userId);
    } catch (err) {
      setError(err?.message || 'Failed to remove assignee.');
    }
  };

  return (
    <div className="space-y-3">
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-red-950/40 border border-red-800/50 text-red-300 text-[11px]"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Current Assignees */}
      <div className="flex flex-wrap items-center gap-2">
        {assignees.map(assignee => (
          <div
            key={assignee.userId}
            data-testid={`task-assignee-${assignee.userId}`}
            className="inline-flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-full bg-surface-elevated border border-border-subtle text-xs"
          >
            <div className="w-5 h-5 rounded-full bg-accent/20 text-accent-light flex items-center justify-center text-[10px] font-bold">
              {assignee.displayName ? assignee.displayName[0].toUpperCase() : 'U'}
            </div>
            <span className="text-text-primary text-[11px] font-medium">
              {assignee.displayName || assignee.email}
            </span>
            {canManage && isProjectActive && (
              <button
                type="button"
                onClick={() => handleUnassign(assignee.userId)}
                className="text-text-muted hover:text-red-400 p-0.5 rounded transition-colors"
                title={`Remove ${assignee.displayName || 'user'}`}
                aria-label={`Remove ${assignee.displayName || 'user'}`}
              >
                <UserX className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
        ))}

        {assignees.length === 0 && (
          <span className="text-xs text-text-muted italic">No assignees yet</span>
        )}
      </div>

      {/* Add Assignee Picker */}
      {canManage && isProjectActive && eligibleCandidates.length > 0 && (
        <div className="flex items-center gap-2 pt-1">
          <select
            value={selectedUserId}
            onChange={e => setSelectedUserId(e.target.value)}
            disabled={isAdding}
            aria-label="Select member to assign"
            className="px-2.5 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent"
          >
            <option value="">Assign a member...</option>
            {eligibleCandidates.map(m => (
              <option key={m.userId} value={m.userId}>
                {m.user?.displayName || m.displayName || m.user?.email || m.email} (
                {m.role})
              </option>
            ))}
          </select>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleAssign}
            disabled={!selectedUserId || isAdding}
            isLoading={isAdding}
            icon={UserPlus}
          >
            Assign
          </Button>
        </div>
      )}
    </div>
  );
};

export default TaskAssigneeList;
