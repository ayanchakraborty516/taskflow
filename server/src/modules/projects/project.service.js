import AppError from '../../utils/AppError.js';
import { evictUserFromProjectRoom } from '../../realtime/socket.js';
import { executeTransaction } from '../../database/transaction.js';
import { getPrismaClient } from '../../database/prisma.js';
import projectRepository from './project.repository.js';
import {
  canCreateProject,
  assertCanCreateProject,
  canViewProject,
} from './project.policy.js';
import { toProjectDTO, toProjectSummaryDTO, toProjectMemberDTO } from './project.dto.js';

export class ProjectService {
  constructor(repo = projectRepository) {
    this.repo = repo;
  }

  /**
   * Creates a new project in a workspace and establishes the creator as initial LEAD member.
   * Atomic interactive transaction with revalidated membership and serialization lock.
   */
  async createProject({ workspaceId, userId, workspaceRole, name, key, description }) {
    // Initial policy check
    assertCanCreateProject(workspaceRole);

    return executeTransaction(async tx => {
      // 1. Acquire FOR KEY SHARE on workspaces to prevent lock inversion with workspace mutations
      const workspaceRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;

      if (!workspaceRows || workspaceRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Revalidate workspace membership under row lock
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;

      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      const currentRole = memberRows[0].role;
      if (!canCreateProject(currentRole)) {
        throw AppError.forbidden(
          'You do not have permission to create projects in this workspace.',
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      // 2. Preemptively check duplicate key within workspace
      const normalizedKey = key.trim().toUpperCase();
      const existing = await this.repo.findByKey(workspaceId, normalizedKey, tx);
      if (existing) {
        throw AppError.conflict(
          'A project with this key already exists in this workspace.',
          'PROJECT_KEY_EXISTS'
        );
      }

      // 3. Atomically insert Project and initial ProjectMember (role: LEAD)
      try {
        const project = await this.repo.createProject(
          {
            workspaceId,
            name: name.trim(),
            key: normalizedKey,
            description: description?.trim() || null,
            creatorId: userId,
          },
          tx
        );

        return toProjectDTO(project, { currentUserRole: 'LEAD', memberCount: 1 });
      } catch (err) {
        if (err.code === 'P2002') {
          throw AppError.conflict(
            'A project with this key already exists in this workspace.',
            'PROJECT_KEY_EXISTS'
          );
        }
        throw err;
      }
    });
  }

  /**
   * Lists projects in a workspace with tenant scoping and role-based visibility.
   * OWNER/ADMIN see all workspace projects.
   * MEMBER/VIEWER see only projects where they hold a ProjectMember record.
   */
  async listProjects({ workspaceId, userId, workspaceRole, query = {} }) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit) || 20;
    const skip = (page - 1) * limit;
    const take = limit;
    const status = query.status;

    const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);

    let projects = [];
    let total = 0;

    if (isWsAdmin) {
      [projects, total] = await Promise.all([
        this.repo.listByWorkspace(workspaceId, { status, skip, take }),
        this.repo.countByWorkspace(workspaceId, { status }),
      ]);

      const projectIds = projects.map(p => p.id);
      let roleMap = new Map();

      if (projectIds.length > 0) {
        const prisma = getPrismaClient();
        const memberships = await prisma.projectMember.findMany({
          where: {
            projectId: { in: projectIds },
            userId,
          },
          select: { projectId: true, role: true },
        });
        roleMap = new Map(memberships.map(m => [m.projectId, m.role]));
      }

      const formatted = projects.map(p =>
        toProjectSummaryDTO(p, {
          currentUserRole: roleMap.get(p.id) || null,
        })
      );

      return {
        projects: formatted,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit) || 1,
        },
      };
    }

    [projects, total] = await Promise.all([
      this.repo.listProjectsForMember(workspaceId, userId, { status, skip, take }),
      this.repo.countProjectsForMember(workspaceId, userId, { status }),
    ]);

    const formatted = projects.map(p =>
      toProjectSummaryDTO(p, {
        currentUserRole: p.members?.[0]?.role || null,
      })
    );

    return {
      projects: formatted,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Retrieves single project details with anti-enumeration 404 guarantees.
   */
  async getProject({ workspaceId, projectId, userId, workspaceRole }) {
    const project = await this.repo.findById(workspaceId, projectId);

    if (!project) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    const projectMember = await this.repo.findMember(projectId, userId);
    const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);

    if (!isWsAdmin && !projectMember) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    return toProjectDTO(project, {
      currentUserRole: projectMember?.role || null,
      memberCount: project._count?.members ?? 0,
    });
  }

  /**
   * Updates project metadata (name, description) under strict serialization lock.
   * Lock order: projects -> workspace_members -> project_members.
   */
  async updateProjectMetadata({ workspaceId, projectId, userId, updateData }) {
    return executeTransaction(async tx => {
      // 0. Acquire parent workspace FK share lock (canonical hierarchy: workspaces -> projects -> workspace_members -> project_members)
      await tx.$queryRaw`
        SELECT id FROM "workspaces" WHERE id = ${workspaceId}::uuid FOR KEY SHARE
      `;

      // 1. Lock project row
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", name, key, description, status, "created_at" AS "createdAt", "updated_at" AS "updatedAt"
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND id = ${projectId}::uuid
        FOR UPDATE
      `;

      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];

      // 2. Revalidate actor's workspace membership under lock
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;

      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      const currentWorkspaceRole = memberRows[0].role;

      // 3. Check actor project role BEFORE lifecycle state (anti-enumeration)
      const projectMember = await this.repo.findMember(projectId, userId, tx);
      const projectMemberRole = projectMember?.role || null;

      const isWsAdmin = ['OWNER', 'ADMIN'].includes(currentWorkspaceRole);
      const isProjectLead = projectMemberRole === 'LEAD';

      if (!isWsAdmin && !isProjectLead) {
        if (!projectMember) {
          throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
        }
        throw AppError.forbidden(
          'You do not have permission to update project metadata. Project LEAD or Workspace Admin required.',
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      // 4. Reject mutation if project is archived or completed
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot update an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot update a completed project. Reopen it to ACTIVE first.',
          'PROJECT_COMPLETED'
        );
      }

      // 5. Apply sanitized update
      const updatePayload = {};
      if (updateData.name !== undefined) {
        updatePayload.name = updateData.name.trim();
      }
      if (updateData.description !== undefined) {
        updatePayload.description = updateData.description?.trim() || null;
      }

      const updated = await this.repo.updateProject(
        workspaceId,
        projectId,
        updatePayload,
        tx
      );

      return toProjectDTO(updated, {
        currentUserRole: projectMemberRole,
        memberCount: updated._count?.members,
      });
    });
  }

  /**
   * Lists all members of a project with user profiles and pagination.
   */
  async listProjectMembers({
    workspaceId,
    projectId,
    userId,
    workspaceRole,
    query = {},
  }) {
    const project = await this.repo.findById(workspaceId, projectId);
    if (!project) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    const projectMember = await this.repo.findMember(projectId, userId);
    if (!canViewProject(workspaceRole, projectMember?.role)) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    const page = Number(query.page) || 1;
    const limit = Number(query.limit) || 50;
    const skip = (page - 1) * limit;
    const take = limit;

    const [members, total] = await Promise.all([
      this.repo.listMembersWithUsers(projectId, { skip, take }),
      this.repo.countMembers(projectId),
    ]);

    return {
      members: members.map(toProjectMemberDTO),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Adds a user to a project.
   * Lock order: projects -> workspace_members (sorted user_id) -> project_members.
   */
  async addProjectMember({
    workspaceId,
    projectId,
    actorId,
    targetUserId,
    role = 'CONTRIBUTOR',
  }) {
    return executeTransaction(async tx => {
      // 0. Canonical workspace FK share lock
      await tx.$queryRaw`
        SELECT id FROM "workspaces" WHERE id = ${workspaceId}::uuid FOR KEY SHARE
      `;

      // 1. Lock project row
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND id = ${projectId}::uuid
        FOR UPDATE
      `;

      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];

      // 2. Lock workspace memberships in deterministic order (ORDER BY user_id ASC)
      const sortedUserIds = [...new Set([actorId, targetUserId])].sort();
      const wsMemberRows = await tx.$queryRaw`
        SELECT "user_id" AS "userId", role
        FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ANY(${sortedUserIds}::uuid[])
        ORDER BY "user_id" ASC
        FOR UPDATE
      `;

      const wsMemberMap = new Map(wsMemberRows.map(m => [m.userId, m.role]));

      if (!wsMemberMap.has(actorId)) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 3. Verify actor project authorization BEFORE lifecycle/target checks (anti-enumeration)
      const actorWsRole = wsMemberMap.get(actorId);
      const actorProjMember = await this.repo.findMember(projectId, actorId, tx);
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(actorWsRole);
      const isProjLead = actorProjMember?.role === 'LEAD';

      if (!isWsAdmin && !isProjLead) {
        if (!actorProjMember) {
          throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
        }
        throw AppError.forbidden(
          'You do not have permission to add members to this project. Project LEAD or Workspace Admin required.',
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot add members to an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot add members to a completed project. Reopen it to ACTIVE first.',
          'PROJECT_COMPLETED'
        );
      }

      if (!wsMemberMap.has(targetUserId)) {
        throw AppError.notFound(
          'Target user must be an active member of this workspace.',
          'MEMBER_NOT_FOUND'
        );
      }

      // 4. Verify target user is active in users table (FOR SHARE avoids deactivation TOCTOU)
      const targetUserRows = await tx.$queryRaw`
        SELECT id, "is_active" AS "isActive"
        FROM "users"
        WHERE id = ${targetUserId}::uuid
        FOR SHARE
      `;

      if (!targetUserRows || targetUserRows.length === 0 || !targetUserRows[0].isActive) {
        throw AppError.badRequest(
          'Target user account is inactive or not found.',
          'TARGET_USER_INACTIVE'
        );
      }

      // 4. Verify target is not already a member of this project
      const existingProjectMember = await this.repo.findMember(
        projectId,
        targetUserId,
        tx
      );
      if (existingProjectMember) {
        throw AppError.conflict(
          'Target user is already a member of this project.',
          'PROJECT_MEMBER_EXISTS'
        );
      }

      // 5. Add member
      const member = await this.repo.addMember(
        {
          workspaceId,
          projectId,
          userId: targetUserId,
          role,
        },
        tx
      );

      return toProjectMemberDTO(member);
    });
  }

  /**
   * Updates a project member's role.
   * Lock order: projects -> workspace_members (sorted user_id) -> project_members.
   */
  async updateProjectMemberRole({
    workspaceId,
    projectId,
    actorId,
    targetUserId,
    role: newRole,
  }) {
    return executeTransaction(async tx => {
      // 0. Canonical workspace FK share lock
      await tx.$queryRaw`
        SELECT id FROM "workspaces" WHERE id = ${workspaceId}::uuid FOR KEY SHARE
      `;

      // 1. Lock project row
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND id = ${projectId}::uuid
        FOR UPDATE
      `;

      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];

      // 2. Lock workspace memberships in deterministic order (ORDER BY user_id ASC)
      const sortedUserIds = [...new Set([actorId, targetUserId])].sort();
      const wsMemberRows = await tx.$queryRaw`
        SELECT "user_id" AS "userId", role
        FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ANY(${sortedUserIds}::uuid[])
        ORDER BY "user_id" ASC
        FOR UPDATE
      `;

      const wsMemberMap = new Map(wsMemberRows.map(m => [m.userId, m.role]));

      if (!wsMemberMap.has(actorId)) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 3. Verify actor authorization BEFORE lifecycle/target checks (anti-enumeration)
      const actorWsRole = wsMemberMap.get(actorId);
      const actorProjMember = await this.repo.findMember(projectId, actorId, tx);
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(actorWsRole);
      const isProjLead = actorProjMember?.role === 'LEAD';

      if (!isWsAdmin && !isProjLead) {
        if (!actorProjMember) {
          throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
        }
        throw AppError.forbidden(
          'You do not have permission to manage roles in this project. Project LEAD or Workspace Admin required.',
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot change member roles in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot change member roles in a completed project. Reopen it to ACTIVE first.',
          'PROJECT_COMPLETED'
        );
      }

      if (!wsMemberMap.has(targetUserId)) {
        throw AppError.notFound(
          'Target user is not a member of this workspace.',
          'MEMBER_NOT_FOUND'
        );
      }

      // Prevent non-OWNER actors from demoting a Workspace OWNER
      if (actorWsRole !== 'OWNER' && wsMemberMap.get(targetUserId) === 'OWNER') {
        throw AppError.forbidden(
          'Only a workspace OWNER can change the workspace owner project role.',
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      // 3. Lock and verify target is a member of the project
      const targetProjMemberRows = await tx.$queryRaw`
        SELECT id, role
        FROM "project_members"
        WHERE "project_id" = ${projectId}::uuid AND "user_id" = ${targetUserId}::uuid
        FOR UPDATE
      `;

      if (!targetProjMemberRows || targetProjMemberRows.length === 0) {
        throw AppError.notFound(
          'Target user is not a member of this project.',
          'MEMBER_NOT_FOUND'
        );
      }

      // 4. Update member role
      const updated = await this.repo.updateMemberRole(
        projectId,
        targetUserId,
        newRole,
        tx
      );
      return toProjectMemberDTO(updated);
    });
  }

  /**
   * Removes a member from a project and removes their project-scoped task assignments.
   * Lock order: projects -> workspace_members -> project_members -> task_assignees.
   */
  async removeProjectMember({ workspaceId, projectId, actorId, targetUserId }) {
    const result = await executeTransaction(async tx => {
      // 0. Canonical workspace FK share lock
      await tx.$queryRaw`
        SELECT id FROM "workspaces" WHERE id = ${workspaceId}::uuid FOR KEY SHARE
      `;

      // 1. Lock project row
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND id = ${projectId}::uuid
        FOR UPDATE
      `;

      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];

      // 2. Lock workspace memberships in deterministic order (ORDER BY user_id ASC)
      const sortedUserIds = [...new Set([actorId, targetUserId])].sort();
      const wsMemberRows = await tx.$queryRaw`
        SELECT "user_id" AS "userId", role
        FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ANY(${sortedUserIds}::uuid[])
        ORDER BY "user_id" ASC
        FOR UPDATE
      `;

      const wsMemberMap = new Map(wsMemberRows.map(m => [m.userId, m.role]));

      if (!wsMemberMap.has(actorId)) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      const actorWsRole = wsMemberMap.get(actorId);
      const actorProjMember = await this.repo.findMember(projectId, actorId, tx);
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(actorWsRole);
      const isProjLead = actorProjMember?.role === 'LEAD';

      if (!isWsAdmin && !isProjLead) {
        if (!actorProjMember) {
          throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
        }
        throw AppError.forbidden(
          'You do not have permission to remove members from this project. Project LEAD or Workspace Admin required.',
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot remove members from an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot remove members from a completed project. Reopen it to ACTIVE first.',
          'PROJECT_COMPLETED'
        );
      }

      // Prevent non-OWNER actors from removing a Workspace OWNER
      if (actorWsRole !== 'OWNER' && wsMemberMap.get(targetUserId) === 'OWNER') {
        throw AppError.forbidden(
          'Only a workspace OWNER can remove the workspace owner from a project.',
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      // 3. Lock and verify target is a member of the project
      const targetProjMemberRows = await tx.$queryRaw`
        SELECT id, role
        FROM "project_members"
        WHERE "project_id" = ${projectId}::uuid AND "user_id" = ${targetUserId}::uuid
        FOR UPDATE
      `;

      if (!targetProjMemberRows || targetProjMemberRows.length === 0) {
        throw AppError.notFound(
          'Target user is not a member of this project.',
          'MEMBER_NOT_FOUND'
        );
      }

      // 4. Remove project member and clean up task assignments
      await this.repo.removeMemberAndAssignments(
        workspaceId,
        projectId,
        targetUserId,
        tx
      );

      return { removedUserId: targetUserId };
    });

    evictUserFromProjectRoom(targetUserId, projectId);
    return result;
  }

  /**
   * Allows an authenticated user to leave a project.
   * Cleans up their project-scoped task assignments.
   * Under Policy B, if the last LEAD leaves, the project remains recoverable by workspace OWNER/ADMIN.
   */
  async leaveProject({ workspaceId, projectId, userId }) {
    const result = await executeTransaction(async tx => {
      // 0. Canonical workspace FK share lock
      await tx.$queryRaw`
        SELECT id FROM "workspaces" WHERE id = ${workspaceId}::uuid FOR KEY SHARE
      `;

      // 1. Lock project row
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND id = ${projectId}::uuid
        FOR UPDATE
      `;

      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];

      // 2. Lock caller's workspace membership row
      const wsRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;

      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 3. Lock caller's project membership row BEFORE lifecycle check (anti-enumeration)
      const memberRows = await tx.$queryRaw`
        SELECT id, role
        FROM "project_members"
        WHERE "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;

      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound(
          'You are not a member of this project.',
          'PROJECT_NOT_FOUND'
        );
      }

      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot leave an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot leave a completed project. Reopen it to ACTIVE first.',
          'PROJECT_COMPLETED'
        );
      }

      // 4. Remove membership and clean up task assignments
      await this.repo.removeMemberAndAssignments(workspaceId, projectId, userId, tx);

      return { message: 'Successfully left the project' };
    });

    evictUserFromProjectRoom(userId, projectId);
    return result;
  }

  /**
   * Updates project lifecycle status (ACTIVE, ARCHIVED, COMPLETED).
   * Permitted: Workspace OWNER/ADMIN or Project LEAD.
   */
  async updateProjectStatus({ workspaceId, projectId, actorId, newStatus }) {
    return executeTransaction(async tx => {
      // 0. Canonical workspace FK share lock
      await tx.$queryRaw`
        SELECT id FROM "workspaces" WHERE id = ${workspaceId}::uuid FOR KEY SHARE
      `;

      // 1. Lock project row with FULL columns so idempotent return produces a complete DTO
      const projectRows = await tx.$queryRaw`
        SELECT
          id,
          "workspace_id" AS "workspaceId",
          name,
          key,
          description,
          status,
          "creator_id" AS "creatorId",
          "task_sequence" AS "taskSequence",
          "created_at" AS "createdAt",
          "updated_at" AS "updatedAt"
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND id = ${projectId}::uuid
        FOR UPDATE
      `;

      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];

      // 2. Revalidate actor's workspace role and project role
      const wsRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${actorId}::uuid
        FOR UPDATE
      `;

      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      const wsRole = wsRows[0].role;
      const projMember = await this.repo.findMember(projectId, actorId, tx);
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(wsRole);
      const isProjLead = projMember?.role === 'LEAD';

      if (!isWsAdmin && !isProjLead) {
        if (!projMember) {
          throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
        }
        throw AppError.forbidden(
          'You do not have permission to change project status. Project LEAD or Workspace Admin required.',
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      // 3. Idempotent return if already in desired status
      if (project.status === newStatus) {
        return toProjectDTO(project, { currentUserRole: projMember?.role || null });
      }

      // 4. Update status
      const updated = await this.repo.updateStatus(workspaceId, projectId, newStatus, tx);
      return toProjectDTO(updated, { currentUserRole: projMember?.role || null });
    });
  }
}

export const projectService = new ProjectService();
export default projectService;
