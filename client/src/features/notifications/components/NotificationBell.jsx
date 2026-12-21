import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, CircleDot } from 'lucide-react';
import { notificationApi } from '../api/notificationApi.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { useAuth } from '../../auth/hooks/useAuth.js';
import { getSocket } from '../../../lib/realtime/socketClient.js';

const formatRelative = iso => {
  if (!iso) return '';
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

export const NotificationBell = () => {
  const { activeWorkspaceId } = useWorkspace();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const containerRef = useRef(null);

  const loadNotifications = useCallback(async () => {
    if (!isAuthenticated || !activeWorkspaceId) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    setIsLoading(true);
    try {
      const data = await notificationApi.listNotifications(activeWorkspaceId, {
        limit: 20,
      });
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // Keep UI quiet on transient notification fetch failure
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated, activeWorkspaceId]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  // Live notification push via Socket.IO
  useEffect(() => {
    if (!isAuthenticated || !activeWorkspaceId) return;
    const socket = getSocket();
    if (!socket) return;

    const handleNew = payload => {
      const n = payload?.notification;
      if (!n) return;
      if (n.workspaceId && n.workspaceId !== activeWorkspaceId) return;
      setNotifications(prev =>
        [n, ...prev.filter(item => item.id !== n.id)].slice(0, 30)
      );
      setUnreadCount(c => c + 1);
    };

    socket.on('notification:created', handleNew);
    return () => {
      socket.off('notification:created', handleNew);
    };
  }, [isAuthenticated, activeWorkspaceId]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleClick = e => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKey = e => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  const handleOpenItem = async item => {
    if (!item.readAt && activeWorkspaceId) {
      try {
        const res = await notificationApi.markAsRead(activeWorkspaceId, item.id);
        setNotifications(prev =>
          prev.map(n =>
            n.id === item.id
              ? { ...n, readAt: res.notification?.readAt || new Date().toISOString() }
              : n
          )
        );
        setUnreadCount(res.unreadCount ?? Math.max(0, unreadCount - 1));
      } catch {
        // Proceed with navigation
      }
    }
    setIsOpen(false);
    const p = item.payload || {};
    if (p.projectId && p.taskId) {
      navigate(`/projects/${p.projectId}?tab=TASKS&taskId=${p.taskId}`);
    } else if (p.projectId) {
      navigate(`/projects/${p.projectId}`);
    }
  };

  const handleMarkAllRead = async () => {
    if (!activeWorkspaceId || unreadCount === 0) return;
    try {
      await notificationApi.markAllAsRead(activeWorkspaceId);
      const nowIso = new Date().toISOString();
      setNotifications(prev => prev.map(n => ({ ...n, readAt: n.readAt || nowIso })));
      setUnreadCount(0);
    } catch {
      // Ignore error
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => {
          const next = !isOpen;
          setIsOpen(next);
          if (next) loadNotifications();
        }}
        className="relative p-2 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        aria-label={
          unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'
        }
        aria-expanded={isOpen}
        aria-haspopup="true"
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-accent text-white text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="region"
          aria-label="Workspace Notifications"
          className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-border-subtle bg-surface shadow-2xl z-50 overflow-hidden"
        >
          <div className="px-3.5 py-2.5 border-b border-border-subtle flex items-center justify-between">
            <h2 className="text-xs font-semibold text-text-primary">Notifications</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 text-[11px] text-accent-light hover:text-accent transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-border-subtle/60">
            {isLoading && notifications.length === 0 ? (
              <div className="p-4 text-xs text-text-muted text-center">Loading...</div>
            ) : notifications.length === 0 ? (
              <div className="p-6 text-xs text-text-muted text-center">
                You&apos;re all caught up.
              </div>
            ) : (
              notifications.map(item => {
                const isUnread = !item.readAt;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleOpenItem(item)}
                    className={`w-full text-left px-3.5 py-3 hover:bg-surface-elevated/60 transition-colors flex items-start gap-2.5 ${
                      isUnread ? 'bg-accent/5' : ''
                    }`}
                  >
                    <CircleDot
                      className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                        isUnread ? 'text-accent' : 'text-text-muted/30'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs leading-snug ${
                          isUnread ? 'text-text-primary font-medium' : 'text-text-muted'
                        }`}
                      >
                        {item.title}
                      </p>
                      <span className="text-[10px] text-text-muted mt-0.5 block">
                        {formatRelative(item.createdAt)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
