import { getPrismaClient } from '../../database/prisma.js';

export class CommentRepository {
  constructor(prisma = getPrismaClient()) {
    this.prisma = prisma;
  }

  async addComment({ workspaceId, taskId, authorId, content }, tx = this.prisma) {
    return tx.taskComment.create({
      data: {
        workspaceId,
        taskId,
        authorId,
        content,
      },
      include: {
        author: {
          select: {
            id: true,
            displayName: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  async listComments(taskId, tx = this.prisma) {
    return tx.taskComment.findMany({
      where: { taskId },
      include: {
        author: {
          select: {
            id: true,
            displayName: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async recordActivity(
    { workspaceId, taskId, actorId, eventType, metadata = {} },
    tx = this.prisma
  ) {
    return tx.taskActivity.create({
      data: {
        workspaceId,
        taskId,
        actorId,
        eventType,
        metadata,
      },
    });
  }

  async listActivities(taskId, tx = this.prisma) {
    return tx.taskActivity.findMany({
      where: { taskId },
      orderBy: { createdAt: 'desc' },
    });
  }
}

export const commentRepository = new CommentRepository();
export default commentRepository;
