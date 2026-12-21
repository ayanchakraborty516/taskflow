import taskService from './task.service.js';
import notificationService from '../notifications/notification.service.js';
import { emitProjectEvent } from '../../realtime/socket.js';
import { getPrismaClient } from '../../database/prisma.js';

/**
 * TaskFlow 2.0 — Task Controller
 * Express 5 request orchestration and standard response envelope formatting.
 */

export const createTask = async (req, res, next) => {
  try {
    const { workspaceId, projectId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const task = await taskService.createTask({
      workspaceId,
      projectId,
      userId,
      workspaceRole,
      data: req.body,
    });

    emitProjectEvent(projectId, 'task:created', { task });

    res.status(201).json({
      success: true,
      data: task,
    });
  } catch (err) {
    next(err);
  }
};

export const listTasks = async (req, res, next) => {
  try {
    const { workspaceId, projectId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const result = await taskService.listTasks({
      workspaceId,
      projectId,
      userId,
      workspaceRole,
      query: req.validatedQuery || req.query,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const getTask = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const task = await taskService.getTask({
      workspaceId,
      projectId,
      taskId,
      userId,
      workspaceRole,
    });

    res.status(200).json({
      success: true,
      data: task,
    });
  } catch (err) {
    next(err);
  }
};

export const updateTask = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const task = await taskService.updateTask({
      workspaceId,
      projectId,
      taskId,
      userId,
      workspaceRole,
      data: req.body,
    });

    emitProjectEvent(projectId, 'task:updated', { task });

    res.status(200).json({
      success: true,
      data: task,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteTask = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;

    const result = await taskService.deleteTask({
      workspaceId,
      projectId,
      taskId,
      userId,
    });

    emitProjectEvent(projectId, 'task:deleted', { taskId, key: result.key });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const listTaskAssignees = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const assignees = await taskService.listTaskAssignees({
      workspaceId,
      projectId,
      taskId,
      userId,
      workspaceRole,
    });

    res.status(200).json({
      success: true,
      data: assignees,
    });
  } catch (err) {
    next(err);
  }
};

export const assignTaskUser = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const actorId = req.user.id;
    const workspaceRole = req.workspaceMember.role;
    const { userId: targetUserId } = req.body;

    const assignee = await taskService.assignTaskUser({
      workspaceId,
      projectId,
      taskId,
      actorId,
      workspaceRole,
      targetUserId,
    });

    emitProjectEvent(projectId, 'assignee:updated', {
      taskId,
      action: 'assigned',
      assignee,
    });

    const prisma = getPrismaClient();
    try {
      const t = await prisma.task.findFirst({
        where: { workspaceId, projectId, id: taskId },
        select: { key: true, title: true },
      });
      if (t) {
        await notificationService.createNotificationSafe({
          recipientId: targetUserId,
          actorId,
          workspaceId,
          type: 'TASK_ASSIGNED',
          title: `You were assigned to ${t.key}: ${t.title}`,
          payload: { workspaceId, projectId, taskId, taskKey: t.key },
        });
      }
    } catch {
      // Best-effort post-commit notification must not fail assignment
    }

    res.status(201).json({
      success: true,
      data: assignee,
    });
  } catch (err) {
    next(err);
  }
};

export const unassignTaskUser = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId, userId: targetUserId } = req.params;
    const actorId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const result = await taskService.unassignTaskUser({
      workspaceId,
      projectId,
      taskId,
      actorId,
      workspaceRole,
      targetUserId,
    });

    emitProjectEvent(projectId, 'assignee:updated', {
      taskId,
      action: 'unassigned',
      userId: targetUserId,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const listSubtasks = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const subtasks = await taskService.listSubtasks({
      workspaceId,
      projectId,
      taskId,
      userId,
      workspaceRole,
    });

    res.status(200).json({
      success: true,
      data: subtasks,
    });
  } catch (err) {
    next(err);
  }
};

export const createSubtask = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const subtask = await taskService.createSubtask({
      workspaceId,
      projectId,
      taskId,
      userId,
      workspaceRole,
      data: req.body,
    });

    emitProjectEvent(projectId, 'subtask:updated', {
      taskId,
      action: 'created',
      subtask,
    });

    res.status(201).json({
      success: true,
      data: subtask,
    });
  } catch (err) {
    next(err);
  }
};

