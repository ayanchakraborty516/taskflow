import notificationRepository from './notification.repository.js';
import AppError from '../../utils/AppError.js';
import logger from '../../config/logger.js';
import { emitUserEvent } from '../../realtime/socket.js';

export const toNotificationDTO = notification => {
  if (!notification) return null;
  return {
    id: notification.id,
    workspaceId: notification.workspaceId || null,
    type: notification.type,
    title: notification.title,
    payload:
      notification.payload && typeof notification.payload === 'object'
        ? notification.payload
        : {},
    readAt:
      notification.readAt instanceof Date
        ? notification.readAt.toISOString()
        : notification.readAt || null,
    createdAt:
      notification.createdAt instanceof Date
        ? notification.createdAt.toISOString()
        : notification.createdAt,
  };
};

export class NotificationService {
  constructor(repo = notificationRepository) {
    this.repo = repo;
  }

  /**
   * Best-effort notification creation that never breaks caller workflows.
   * Automatically skips notifying a user about their own action.
   */
  async createNotificationSafe({
    recipientId,
    actorId = null,
    workspaceId = null,
    type,
    title,
    payload = {},
  }) {
    if (!recipientId || (actorId && recipientId === actorId)) {
      return null;
    }

    try {
      const created = await this.repo.createNotification({
        recipientId,
        workspaceId,
        type,
        title: String(title).slice(0, 200),
        payload,
      });
      const dto = toNotificationDTO(created);
      emitUserEvent(recipientId, 'notification:created', { notification: dto });
      return dto;
    } catch (err) {
      logger.warn({ err: err.message, type }, 'Failed to persist notification');
      return null;
    }
  }

  async notifyManySafe({ recipientIds, actorId, workspaceId, type, title, payload }) {
    const unique = [...new Set((recipientIds || []).filter(id => id && id !== actorId))];
    await Promise.all(
      unique.map(recipientId =>
        this.createNotificationSafe({
          recipientId,
          actorId,
          workspaceId,
          type,
          title,
          payload,
        })
      )
    );
  }

  async listNotifications({ userId, workspaceId, unreadOnly = false, limit = 30 }) {
    const [items, unreadCount] = await Promise.all([
      this.repo.listNotifications(userId, { workspaceId, unreadOnly, limit }),
      this.repo.countUnread(userId, workspaceId),
    ]);

    return {
      notifications: items.map(toNotificationDTO),
      unreadCount,
    };
  }

  async markAsRead({ userId, workspaceId, notificationId }) {
    const existing = await this.repo.findById(notificationId, userId, workspaceId);
    if (!existing) {
      throw AppError.notFound('Notification not found.', 'NOTIFICATION_NOT_FOUND');
    }

    if (!existing.readAt) {
      await this.repo.markAsRead(notificationId, userId, workspaceId);
    }

    const updated = await this.repo.findById(notificationId, userId, workspaceId);
    const unreadCount = await this.repo.countUnread(userId, workspaceId);
    return {
      notification: toNotificationDTO(updated),
      unreadCount,
    };
  }

  async markAllAsRead({ userId, workspaceId }) {
    const result = await this.repo.markAllAsRead(userId, workspaceId);
    return {
      markedCount: result.count,
      unreadCount: 0,
    };
  }
}

export const notificationService = new NotificationService();
export default notificationService;
