import projectService from './project.service.js';
import notificationService from '../notifications/notification.service.js';
import { emitWorkspaceEvent, emitProjectEvent } from '../../realtime/socket.js';
import { getPrismaClient } from '../../database/prisma.js';

/**
 * TaskFlow 2.0 — Project Controller
 * Express 5 request orchestration and standard response envelope formatting.
 */

export const createProject = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const project = await projectService.createProject({
      workspaceId,
      userId,
      workspaceRole,
      ...req.body,
    });

    res.status(201).json({
      success: true,
      data: project,
    });
  } catch (err) {
    next(err);
  }
};

export const listProjects = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const result = await projectService.listProjects({
      workspaceId,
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

export const getProject = async (req, res, next) => {
  try {
    const { workspaceId, projectId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const project = await projectService.getProject({
      workspaceId,
      projectId,
      userId,
      workspaceRole,
    });

    res.status(200).json({
      success: true,
      data: project,
    });
  } catch (err) {
    next(err);
  }
};

export const updateProject = async (req, res, next) => {
  try {
    const { workspaceId, projectId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const updated = await projectService.updateProjectMetadata({
      workspaceId,
      projectId,
      userId,
      workspaceRole,
      updateData: req.body,
    });

    emitProjectEvent(projectId, 'project:updated', { project: updated });
    emitWorkspaceEvent(workspaceId, 'project:updated', { project: updated });

    res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (err) {
    next(err);
  }
};

export const listProjectMembers = async (req, res, next) => {
  try {
    const { workspaceId, projectId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;

    const result = await projectService.listProjectMembers({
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

export const addProjectMember = async (req, res, next) => {
  try {
    const { workspaceId, projectId } = req.params;
    const actorId = req.user.id;
    const { userId: targetUserId, role } = req.body;

    const member = await projectService.addProjectMember({
      workspaceId,
      projectId,
      actorId,
      targetUserId,
      role,
    });

    emitProjectEvent(projectId, 'project:member_updated', {
      projectId,
      action: 'added',
      member,
    });

    const prisma = getPrismaClient();
    try {
      const p = await prisma.project.findFirst({
        where: { workspaceId, id: projectId },
        select: { name: true, key: true },
      });
      if (p) {
        await notificationService.createNotificationSafe({
          recipientId: targetUserId,
          actorId,
          workspaceId,
          type: 'PROJECT_MEMBER_ADDED',
          title: `You were added to project ${p.name} (${p.key}) as ${member.role}`,
          payload: { workspaceId, projectId, projectKey: p.key, role: member.role },
        });
      }
    } catch {
      // Best-effort post-commit notification must not fail membership creation
    }

    res.status(201).json({
      success: true,
      data: member,
    });
  } catch (err) {
    next(err);
  }
};

export const updateProjectMemberRole = async (req, res, next) => {
  try {
    const { workspaceId, projectId, userId: targetUserId } = req.params;
    const actorId = req.user.id;
    const { role } = req.body;

    const member = await projectService.updateProjectMemberRole({
      workspaceId,
      projectId,
      actorId,
      targetUserId,
      role,
    });

    res.status(200).json({
      success: true,
      data: member,
    });
  } catch (err) {
    next(err);
  }
};

export const removeProjectMember = async (req, res, next) => {
  try {
    const { workspaceId, projectId, userId: targetUserId } = req.params;
    const actorId = req.user.id;

    const result = await projectService.removeProjectMember({
      workspaceId,
      projectId,
      actorId,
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

export const leaveProject = async (req, res, next) => {
  try {
    const { workspaceId, projectId } = req.params;
    const userId = req.user.id;

    const result = await projectService.leaveProject({
      workspaceId,
      projectId,
      userId,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const updateProjectStatus = async (req, res, next) => {
  try {
    const { workspaceId, projectId } = req.params;
    const actorId = req.user.id;
    const { status } = req.body;

    const updated = await projectService.updateProjectStatus({
      workspaceId,
      projectId,
      actorId,
      newStatus: status,
    });

    emitProjectEvent(projectId, 'project:updated', { project: updated });
    emitWorkspaceEvent(workspaceId, 'project:updated', { project: updated });

    res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (err) {
    next(err);
  }
};

export default {
  createProject,
  listProjects,
  getProject,
  updateProject,
  listProjectMembers,
  addProjectMember,
  updateProjectMemberRole,
  removeProjectMember,
  leaveProject,
  updateProjectStatus,
};
