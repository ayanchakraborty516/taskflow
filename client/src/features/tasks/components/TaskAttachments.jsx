import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Paperclip, Upload, Download, Trash2, AlertCircle, FileText } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { taskApi } from '../api/taskApi.js';
import { getSocket } from '../../../lib/realtime/socketClient.js';

const formatFileSize = bytes => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const TaskAttachments = ({
  workspaceId,
  projectId,
  taskId,
  currentUserId,
  canUpload = false,
  canDeleteAny = false,
  isProjectActive = true,
  onChanged,
}) => {
  const [attachments, setAttachments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState(null);
  const fileInputRef = useRef(null);
  const activeRequest = useRef(null);
  const mutationControllersRef = useRef(new Set());

  const runAbortable = useCallback(async fn => {
    const controller = new AbortController();
    mutationControllersRef.current.add(controller);
    try {
      return await fn(controller);
    } finally {
      mutationControllersRef.current.delete(controller);
    }
  }, []);

  const loadAttachments = useCallback(async () => {
    if (!workspaceId || !projectId || !taskId) return;
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setIsLoading(true);
    setError(null);
    try {
      const items = await taskApi.listAttachments(workspaceId, projectId, taskId, {
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setAttachments(items);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err?.message || 'Failed to load attachments.');
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }, [workspaceId, projectId, taskId]);

  useEffect(() => {
    const mutationControllers = mutationControllersRef.current;
    loadAttachments();
    const socket = getSocket();
    const onUpdate = payload => {
      if (
        payload?.taskId === taskId &&
        (!payload.projectId || payload.projectId === projectId) &&
        (!payload.workspaceId || payload.workspaceId === workspaceId)
      ) {
        loadAttachments();
      }
    };
    socket?.on('attachment:updated', onUpdate);
    return () => {
      activeRequest.current?.abort();
      for (const controller of mutationControllers) {
        controller.abort();
      }
      mutationControllers.clear();
      socket?.off('attachment:updated', onUpdate);
    };
  }, [loadAttachments, workspaceId, projectId, taskId]);

  const handleFileChange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (file.size > 5 * 1024 * 1024) {
      setError('File exceeds the 5 MB limit.');
      return;
    }

    setIsUploading(true);
    setError(null);
    await runAbortable(async controller => {
      try {
        const uploaded = await taskApi.uploadAttachment(
          workspaceId,
          projectId,
          taskId,
          file,
          { signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        setAttachments(prev =>
          prev.some(item => item.id === uploaded.id) ? prev : [uploaded, ...prev]
        );
        onChanged?.();
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err?.message || 'Failed to upload file.');
      } finally {
        if (!controller.signal.aborted) setIsUploading(false);
      }
    });
  };

  const handleDownload = async attachment => {
    setError(null);
    await runAbortable(async controller => {
      try {
        const blob = await taskApi.downloadAttachment(
          workspaceId,
          projectId,
          taskId,
          attachment.id,
          { signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = attachment.fileName || 'attachment';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err?.message || 'Failed to download file.');
      }
    });
  };

  const handleDelete = async attachmentId => {
    setError(null);
    await runAbortable(async controller => {
      try {
        await taskApi.deleteAttachment(workspaceId, projectId, taskId, attachmentId, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setAttachments(prev => prev.filter(a => a.id !== attachmentId));
        onChanged?.();
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err?.message || 'Failed to delete attachment.');
      }
    });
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

      {canUpload && isProjectActive && (
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-dashed border-border-subtle bg-surface-elevated/30">
          <div className="text-[11px] text-text-muted">
            PNG, JPG, WebP, GIF, PDF, TXT, CSV, MD, JSON, ZIP, DOCX, XLSX (max 5 MB)
          </div>
          <input
            ref={fileInputRef}
            type="file"
            className="sr-only"
            aria-label="Upload attachment file"
            onChange={handleFileChange}
            accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.csv,.md,.json,.zip,.docx,.xlsx"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={Upload}
            isLoading={isUploading}
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
          >
            Upload
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="text-xs text-text-muted py-2">Loading attachments...</div>
      ) : attachments.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-6 text-center text-text-muted text-xs gap-1.5">
          <Paperclip className="w-4 h-4 opacity-60" aria-hidden="true" />
          <span>No attachments on this task yet.</span>
        </div>
      ) : (
        <div className="space-y-1.5">
          {attachments.map(att => {
            const canDelete =
              isProjectActive && (canDeleteAny || att.uploaderId === currentUserId);
            return (
              <div
                key={att.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-surface-elevated/40 border border-border-subtle text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText
                    className="w-4 h-4 text-accent-light shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-text-primary truncate font-medium">
                      {att.fileName}
                    </p>
                    <p className="text-[11px] text-text-muted">
                      {formatFileSize(att.fileSize)}
                      {att.uploader?.displayName ? ` · ${att.uploader.displayName}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownload(att)}
                    aria-label={`Download ${att.fileName}`}
                    className="p-1.5 rounded text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDelete(att.id)}
                      aria-label={`Delete ${att.fileName}`}
                      className="p-1.5 rounded text-text-muted hover:text-red-400 hover:bg-red-950/30 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default TaskAttachments;
