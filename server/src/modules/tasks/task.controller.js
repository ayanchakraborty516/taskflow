import taskService from './task.service.js';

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

    res.status(200).json({
      success: true,
      data: task,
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
