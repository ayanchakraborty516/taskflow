import { getPrismaClient } from '../../database/prisma.js';

const MAX_LIMIT = 50;

export class NotificationRepository {
  constructor(prisma = getPrismaClient()) {
    this.prisma = prisma;
  }

  async createNotification(
    { recipientId, workspaceId = null, type, title, payload = {} },
    tx = this.prisma
  ) {
    return tx.notification.create({
      data: {
        recipientId,
        workspaceId,
        type,
        title,
        payload,
      },
    });
  }

  async listNotifications(
    recipientId,
    { workspaceId = null, unreadOnly = false, limit = 30 } = {},
    tx = this.prisma
  ) {
    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), MAX_LIMIT);
    return tx.notification.findMany({
      where: {
        recipientId,
        ...(workspaceId ? { workspaceId } : {}),
        ...(unreadOnly ? { readAt: null } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: safeLimit,
    });
  }

  async countUnread(recipientId, workspaceId = null, tx = this.prisma) {
    return tx.notification.count({
      where: {
        recipientId,
        ...(workspaceId ? { workspaceId } : {}),
        readAt: null,
      },
    });
  }

  async findById(id, recipientId, workspaceId = null, tx = this.prisma) {
    return tx.notification.findFirst({
      where: {
        id,
        recipientId,
        ...(workspaceId ? { workspaceId } : {}),
      },
    });
  }

  async markAsRead(id, recipientId, workspaceId = null, tx = this.prisma) {
    return tx.notification.updateMany({
      where: {
        id,
        recipientId,
        ...(workspaceId ? { workspaceId } : {}),
        readAt: null,
      },
      data: {
        readAt: new Date(),
      },
    });
  }

  async markAllAsRead(recipientId, workspaceId = null, tx = this.prisma) {
    return tx.notification.updateMany({
      where: {
        recipientId,
        ...(workspaceId ? { workspaceId } : {}),
        readAt: null,
      },
      data: {
        readAt: new Date(),
      },
    });
  }
}

export const notificationRepository = new NotificationRepository();
export default notificationRepository;
