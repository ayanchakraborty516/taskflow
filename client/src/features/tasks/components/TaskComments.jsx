import React, { useState } from 'react';
import { Send, Edit2, Trash2, Clock, Check, X, AlertCircle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { canEditComment, canDeleteComment } from '../utils/taskPolicy.js';

export const TaskComments = ({
  comments = [],
  currentUserId,
  workspaceRole,
  projectMemberRole,
  onAddComment,
  onEditComment,
  onDeleteComment,
  canComment = true,
  isProjectActive = true,
}) => {
  const [content, setContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editContent, setEditContent] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [actionError, setActionError] = useState(null);

  const handlePost = async e => {
    e.preventDefault();
    if (!content.trim()) return;

    setIsSubmitting(true);
    setActionError(null);
    try {
      await onAddComment?.(content.trim());
      setContent('');
    } catch (err) {
      setActionError(err?.message || 'Failed to post comment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveEdit = async commentId => {
    if (!editContent.trim()) {
      setEditingCommentId(null);
      return;
    }
    setIsSavingEdit(true);
    setActionError(null);
    try {
      await onEditComment?.(commentId, editContent.trim());
      setEditingCommentId(null);
    } catch (err) {
      setActionError(err?.message || 'Failed to update comment.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDelete = async commentId => {
    setActionError(null);
    try {
      await onDeleteComment?.(commentId);
    } catch (err) {
      setActionError(err?.message || 'Failed to delete comment.');
    }
  };

  return (
    <div className="space-y-4">
      {actionError && (
        <div
          role="alert"
          className="p-2.5 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-400 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Existing Comments List */}
      <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
        {comments.map(comment => {
          const author = comment.author || {};
          const isAuthor = comment.authorId === currentUserId;
          const isEditing = editingCommentId === comment.id;

          const isEditable =
            isAuthor &&
            canEditComment({
              authorId: comment.authorId,
              userId: currentUserId,
              createdAt: comment.createdAt,
            });

          const isDeletable = canDeleteComment({
            workspaceRole,
            projectMemberRole,
            authorId: comment.authorId,
            userId: currentUserId,
          });

          const formattedTime = comment.createdAt
            ? new Date(comment.createdAt).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : '';

          return (
            <div
              key={comment.id}
              data-testid={`task-comment-${comment.id}`}
              className="p-3 rounded-xl bg-surface-elevated/40 border border-border-subtle/70 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded-full bg-accent/20 text-accent-light flex items-center justify-center text-[10px] font-bold">
                    {author.displayName ? author.displayName[0].toUpperCase() : 'U'}
                  </div>
                  <span className="font-semibold text-text-primary">
                    {author.displayName || 'Team Member'}
                  </span>
                  <span className="text-[10px] text-text-muted flex items-center gap-1">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    {formattedTime}
                  </span>
                </div>

                {/* Edit / Delete actions */}
                {isProjectActive && (
                  <div className="flex items-center gap-1">
                    {isEditable && !isEditing && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionError(null);
                          setEditingCommentId(comment.id);
                          setEditContent(comment.content);
                        }}
                        className="text-text-muted hover:text-text-primary p-1 rounded transition-colors"
                        title="Edit comment (within 15 minutes)"
                        aria-label="Edit comment (within 15 minutes)"
                      >
                        <Edit2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                    {isDeletable && !isEditing && (
                      <button
                        type="button"
                        onClick={() => handleDelete(comment.id)}
                        className="text-text-muted hover:text-red-400 p-1 rounded transition-colors"
                        title="Delete comment"
                        aria-label="Delete comment"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Comment Content / Edit Textarea */}
              {isEditing ? (
                <div className="space-y-2">
                  <textarea
                    rows={2}
                    value={editContent}
                    onChange={e => setEditContent(e.target.value)}
                    disabled={isSavingEdit}
                    maxLength={5000}
                    aria-label="Edit comment text"
                    className="w-full px-2.5 py-1.5 bg-surface border border-accent rounded-lg text-xs text-text-primary focus:outline-none resize-none disabled:opacity-50"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={isSavingEdit}
                      onClick={() => {
                        setActionError(null);
                        setEditingCommentId(null);
                      }}
                      className="px-2 py-1 text-[11px] rounded bg-surface border border-border-subtle text-text-muted hover:text-text-primary disabled:opacity-50"
                    >
                      <X className="w-3 h-3 inline mr-1" aria-hidden="true" /> Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!editContent.trim() || isSavingEdit}
                      onClick={() => handleSaveEdit(comment.id)}
                      className="px-2 py-1 text-[11px] rounded bg-accent text-white hover:bg-accent-hover disabled:opacity-50"
                    >
                      <Check className="w-3 h-3 inline mr-1" aria-hidden="true" /> Save
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-text-primary/90 whitespace-pre-wrap leading-relaxed">
                  {comment.content}
                </p>
              )}
            </div>
          );
        })}

        {comments.length === 0 && (
          <p className="text-xs text-text-muted text-center py-4 italic">
            No comments yet. Start the conversation!
          </p>
        )}
      </div>

      {/* New Comment Box */}
      {canComment && isProjectActive && (
        <form
          onSubmit={handlePost}
          className="space-y-2 pt-2 border-t border-border-subtle"
        >
          <textarea
            rows={2}
            value={content}
            onChange={e => setContent(e.target.value)}
            placeholder="Write a comment..."
            disabled={isSubmitting}
            maxLength={5000}
            className="w-full px-3 py-2 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent resize-none disabled:opacity-50"
          />
          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!content.trim() || isSubmitting}
              isLoading={isSubmitting}
              icon={Send}
            >
              Post Comment
            </Button>
          </div>
        </form>
      )}
    </div>
  );
};

export default TaskComments;
