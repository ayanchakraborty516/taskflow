import AppError from '../../utils/AppError.js';
import { executeTransaction } from '../../database/transaction.js';
import taskRepository from './task.repository.js';
import projectRepository from '../projects/project.repository.js';
import {
  canViewTasks,
  assertCanCreateTask,
  assertCanUpdateTask,
  assertCanDeleteTask,
  assertCanManageTaskAssignees,
  assertCanCreateSubtask,
  assertCanUpdateSubtask,
  assertCanDeleteSubtask,
  assertCanCreateComment,
  assertCanEditComment,
  assertCanDeleteComment,
  assertCanViewTaskActivities,
  assertCanReorderTask,
} from './task.policy.js';
import {
  toTaskDTO,
  toTaskAssigneeDTO,
  toSubtaskDTO,
  toTaskCommentDTO,
  toTaskActivityDTO,
} from './task.dto.js';

export class TaskService {
  constructor(repo = taskRepository, projectRepo = projectRepository) {
    this.repo = repo;
    this.projectRepo = projectRepo;
  }

  /**
   * Concurrency-safe task creation with atomic project task-sequence numbering.
   * Lock hierarchy:
   *   1. workspaces (FOR KEY SHARE)
   *   2. projects (FOR UPDATE)
   *   3. workspace_members (FOR UPDATE)
   *   4. project_members (FOR UPDATE)
   *   5. tasks (INSERT)
   */
  async createTask({
    workspaceId,
    projectId,
    userId,
    workspaceRole: _workspaceRole,
    data,
  }) {
    return executeTransaction(async tx => {
      // 1. Establish workspace lock (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock projects row FOR UPDATE (serializes sequence increments & checks lifecycle)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status, "task_sequence" AS "taskSequence"
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];

      // 3. Revalidate actor's workspace membership under lock
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Revalidate actor's project membership under lock BEFORE lifecycle check (anti-enumeration)
      let currentProjectRole = null;

      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      // Assert creation permissions
      assertCanCreateTask(currentWorkspaceRole, currentProjectRole);

      // Validate project lifecycle status after verifying membership
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot create tasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot create tasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // Check task sequence overflow
      if (project.taskSequence >= 2147483647) {
        throw AppError.badRequest(
          'Project task sequence has exceeded maximum limit.',
          'TASK_SEQUENCE_OVERFLOW'
        );
      }

      // 5. Atomically increment taskSequence and compute spaced initial position
      const taskNumber = await this.projectRepo.getNextTaskSequence(
        projectId,
        tx,
        workspaceId
      );
      const taskKey = `${project.key}-${taskNumber}`;

      const maxPosRows = await tx.$queryRaw`
        SELECT COALESCE(MAX(position), 0)::float AS "maxPos"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid
          AND "project_id" = ${projectId}::uuid
          AND status = 'TODO'::"TaskStatus"
      `;
      const initialPosition = (Number(maxPosRows?.[0]?.maxPos) || 0) + 1000.0;

      // 6. Insert Task record
      const task = await tx.task.create({
        data: {
          workspaceId,
          projectId,
          taskNumber,
          key: taskKey,
          title: data.title.trim(),
          description: data.description ? data.description.trim() : null,
          status: 'TODO',
          priority: data.priority || 'MEDIUM',
          reporterId: userId,
          dueDate: data.dueDate || null,
          position: data.position ?? initialPosition,
        },
        include: {
          reporter: {
            select: {
              id: true,
              email: true,
              displayName: true,
              avatarUrl: true,
            },
          },
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  email: true,
                  displayName: true,
                  avatarUrl: true,
                },
              },
            },
          },
          subtasks: true,
        },
      });

      // 7. Record CREATED activity atomically
      await this.repo.recordActivity(
        {
          workspaceId,
          taskId: task.id,
          actorId: userId,
          eventType: 'CREATED',
          metadata: {
            title: task.title,
            priority: task.priority,
          },
        },
        tx
      );

      return toTaskDTO(task);
    });
  }

  /**
   * Lists tasks for a project with tenant scoping, pagination, and deterministic sorting.
   */
  async listTasks({ workspaceId, projectId, userId, workspaceRole, query = {} }) {
    // 1. Verify project exists in workspace
    const project = await this.projectRepo.findById(workspaceId, projectId);
    if (!project) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    // 2. Verify caller has visibility to project
    const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);
    let projectMember = null;
    if (!isWsAdmin) {
      projectMember = await this.projectRepo.findMember(projectId, userId);
    }

    if (!canViewTasks(workspaceRole, projectMember?.role)) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    // 3. Parse pagination & filtering parameters
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 100);
    const skip = (page - 1) * limit;
    const take = limit;
    const status = query.status;
    const priority = query.priority;
    const assigneeId = query.assigneeId;
    const reporterId = query.reporterId;
    const search = query.search;
    const overdue = query.overdue;
    const sortBy = query.sortBy || 'createdAt';
    const sortOrder = query.sortOrder || 'desc';

    const filterObj = { status, priority, assigneeId, reporterId, search, overdue };

    const [tasks, total] = await Promise.all([
      this.repo.listByProject(workspaceId, projectId, {
        ...filterObj,
        skip,
        take,
        sortBy,
        sortOrder,
      }),
      this.repo.countByProject(workspaceId, projectId, filterObj),
    ]);

    return {
      tasks: tasks.map(toTaskDTO),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Retrieves single task details with tenant isolation and 404 anti-enumeration.
   */
  async getTask({ workspaceId, projectId, taskId, userId, workspaceRole }) {
    // 1. Verify project exists in workspace
    const project = await this.projectRepo.findById(workspaceId, projectId);
    if (!project) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    // 2. Verify caller has visibility to project
    const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);
    let projectMember = null;
    if (!isWsAdmin) {
      projectMember = await this.projectRepo.findMember(projectId, userId);
    }

    if (!canViewTasks(workspaceRole, projectMember?.role)) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    // 3. Retrieve task
    const task = await this.repo.findById(workspaceId, projectId, taskId);
    if (!task) {
      throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
    }

    return toTaskDTO(task);
  }

  /**
   * Updates task properties under serialization lock and records activity audit.
   * Lock hierarchy:
   *   1. workspaces (FOR KEY SHARE)
   *   2. projects (FOR UPDATE)
   *   3. workspace_members (FOR UPDATE)
   *   4. project_members (FOR UPDATE)
   *   5. tasks (FOR UPDATE)
   */
  async updateTask({
    workspaceId,
    projectId,
    taskId,
    userId,
    workspaceRole: _workspaceRole,
    data,
  }) {
    return executeTransaction(async tx => {
      // 1. Workspace lock (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Project lock (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];

      // Validate project lifecycle status
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot update tasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot update tasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Workspace membership lock
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Project membership lock
      let currentProjectRole = null;
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(currentWorkspaceRole);

      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      if (!isWsAdmin && !currentProjectRole) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      // 5. Lock target Task row FOR UPDATE
      const taskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId", "task_number" AS "taskNumber",
               key, title, description, status, priority, "reporter_id" AS "reporterId",
               "due_date" AS "dueDate", position, "created_at" AS "createdAt", "updated_at" AS "updatedAt"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      const currentTask = taskRows[0];

      // 6. Evaluate permissions
      let isReporterOrAssignee = currentTask.reporterId === userId;
      if (!isReporterOrAssignee) {
        isReporterOrAssignee = await this.repo.isUserAssigned(
          workspaceId,
          taskId,
          userId,
          tx
        );
      }
      const hasStatusChange =
        data.status !== undefined && data.status !== currentTask.status;
      const hasDetailsChange =
        (data.title !== undefined && data.title.trim() !== currentTask.title) ||
        (data.description !== undefined &&
          (data.description?.trim() || null) !== currentTask.description) ||
        (data.priority !== undefined && data.priority !== currentTask.priority) ||
        (data.dueDate !== undefined &&
          (data.dueDate ? new Date(data.dueDate).getTime() : null) !==
            (currentTask.dueDate ? new Date(currentTask.dueDate).getTime() : null));

      assertCanUpdateTask({
        workspaceRole: currentWorkspaceRole,
        projectMemberRole: currentProjectRole,
        isReporterOrAssignee,
        hasStatusChange,
        hasDetailsChange,
      });

      // 7. Record atomic task activities
      if (hasStatusChange) {
        await this.repo.recordActivity(
          {
            workspaceId,
            taskId,
            actorId: userId,
            eventType: 'STATUS_CHANGED',
            metadata: {
              from: currentTask.status,
              to: data.status,
            },
          },
          tx
        );
      }

      if (data.priority !== undefined && data.priority !== currentTask.priority) {
        await this.repo.recordActivity(
          {
            workspaceId,
            taskId,
            actorId: userId,
            eventType: 'PRIORITY_CHANGED',
            metadata: {
              from: currentTask.priority,
              to: data.priority,
            },
          },
          tx
        );
      }

      const updatedFields = [];
      if (data.title !== undefined && data.title.trim() !== currentTask.title) {
        updatedFields.push('title');
      }
      if (
        data.description !== undefined &&
        (data.description?.trim() || null) !== currentTask.description
      ) {
        updatedFields.push('description');
      }
      if (
        data.dueDate !== undefined &&
        (data.dueDate ? new Date(data.dueDate).getTime() : null) !==
          (currentTask.dueDate ? new Date(currentTask.dueDate).getTime() : null)
      ) {
        updatedFields.push('dueDate');
      }

      if (updatedFields.length > 0) {
        await this.repo.recordActivity(
          {
            workspaceId,
            taskId,
            actorId: userId,
            eventType: 'UPDATED',
            metadata: {
              fields: updatedFields,
            },
          },
          tx
        );
      }

      // 8. Apply sanitized updates
      const updatePayload = {};
      if (data.title !== undefined) updatePayload.title = data.title.trim();
      if (data.description !== undefined) {
        updatePayload.description = data.description ? data.description.trim() : null;
      }
      if (data.status !== undefined) {
        updatePayload.status = data.status;
        if (hasStatusChange) {
          const maxPos = await this.repo.getMaxTaskPosition(
            workspaceId,
            projectId,
            data.status,
            tx
          );
          updatePayload.position = maxPos + 1000;
        }
      }
      if (data.priority !== undefined) updatePayload.priority = data.priority;
      if (data.dueDate !== undefined) updatePayload.dueDate = data.dueDate;

      const updatedTask = await this.repo.updateTask(
        workspaceId,
        projectId,
        taskId,
        updatePayload,
        tx
      );

      return toTaskDTO(updatedTask);
    });
  }

  /**
   * Lists all assignees for a task.
   * Enforces project visibility and 404 anti-enumeration.
   */
  async listTaskAssignees({ workspaceId, projectId, taskId, userId, workspaceRole }) {
    // 1. Verify project exists in workspace
    const project = await this.projectRepo.findById(workspaceId, projectId);
    if (!project) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    // 2. Verify caller has visibility to project
    const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);
    let projectMember = null;
    if (!isWsAdmin) {
      projectMember = await this.projectRepo.findMember(projectId, userId);
    }

    if (!canViewTasks(workspaceRole, projectMember?.role)) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    // 3. Verify task exists in project & workspace
    const task = await this.repo.findById(workspaceId, projectId, taskId);
    if (!task) {
      throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
    }

    // 4. Retrieve assignees
    const assignees = await this.repo.listAssignees(workspaceId, taskId);
    return assignees.map(toTaskAssigneeDTO);
  }

  /**
   * Assigns a user to a task.
   * Lock hierarchy:
   *   1. workspaces (FOR KEY SHARE)
   *   2. projects (FOR UPDATE)
   *   3. workspace_members in sorted order (FOR UPDATE)
   *   4. project_members in sorted order (FOR UPDATE)
   *   5. target user active check
   *   6. tasks (FOR UPDATE)
   *   7. task_assignees (INSERT)
   *   8. task_activities (INSERT ASSIGNED)
   */
  async assignTaskUser({
    workspaceId,
    projectId,
    taskId,
    actorId,
    workspaceRole: _workspaceRole,
    targetUserId,
  }) {
    return executeTransaction(async tx => {
      // 1. Lock workspace (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock project (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot assign users to tasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot assign users to tasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Lock workspace_members in deterministic sorted order
      const sortedUserIds = Array.from(new Set([actorId, targetUserId])).sort();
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

      // 4. Lock project_members in deterministic sorted order
      const projMemberRows = await tx.$queryRaw`
        SELECT "user_id" AS "userId", role
        FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ANY(${sortedUserIds}::uuid[])
        ORDER BY "user_id" ASC
        FOR UPDATE
      `;
      const projMemberMap = new Map(projMemberRows.map(m => [m.userId, m.role]));
      const actorProjRole = projMemberMap.get(actorId) || null;

      // 5. Verify actor permissions (OWNER/ADMIN or project LEAD required)
      assertCanManageTaskAssignees(actorWsRole, actorProjRole);

      // 6. Verify target eligibility
      if (!wsMemberMap.has(targetUserId)) {
        throw AppError.badRequest(
          'Target user is not a member of this workspace.',
          'NOT_A_WORKSPACE_MEMBER'
        );
      }

      if (!projMemberMap.has(targetUserId)) {
        throw AppError.badRequest(
          'Target user is not a member of this project.',
          'NOT_A_PROJECT_MEMBER'
        );
      }

      const targetUser = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, isActive: true },
      });
      if (!targetUser || !targetUser.isActive) {
        throw AppError.badRequest(
          'Target user is inactive or does not exist.',
          'USER_INACTIVE'
        );
      }

      // 7. Lock task row (FOR UPDATE)
      const taskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      // 8. Check existing assignment
      const existingAssignee = await tx.taskAssignee.findUnique({
        where: {
          taskId_userId: {
            taskId,
            userId: targetUserId,
          },
        },
      });
      if (existingAssignee) {
        throw AppError.conflict(
          'User is already assigned to this task.',
          'TASK_ASSIGNEE_EXISTS'
        );
      }

      // 9. Create assignment
      const assignee = await tx.taskAssignee.create({
        data: {
          workspaceId,
          taskId,
          userId: targetUserId,
        },
        include: {
          user: {
            select: {
              id: true,
              displayName: true,
              email: true,
              avatarUrl: true,
            },
          },
        },
      });

      // 10. Record TaskActivity ASSIGNED atomically
      await this.repo.recordActivity(
        {
          workspaceId,
          taskId,
          actorId,
          eventType: 'ASSIGNED',
          metadata: {
            assignedUserId: targetUserId,
          },
        },
        tx
      );

      return toTaskAssigneeDTO(assignee);
    });
  }

  /**
   * Removes a user from task assignees.
   * Lock hierarchy:
   *   1. workspaces (FOR KEY SHARE)
   *   2. projects (FOR UPDATE)
   *   3. workspace_members in sorted order (FOR UPDATE)
   *   4. project_members in sorted order (FOR UPDATE)
   *   5. tasks (FOR UPDATE)
   *   6. task_assignees (DELETE)
   *   7. task_activities (INSERT UNASSIGNED)
   */
  async unassignTaskUser({
    workspaceId,
    projectId,
    taskId,
    actorId,
    workspaceRole: _workspaceRole,
    targetUserId,
  }) {
    return executeTransaction(async tx => {
      // 1. Lock workspace (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock project (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot remove assignees from tasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot remove assignees from tasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Lock workspace_members in deterministic sorted order
      const sortedUserIds = Array.from(new Set([actorId, targetUserId])).sort();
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

      // 4. Lock project_members in deterministic sorted order
      const projMemberRows = await tx.$queryRaw`
        SELECT "user_id" AS "userId", role
        FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ANY(${sortedUserIds}::uuid[])
        ORDER BY "user_id" ASC
        FOR UPDATE
      `;
      const projMemberMap = new Map(projMemberRows.map(m => [m.userId, m.role]));
      const actorProjRole = projMemberMap.get(actorId) || null;

      // 5. Verify actor permissions (OWNER/ADMIN or project LEAD required)
      assertCanManageTaskAssignees(actorWsRole, actorProjRole);

      // 6. Lock task row (FOR UPDATE)
      const taskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      // 7. Check if target user is assigned
      const existingAssignee = await tx.taskAssignee.findUnique({
        where: {
          taskId_userId: {
            taskId,
            userId: targetUserId,
          },
        },
      });
      if (!existingAssignee) {
        throw AppError.notFound(
          'Assignee not found on this task.',
          'TASK_ASSIGNEE_NOT_FOUND'
        );
      }

      // 8. Delete assignment
      await tx.taskAssignee.delete({
        where: {
          taskId_userId: {
            taskId,
            userId: targetUserId,
          },
        },
      });

      // 9. Record TaskActivity UNASSIGNED atomically
      await this.repo.recordActivity(
        {
          workspaceId,
          taskId,
          actorId,
          eventType: 'UNASSIGNED',
          metadata: {
            unassignedUserId: targetUserId,
          },
        },
        tx
      );

      return { unassignedUserId: targetUserId };
    });
  }

  /**
   * Lists subtasks for a task with tenant scoping.
   */
  async listSubtasks({ workspaceId, projectId, taskId, userId, workspaceRole }) {
    const project = await this.projectRepo.findById(workspaceId, projectId);
    if (!project) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);
    let projectMember = null;
    if (!isWsAdmin) {
      projectMember = await this.projectRepo.findMember(projectId, userId);
    }

    if (!canViewTasks(workspaceRole, projectMember?.role)) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    const task = await this.repo.findById(workspaceId, projectId, taskId);
    if (!task) {
      throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
    }

    const subtasks = await this.repo.listSubtasks(workspaceId, taskId);
    return subtasks.map(toSubtaskDTO);
  }

  /**
   * Concurrency-safe subtask creation.
   * Lock hierarchy:
   *   1. workspaces (FOR KEY SHARE)
   *   2. projects (FOR UPDATE)
   *   3. workspace_members (FOR UPDATE)
   *   4. project_members (FOR UPDATE)
   *   5. tasks (FOR UPDATE)
   *   6. subtasks (INSERT with deterministic position)
   */
  async createSubtask({
    workspaceId,
    projectId,
    taskId,
    userId,
    workspaceRole: _workspaceRole,
    data,
  }) {
    return executeTransaction(async tx => {
      // 1. Lock workspace (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock project (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot create subtasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot create subtasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Lock workspace_members
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Lock project_members
      let currentProjectRole = null;
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(currentWorkspaceRole);

      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      if (!isWsAdmin && !currentProjectRole) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      assertCanCreateSubtask(currentWorkspaceRole, currentProjectRole);

      // 5. Lock parent task row (FOR UPDATE)
      const taskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      // 6. Determine next spaced position
      const maxPos = await this.repo.getMaxSubtaskPosition(workspaceId, taskId, tx);
      const position = maxPos + 1000;

      // 7. Insert subtask
      const subtask = await this.repo.createSubtask(
        {
          workspaceId,
          taskId,
          title: data.title.trim(),
          position,
        },
        tx
      );

      // 8. Record TaskActivity atomically
      await this.repo.recordActivity(
        {
          workspaceId,
          taskId,
          actorId: userId,
          eventType: 'UPDATED',
          metadata: {
            field: 'subtasks',
            action: 'SUBTASK_CREATED',
            subtaskId: subtask.id,
          },
        },
        tx
      );

      return toSubtaskDTO(subtask);
    });
  }

  /**
   * Concurrency-safe subtask update.
   */
  async updateSubtask({
    workspaceId,
    projectId,
    taskId,
    subtaskId,
    userId,
    workspaceRole: _workspaceRole,
    data,
  }) {
    return executeTransaction(async tx => {
      // 1. Lock workspace (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock project (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot update subtasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot update subtasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Lock workspace_members
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Lock project_members
      let currentProjectRole = null;
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(currentWorkspaceRole);

      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      if (!isWsAdmin && !currentProjectRole) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      // 5. Lock parent task row (FOR UPDATE)
      const taskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId", "reporter_id" AS "reporterId"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }
      const task = taskRows[0];

      // 6. Find subtask scoped by workspaceId, taskId, and subtaskId
      const currentSubtask = await this.repo.findSubtask(
        workspaceId,
        taskId,
        subtaskId,
        tx
      );
      if (!currentSubtask) {
        throw AppError.notFound('Subtask not found.', 'SUBTASK_NOT_FOUND');
      }

      // 7. Check reporter / assignee status
      let isReporterOrAssignee = task.reporterId === userId;
      if (!isReporterOrAssignee) {
        isReporterOrAssignee = await this.repo.isUserAssigned(
          workspaceId,
          taskId,
          userId,
          tx
        );
      }

      const hasTitleChange =
        data.title !== undefined && data.title.trim() !== currentSubtask.title;
      const hasCompletionChange =
        data.isCompleted !== undefined && data.isCompleted !== currentSubtask.isCompleted;

      assertCanUpdateSubtask({
        workspaceRole: currentWorkspaceRole,
        projectMemberRole: currentProjectRole,
        isReporterOrAssignee,
        hasTitleChange,
        hasCompletionChange,
      });

      // Idempotency: if no effective changes, return existing subtask without unnecessary writes
      if (!hasTitleChange && !hasCompletionChange) {
        return toSubtaskDTO(currentSubtask);
      }

      // 8. Apply sanitized updates
      const updatePayload = {};
      if (data.title !== undefined) updatePayload.title = data.title.trim();
      if (data.isCompleted !== undefined) updatePayload.isCompleted = data.isCompleted;

      const updated = await this.repo.updateSubtask(
        workspaceId,
        taskId,
        subtaskId,
        updatePayload,
        tx
      );

      // 9. Record TaskActivity
      await this.repo.recordActivity(
        {
          workspaceId,
          taskId,
          actorId: userId,
          eventType: 'UPDATED',
          metadata: {
            field: 'subtasks',
            action: 'SUBTASK_UPDATED',
            subtaskId,
            ...(hasCompletionChange ? { isCompleted: data.isCompleted } : {}),
            ...(hasTitleChange ? { titleChanged: true } : {}),
          },
        },
        tx
      );

      return toSubtaskDTO(updated);
    });
  }

  /**
   * Concurrency-safe subtask deletion.
   */
  async deleteSubtask({
    workspaceId,
    projectId,
    taskId,
    subtaskId,
    userId,
    workspaceRole: _workspaceRole,
  }) {
    return executeTransaction(async tx => {
      // 1. Lock workspace (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock project (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot delete subtasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot delete subtasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Lock workspace_members
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Lock project_members
      let currentProjectRole = null;
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(currentWorkspaceRole);

      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      if (!isWsAdmin && !currentProjectRole) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      // 5. Lock parent task row (FOR UPDATE)
      const taskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId", "reporter_id" AS "reporterId"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }
      const task = taskRows[0];

      // 6. Find subtask scoped by workspaceId, taskId, and subtaskId
      const currentSubtask = await this.repo.findSubtask(
        workspaceId,
        taskId,
        subtaskId,
        tx
      );
      if (!currentSubtask) {
        throw AppError.notFound('Subtask not found.', 'SUBTASK_NOT_FOUND');
      }

      // 7. Check reporter or assignee status
      let isReporterOrAssignee = task.reporterId === userId;
      if (!isReporterOrAssignee) {
        isReporterOrAssignee = await this.repo.isUserAssigned(
          workspaceId,
          taskId,
          userId,
          tx
        );
      }

      assertCanDeleteSubtask(
        currentWorkspaceRole,
        currentProjectRole,
        isReporterOrAssignee
      );

      // 8. Delete subtask
      await this.repo.deleteSubtask(workspaceId, taskId, subtaskId, tx);

      // 9. Record TaskActivity
      await this.repo.recordActivity(
        {
          workspaceId,
          taskId,
          actorId: userId,
          eventType: 'UPDATED',
          metadata: {
            field: 'subtasks',
            action: 'SUBTASK_DELETED',
            subtaskId,
          },
        },
        tx
      );

      return { removedSubtaskId: subtaskId };
    });
  }

  /**
   * Lists comments for a task with pagination and anti-enumeration.
   */
  async listComments({
    workspaceId,
    projectId,
    taskId,
    userId,
    workspaceRole,
    query = {},
  }) {
    const project = await this.projectRepo.findById(workspaceId, projectId);
    if (!project) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);
    let projectMember = null;
    if (!isWsAdmin) {
      projectMember = await this.projectRepo.findMember(projectId, userId);
    }

    if (!canViewTasks(workspaceRole, projectMember?.role)) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    const task = await this.repo.findById(workspaceId, projectId, taskId);
    if (!task) {
      throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
    }

    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 100);
    const skip = (page - 1) * limit;
    const take = limit;

    const [comments, total] = await Promise.all([
      this.repo.listComments(workspaceId, taskId, { skip, take }),
      this.repo.countComments(workspaceId, taskId),
    ]);

    return {
      comments: comments.map(toTaskCommentDTO),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Concurrency-safe comment creation.
   * Lock hierarchy:
   *   1. workspaces (FOR KEY SHARE)
   *   2. projects (FOR UPDATE)
   *   3. workspace_members (FOR UPDATE)
   *   4. project_members (FOR UPDATE)
   *   5. tasks (FOR UPDATE)
   *   6. task_comments (INSERT)
   *   7. task_activities (INSERT with COMMENTED event)
   */
  async createComment({
    workspaceId,
    projectId,
    taskId,
    userId,
    workspaceRole: _workspaceRole,
    data,
  }) {
    return executeTransaction(async tx => {
      // 1. Lock workspace (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock project (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot comment on tasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot comment on tasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Lock workspace_members
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Lock project_members
      let currentProjectRole = null;
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(currentWorkspaceRole);

      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      if (!isWsAdmin && !currentProjectRole) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      assertCanCreateComment(currentWorkspaceRole, currentProjectRole);

      // 5. Lock parent task row (FOR UPDATE)
      const taskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      // 6. Insert comment
      const comment = await this.repo.createComment(
        {
          workspaceId,
          taskId,
          authorId: userId,
          content: data.content.trim(),
        },
        tx
      );

      // 7. Record TaskActivity COMMENTED atomically (minimal metadata; never log raw comment content)
      await this.repo.recordActivity(
        {
          workspaceId,
          taskId,
          actorId: userId,
          eventType: 'COMMENTED',
          metadata: {
            commentId: comment.id,
          },
        },
        tx
      );

      return toTaskCommentDTO(comment);
    });
  }

  /**
   * Concurrency-safe comment update.
   */
  async updateComment({
    workspaceId,
    projectId,
    taskId,
    commentId,
    userId,
    workspaceRole: _workspaceRole,
    data,
  }) {
    return executeTransaction(async tx => {
      // 1. Lock workspace (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock project (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot edit comments in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot edit comments in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Lock workspace_members
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Lock project_members
      let currentProjectRole = null;
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(currentWorkspaceRole);

      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      if (!isWsAdmin && !currentProjectRole) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      // 5. Lock parent task row (FOR UPDATE)
      const taskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      // 6. Find comment scoped by workspaceId, taskId, and commentId
      const currentComment = await this.repo.findComment(
        workspaceId,
        taskId,
        commentId,
        tx
      );
      if (!currentComment) {
        throw AppError.notFound('Comment not found.', 'COMMENT_NOT_FOUND');
      }

      // 7. Verify author and editing window
      assertCanEditComment({
        workspaceRole: currentWorkspaceRole,
        projectMemberRole: currentProjectRole,
        authorId: currentComment.authorId,
        userId,
        createdAt: currentComment.createdAt,
      });

      // 8. Update comment content (skip write if unchanged)
      const trimmedContent = data.content.trim();
      if (trimmedContent === currentComment.content) {
        return toTaskCommentDTO(currentComment);
      }

      const updated = await this.repo.updateComment(
        workspaceId,
        taskId,
        commentId,
        {
          content: trimmedContent,
        },
        tx
      );

      await this.repo.recordActivity(
        {
          workspaceId,
          taskId,
          actorId: userId,
          eventType: 'COMMENT_EDITED',
          metadata: { commentId },
        },
        tx
      );

      return toTaskCommentDTO(updated);
    });
  }

  /**
   * Concurrency-safe comment deletion.
   */
  async deleteComment({
    workspaceId,
    projectId,
    taskId,
    commentId,
    userId,
    workspaceRole: _workspaceRole,
  }) {
    return executeTransaction(async tx => {
      // 1. Lock workspace (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock project (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot delete comments in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot delete comments in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Lock workspace_members
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Lock project_members
      let currentProjectRole = null;
      const isWsAdmin = ['OWNER', 'ADMIN'].includes(currentWorkspaceRole);

      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      if (!isWsAdmin && !currentProjectRole) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      // 5. Lock parent task row (FOR UPDATE)
      const taskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId"
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      // 6. Find comment scoped by workspaceId, taskId, and commentId
      const currentComment = await this.repo.findComment(
        workspaceId,
        taskId,
        commentId,
        tx
      );
      if (!currentComment) {
        throw AppError.notFound('Comment not found.', 'COMMENT_NOT_FOUND');
      }

      // 7. Verify deletion permissions (author or workspace OWNER/ADMIN or project LEAD)
      assertCanDeleteComment({
        workspaceRole: currentWorkspaceRole,
        projectMemberRole: currentProjectRole,
        authorId: currentComment.authorId,
        userId,
      });

      // 8. Delete comment and record audit event
      await this.repo.deleteComment(workspaceId, taskId, commentId, tx);

      await this.repo.recordActivity(
        {
          workspaceId,
          taskId,
          actorId: userId,
          eventType: 'COMMENT_DELETED',
          metadata: { commentId },
        },
        tx
      );

      return { removedCommentId: commentId };
    });
  }

  /**
   * Retrieves task activities timeline with pagination, actor profile projection, and 404 anti-enumeration.
   */
  async listTaskActivities({
    workspaceId,
    projectId,
    taskId,
    userId,
    workspaceRole,
    query = {},
  }) {
    // 1. Verify project exists in workspace
    const project = await this.projectRepo.findById(workspaceId, projectId);
    if (!project) {
      throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
    }

    // 2. Verify caller has visibility to project
    const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);
    let projectMember = null;
    if (!isWsAdmin) {
      projectMember = await this.projectRepo.findMember(projectId, userId);
    }

    assertCanViewTaskActivities(workspaceRole, projectMember?.role);

    // 3. Verify task exists in project and workspace
    const task = await this.repo.findById(workspaceId, projectId, taskId);
    if (!task) {
      throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
    }

    // 4. Retrieve paginated activities
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const [activities, total] = await Promise.all([
      this.repo.listActivities(workspaceId, taskId, { skip, take: limit }),
      this.repo.countActivities(workspaceId, taskId),
    ]);

    return {
      activities: activities.map(toTaskActivityDTO),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Concurrency-safe task reordering and cross-status movement.
   * Lock hierarchy:
   *   1. workspaces (FOR KEY SHARE)
   *   2. projects (FOR UPDATE)
   *   3. workspace_members (FOR UPDATE)
   *   4. project_members (FOR UPDATE)
   *   5. tasks (FOR UPDATE in sorted order)
   */
  async reorderTask({
    workspaceId,
    projectId,
    taskId,
    userId,
    workspaceRole: _workspaceRole,
    data,
  }) {
    return executeTransaction(async tx => {
      // 1. Establish workspace lock (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces"
        WHERE "id" = ${workspaceId}::uuid
        FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock projects row FOR UPDATE (serializes status/position changes & checks lifecycle)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", key, status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const project = projectRows[0];

      // Validate project lifecycle status
      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot reorder tasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot reorder tasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 3. Revalidate actor's workspace membership under lock
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Revalidate actor's project membership under lock
      let currentProjectRole = null;

      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      assertCanReorderTask(currentWorkspaceRole, currentProjectRole);

      // Check self-anchor
      if (data.afterTaskId && data.afterTaskId === taskId) {
        throw AppError.badRequest(
          'A task cannot be positioned after itself.',
          'INVALID_REORDER_ANCHOR'
        );
      }

      // 5. Lock task rows in deterministic sorted order
      const taskIdsToLock = [taskId, data.afterTaskId].filter(Boolean).sort();
      const lockedTaskRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", "project_id" AS "projectId", status, position
        FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ANY(${taskIdsToLock}::uuid[])
        ORDER BY id ASC
        FOR UPDATE
      `;

      const currentTask = lockedTaskRows.find(t => t.id === taskId);
      if (!currentTask) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      const targetStatus = data.targetStatus || currentTask.status;

      // If anchor task specified, verify it exists, belongs to project, and has targetStatus
      if (data.afterTaskId) {
        const anchorTask = lockedTaskRows.find(t => t.id === data.afterTaskId);
        if (!anchorTask || anchorTask.status !== targetStatus) {
          throw AppError.conflict(
            'Anchor task not found in destination project and status column.',
            'TASK_ORDER_CONFLICT'
          );
        }
      }

      // 6. Retrieve all tasks in target status column
      let statusTasks = await this.repo.listTasksByStatus(
        workspaceId,
        projectId,
        targetStatus,
        tx
      );

      // 7. Check for no-op reorder
      if (targetStatus === currentTask.status) {
        if (data.afterTaskId === null) {
          if (statusTasks.length > 0 && statusTasks[0].id === taskId) {
            const taskDTO = await this.repo.findById(workspaceId, projectId, taskId, tx);
            return toTaskDTO(taskDTO);
          }
        } else if (data.afterTaskId !== undefined) {
          const anchorIndex = statusTasks.findIndex(t => t.id === data.afterTaskId);
          if (anchorIndex !== -1 && statusTasks[anchorIndex + 1]?.id === taskId) {
            const taskDTO = await this.repo.findById(workspaceId, projectId, taskId, tx);
            return toTaskDTO(taskDTO);
          }
        }
      }

      // Filter out current task from candidate destination list
      let otherTasks = statusTasks.filter(t => t.id !== taskId);

      // Helper to compute position and detect precision exhaustion or legacy invalid order
      const computePosition = (taskList, afterId) => {
        if (afterId === null || afterId === undefined) {
          if (taskList.length === 0) {
            return { position: 1000.0, rebalance: false };
          }
          const firstPos = taskList[0].position;
          if (firstPos <= 0 || firstPos < 1e-6) {
            return { rebalance: true };
          }
          const mid = firstPos / 2.0;
          if (!Number.isFinite(mid) || mid === 0 || firstPos - mid < 1e-9) {
            return { rebalance: true };
          }
          return { position: mid, rebalance: false };
        } else {
          const idx = taskList.findIndex(t => t.id === afterId);
          if (idx === -1) {
            throw AppError.conflict(
              'Anchor task not found in destination project and status column.',
              'TASK_ORDER_CONFLICT'
            );
          }
          const anchorPos = taskList[idx].position;
          if (idx === taskList.length - 1) {
            return { position: anchorPos + 1000.0, rebalance: false };
          }
          const nextPos = taskList[idx + 1].position;
          if (nextPos <= anchorPos || nextPos - anchorPos < 1e-9) {
            return { rebalance: true };
          }
          const mid = anchorPos + (nextPos - anchorPos) / 2.0;
          if (!Number.isFinite(mid) || mid === anchorPos || mid === nextPos) {
            return { rebalance: true };
          }
          return { position: mid, rebalance: false };
        }
      };

      let { position: newPosition, rebalance } = computePosition(
        otherTasks,
        data.afterTaskId === undefined && targetStatus !== currentTask.status
          ? (otherTasks[otherTasks.length - 1]?.id ?? null)
          : data.afterTaskId
      );

      // 8. Rebalance if precision exhausted or duplicate/inverted positions exist
      if (rebalance) {
        const rebalanceUpdates = otherTasks.map((t, idx) => ({
          id: t.id,
          position: (idx + 1) * 1000.0,
        }));
        await this.repo.batchUpdateTaskPositions(
          rebalanceUpdates,
          tx,
          workspaceId,
          projectId
        );
        otherTasks = otherTasks.map((t, idx) => ({
          ...t,
          position: (idx + 1) * 1000.0,
        }));
        const effectiveAfterId =
          data.afterTaskId === undefined && targetStatus !== currentTask.status
            ? (otherTasks[otherTasks.length - 1]?.id ?? null)
            : data.afterTaskId;
        const retry = computePosition(otherTasks, effectiveAfterId);
        newPosition = retry.position;
      }

      // 9. Apply task update
      const hasStatusChange = targetStatus !== currentTask.status;
      const updatedTask = await this.repo.updateTask(
        workspaceId,
        projectId,
        taskId,
        {
          status: targetStatus,
          position: newPosition,
        },
        tx
      );

      // 10. Record activities atomically
      if (hasStatusChange) {
        await this.repo.recordActivity(
          {
            workspaceId,
            taskId,
            actorId: userId,
            eventType: 'STATUS_CHANGED',
            metadata: {
              from: currentTask.status,
              to: targetStatus,
            },
          },
          tx
        );
      } else {
        await this.repo.recordActivity(
          {
            workspaceId,
            taskId,
            actorId: userId,
            eventType: 'UPDATED',
            metadata: {
              fields: ['position'],
            },
          },
          tx
        );
      }

      return toTaskDTO(updatedTask);
    });
  }

  /**
   * Deletes a task and its dependent records (cascade) under canonical lock hierarchy.
   * Permitted: Workspace OWNER/ADMIN or Project LEAD.
   */
  async deleteTask({ workspaceId, projectId, taskId, userId }) {
    return executeTransaction(async tx => {
      // 1. Workspace lock (FOR KEY SHARE)
      const wsRows = await tx.$queryRaw`
        SELECT id FROM "workspaces" WHERE "id" = ${workspaceId}::uuid FOR KEY SHARE
      `;
      if (!wsRows || wsRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Project lock (FOR UPDATE)
      const projectRows = await tx.$queryRaw`
        SELECT id, "workspace_id" AS "workspaceId", status
        FROM "projects"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${projectId}::uuid
        FOR UPDATE
      `;
      if (!projectRows || projectRows.length === 0) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }
      const project = projectRows[0];

      // 3. Workspace membership lock
      const memberRows = await tx.$queryRaw`
        SELECT role FROM "workspace_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (!memberRows || memberRows.length === 0) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }
      const currentWorkspaceRole = memberRows[0].role;

      // 4. Project membership lock BEFORE lifecycle state (anti-enumeration)
      let currentProjectRole = null;
      const projectMemberRows = await tx.$queryRaw`
        SELECT role FROM "project_members"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
        FOR UPDATE
      `;
      if (projectMemberRows && projectMemberRows.length > 0) {
        currentProjectRole = projectMemberRows[0].role;
      }

      assertCanDeleteTask(currentWorkspaceRole, currentProjectRole);

      if (project.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot delete tasks in an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (project.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot delete tasks in a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      // 5. Lock target task row
      const taskRows = await tx.$queryRaw`
        SELECT id, key FROM "tasks"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "id" = ${taskId}::uuid
        FOR UPDATE
      `;
      if (!taskRows || taskRows.length === 0) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      // 6. Delete task scoped by workspaceId & projectId (cascades assignees, subtasks, comments, activities, attachments)
      await this.repo.deleteTask(workspaceId, projectId, taskId, tx);

      return { deletedTaskId: taskId, key: taskRows[0].key };
    });
  }
}

export const taskService = new TaskService();
export default taskService;
