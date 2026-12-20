import { getPrismaClient } from '../../database/prisma.js';

export class NotificationRepository {
  constructor(prisma = getPrismaClient()) {
    this.prisma = prisma;
  }

  async createNotification(
    { recipientId, workspaceId, type, title, payload = {} },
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
    { unreadOnly = false, limit = 50 } = {},
    tx = this.prisma
  ) {
    return tx.notification.findMany({
      where: {
        recipientId,
        ...(unreadOnly ? { readAt: null } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async markAsRead(id, recipientId, tx = this.prisma) {
    return tx.notification.updateMany({
      where: {
        id,
        recipientId,
        readAt: null,
      },
      data: {
        readAt: new Date(),
      },
    });
  }

  async markAllAsRead(recipientId, tx = this.prisma) {
    return tx.notification.updateMany({
      where: {
        recipientId,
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