export const updateSubtask = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId, subtaskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const subtask = await taskService.updateSubtask({
      workspaceId,
      projectId,
      taskId,
      subtaskId,
      userId,
      workspaceRole,
      data: req.body,
    });

    emitProjectEvent(projectId, 'subtask:updated', {
      taskId,
      action: 'updated',
      subtask,
    });

    res.status(200).json({
      success: true,
      data: subtask,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteSubtask = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId, subtaskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const result = await taskService.deleteSubtask({
      workspaceId,
      projectId,
      taskId,
      subtaskId,
      userId,
      workspaceRole,
    });

    emitProjectEvent(projectId, 'subtask:updated', {
      taskId,
      action: 'deleted',
      subtaskId,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const listComments = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const result = await taskService.listComments({
      workspaceId,
      projectId,
      taskId,
      userId,
      workspaceRole,
      query: req.validatedQuery || req.query,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const createComment = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const comment = await taskService.createComment({
      workspaceId,
      projectId,
      taskId,
      userId,
      workspaceRole,
      data: req.body,
    });

    emitProjectEvent(projectId, 'comment:updated', {
      taskId,
      action: 'created',
      comment,
    });

    const prisma = getPrismaClient();
    try {
      const t = await prisma.task.findFirst({
        where: { workspaceId, projectId, id: taskId },
        select: {
          key: true,
          title: true,
          reporterId: true,
          assignees: { select: { userId: true } },
        },
      });
      if (t) {
        const recipients = [t.reporterId, ...t.assignees.map(a => a.userId)];
        await notificationService.notifyManySafe({
          recipientIds: recipients,
          actorId: userId,
          workspaceId,
          type: 'TASK_COMMENT',
          title: `New comment on ${t.key}: ${t.title}`,
          payload: {
            workspaceId,
            projectId,
            taskId,
            taskKey: t.key,
            commentId: comment.id,
          },
        });
      }
    } catch {
      // Best-effort post-commit notification must not fail comment creation
    }

    res.status(201).json({
      success: true,
      data: comment,
    });
  } catch (err) {
    next(err);
  }
};

export const updateComment = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId, commentId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const comment = await taskService.updateComment({
      workspaceId,
      projectId,
      taskId,
      commentId,
      userId,
      workspaceRole,
      data: req.body,
    });

    emitProjectEvent(projectId, 'comment:updated', {
      taskId,
      action: 'updated',
      comment,
    });

    res.status(200).json({
      success: true,
      data: comment,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteComment = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId, commentId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const result = await taskService.deleteComment({
      workspaceId,
      projectId,
      taskId,
      commentId,
      userId,
      workspaceRole,
    });

    emitProjectEvent(projectId, 'comment:updated', {
      taskId,
      action: 'deleted',
      commentId,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const listTaskActivities = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const result = await taskService.listTaskActivities({
      workspaceId,
      projectId,
      taskId,
      userId,
      workspaceRole,
      query: req.validatedQuery || req.query,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const reorderTask = async (req, res, next) => {
  try {
    const { workspaceId, projectId, taskId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const task = await taskService.reorderTask({
      workspaceId,
      projectId,
      taskId,
      userId,
      workspaceRole,
      data: req.body,
    });

    emitProjectEvent(projectId, 'task:reordered', { task });

    res.status(200).json({
      success: true,
      data: task,
    });
  } catch (err) {
    next(err);
  }
};

export default {
  createTask,
  listTasks,
  getTask,
  updateTask,
  deleteTask,
  listTaskAssignees,
  assignTaskUser,
  unassignTaskUser,
  listSubtasks,
  createSubtask,
  updateSubtask,
  deleteSubtask,
  listComments,
  createComment,
  updateComment,
  deleteComment,
  listTaskActivities,
  reorderTask,
};
