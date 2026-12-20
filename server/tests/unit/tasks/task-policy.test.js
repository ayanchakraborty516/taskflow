import { describe, it, expect } from 'vitest';
import {
  WorkspaceRoles,
  ProjectMemberRoles,
  canViewTasks,
  canCreateTask,
  assertCanCreateTask,
  canUpdateTaskStatus,
  canUpdateTaskDetails,
  assertCanUpdateTask,
  canManageTaskAssignees,
  assertCanManageTaskAssignees,
  canCreateSubtask,
  assertCanCreateSubtask,
  canUpdateSubtask,
  assertCanUpdateSubtask,
  canDeleteSubtask,
  assertCanDeleteSubtask,
  canCreateComment,
  assertCanCreateComment,
  canEditComment,
  assertCanEditComment,
  canDeleteComment,
  assertCanDeleteComment,
  canViewTaskActivities,
  assertCanViewTaskActivities,
  canReorderTask,
  assertCanReorderTask,
  COMMENT_EDIT_WINDOW_MS,
} from '../../../src/modules/tasks/task.policy.js';

describe('Unit: Task Authorization Policy', () => {
  describe('canViewTasks', () => {
    it('grants view access to Workspace OWNER and ADMIN across all projects', () => {
      expect(canViewTasks(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canViewTasks(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(canViewTasks(WorkspaceRoles.OWNER, ProjectMemberRoles.VIEWER)).toBe(true);
    });

    it('grants view access to project members (LEAD, CONTRIBUTOR, VIEWER)', () => {
      expect(canViewTasks(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(true);
      expect(canViewTasks(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)).toBe(
        true
      );
      expect(canViewTasks(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(true);
      expect(canViewTasks(WorkspaceRoles.VIEWER, ProjectMemberRoles.VIEWER)).toBe(true);
    });

    it('denies view access to non-project members for private projects', () => {
      expect(canViewTasks(WorkspaceRoles.MEMBER, null)).toBe(false);
      expect(canViewTasks(WorkspaceRoles.VIEWER, null)).toBe(false);
      expect(canViewTasks(null, null)).toBe(false);
    });
  });

  describe('canCreateTask & assertCanCreateTask', () => {
    it('grants task creation to Workspace OWNER and ADMIN', () => {
      expect(canCreateTask(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canCreateTask(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(() => assertCanCreateTask(WorkspaceRoles.OWNER, null)).not.toThrow();
    });

    it('grants task creation to Project LEAD and CONTRIBUTOR', () => {
      expect(canCreateTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(true);
      expect(canCreateTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)).toBe(
        true
      );
      expect(canCreateTask(WorkspaceRoles.VIEWER, ProjectMemberRoles.LEAD)).toBe(true);
      expect(canCreateTask(WorkspaceRoles.VIEWER, ProjectMemberRoles.CONTRIBUTOR)).toBe(
        true
      );
      expect(() =>
        assertCanCreateTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).not.toThrow();
    });

    it('denies task creation to Project VIEWER with 403 Forbidden', () => {
      expect(canCreateTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(false);
      expect(() =>
        assertCanCreateTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)
      ).toThrowError(/permission to create tasks/);
    });

    it('denies task creation to non-project workspace members with 404 anti-enumeration', () => {
      expect(canCreateTask(WorkspaceRoles.MEMBER, null)).toBe(false);
      expect(() => assertCanCreateTask(WorkspaceRoles.MEMBER, null)).toThrowError(
        /Project not found/
      );
    });
  });

  describe('canUpdateTaskStatus', () => {
    it('allows Workspace OWNER and ADMIN to update status', () => {
      expect(canUpdateTaskStatus(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canUpdateTaskStatus(WorkspaceRoles.ADMIN, null)).toBe(true);
    });

    it('allows Project LEAD and CONTRIBUTOR to update status', () => {
      expect(canUpdateTaskStatus(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(
        true
      );
      expect(
        canUpdateTaskStatus(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).toBe(true);
    });

    it('denies Project VIEWER from updating status', () => {
      expect(canUpdateTaskStatus(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(
        false
      );
    });
  });

  describe('canUpdateTaskDetails', () => {
    it('allows Workspace OWNER and ADMIN to update metadata regardless of reporter', () => {
      expect(canUpdateTaskDetails(WorkspaceRoles.OWNER, null, false)).toBe(true);
      expect(canUpdateTaskDetails(WorkspaceRoles.ADMIN, null, false)).toBe(true);
    });

    it('allows Project LEAD to update metadata regardless of reporter', () => {
      expect(
        canUpdateTaskDetails(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD, false)
      ).toBe(true);
    });

    it('allows Project CONTRIBUTOR to update metadata ONLY when reporter or assignee', () => {
      expect(
        canUpdateTaskDetails(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR, true)
      ).toBe(true);
      expect(
        canUpdateTaskDetails(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR, false)
      ).toBe(false);
    });

    it('denies Project VIEWER from updating metadata even if reporter', () => {
      expect(
        canUpdateTaskDetails(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER, true)
      ).toBe(false);
    });
  });

  describe('assertCanUpdateTask', () => {
    it('throws 404 when project visibility is missing', () => {
      expect(() =>
        assertCanUpdateTask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: null,
          isReporterOrAssignee: false,
          hasStatusChange: true,
          hasDetailsChange: false,
        })
      ).toThrowError(/Project not found/);
    });

    it('throws 403 when Project VIEWER attempts any update', () => {
      expect(() =>
        assertCanUpdateTask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.VIEWER,
          isReporterOrAssignee: true,
          hasStatusChange: true,
          hasDetailsChange: false,
        })
      ).toThrowError(/Viewers cannot modify tasks/);
    });

    it('allows Project CONTRIBUTOR to change status when not reporter', () => {
      expect(() =>
        assertCanUpdateTask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: false,
          hasStatusChange: true,
          hasDetailsChange: false,
        })
      ).not.toThrow();
    });

    it('throws 403 when Project CONTRIBUTOR attempts to edit title when not reporter or assignee', () => {
      expect(() =>
        assertCanUpdateTask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: false,
          hasStatusChange: false,
          hasDetailsChange: true,
        })
      ).toThrowError(/Contributors can only edit title/);
    });

    it('allows Project CONTRIBUTOR to edit details when reporter or assignee', () => {
      expect(() =>
        assertCanUpdateTask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: true,
          hasStatusChange: true,
          hasDetailsChange: true,
        })
      ).not.toThrow();
    });

    it('allows Workspace VIEWER with Project LEAD role to perform full task updates', () => {
      expect(() =>
        assertCanUpdateTask({
          workspaceRole: WorkspaceRoles.VIEWER,
          projectMemberRole: ProjectMemberRoles.LEAD,
          isReporterOrAssignee: false,
          hasStatusChange: true,
          hasDetailsChange: true,
        })
      ).not.toThrow();
    });
  });

  describe('canManageTaskAssignees & assertCanManageTaskAssignees', () => {
    it('grants assignment management to Workspace OWNER and ADMIN', () => {
      expect(canManageTaskAssignees(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canManageTaskAssignees(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(
        canManageTaskAssignees(WorkspaceRoles.OWNER, ProjectMemberRoles.VIEWER)
      ).toBe(true);
      expect(() =>
        assertCanManageTaskAssignees(WorkspaceRoles.OWNER, null)
      ).not.toThrow();
      expect(() =>
        assertCanManageTaskAssignees(WorkspaceRoles.ADMIN, null)
      ).not.toThrow();
    });

    it('grants assignment management to Project LEAD', () => {
      expect(canManageTaskAssignees(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(
        true
      );
      expect(canManageTaskAssignees(WorkspaceRoles.VIEWER, ProjectMemberRoles.LEAD)).toBe(
        true
      );
      expect(() =>
        assertCanManageTaskAssignees(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)
      ).not.toThrow();
    });

    it('denies assignment management to Project CONTRIBUTOR (403)', () => {
      expect(
        canManageTaskAssignees(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).toBe(false);
      expect(() =>
        assertCanManageTaskAssignees(
          WorkspaceRoles.MEMBER,
          ProjectMemberRoles.CONTRIBUTOR
        )
      ).toThrowError(/permission to manage task assignments/);
    });

    it('denies assignment management to Project VIEWER (403)', () => {
      expect(
        canManageTaskAssignees(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)
      ).toBe(false);
      expect(() =>
        assertCanManageTaskAssignees(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)
      ).toThrowError(/permission to manage task assignments/);
    });

    it('throws 404 anti-enumeration for non-project member', () => {
      expect(() =>
        assertCanManageTaskAssignees(WorkspaceRoles.MEMBER, null)
      ).toThrowError(/Project not found/);
    });
  });

  describe('Subtask Policies', () => {
    it('grants subtask creation to OWNER, ADMIN, LEAD, and CONTRIBUTOR', () => {
      expect(canCreateSubtask(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canCreateSubtask(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(canCreateSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(true);
      expect(
        canCreateSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).toBe(true);
      expect(() =>
        assertCanCreateSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).not.toThrow();
    });

    it('denies subtask creation to VIEWER (403)', () => {
      expect(canCreateSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(
        false
      );
      expect(() =>
        assertCanCreateSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)
      ).toThrowError(/permission to create subtasks/);
    });

    it('denies subtask creation to non-project member (404)', () => {
      expect(() => assertCanCreateSubtask(WorkspaceRoles.MEMBER, null)).toThrowError(
        /Project not found/
      );
    });

    it('allows CONTRIBUTOR to toggle subtask completion even if not reporter/assignee', () => {
      expect(
        canUpdateSubtask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: false,
          hasTitleChange: false,
          hasCompletionChange: true,
        })
      ).toBe(true);
    });

    it('forbids CONTRIBUTOR from editing subtask title when not reporter or assignee (403)', () => {
      expect(
        canUpdateSubtask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: false,
          hasTitleChange: true,
          hasCompletionChange: false,
        })
      ).toBe(false);
      expect(() =>
        assertCanUpdateSubtask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: false,
          hasTitleChange: true,
          hasCompletionChange: false,
        })
      ).toThrowError(/Contributors can only edit subtask titles/);
    });

    it('allows CONTRIBUTOR to edit subtask title when reporter or assignee', () => {
      expect(
        canUpdateSubtask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: true,
          hasTitleChange: true,
          hasCompletionChange: true,
        })
      ).toBe(true);
      expect(() =>
        assertCanUpdateSubtask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: true,
          hasTitleChange: true,
          hasCompletionChange: true,
        })
      ).not.toThrow();
    });

    it('allows OWNER, ADMIN, and LEAD to delete subtasks', () => {
      expect(canDeleteSubtask(WorkspaceRoles.OWNER, null, false)).toBe(true);
      expect(canDeleteSubtask(WorkspaceRoles.ADMIN, null, false)).toBe(true);
      expect(
        canDeleteSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD, false)
      ).toBe(true);
    });

    it('allows CONTRIBUTOR to delete subtask only when reporter or assignee', () => {
      expect(
        canDeleteSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR, true)
      ).toBe(true);
      expect(
        canDeleteSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR, false)
      ).toBe(false);
      expect(() =>
        assertCanDeleteSubtask(
          WorkspaceRoles.MEMBER,
          ProjectMemberRoles.CONTRIBUTOR,
          false
        )
      ).toThrowError(/permission to delete this subtask/);
    });
  });

  describe('Comment Policies', () => {
    it('grants comment creation to OWNER, ADMIN, LEAD, and CONTRIBUTOR', () => {
      expect(canCreateComment(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canCreateComment(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(canCreateComment(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(true);
      expect(
        canCreateComment(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).toBe(true);
      expect(() =>
        assertCanCreateComment(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).not.toThrow();
    });

    it('denies comment creation to VIEWER (403)', () => {
      expect(canCreateComment(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(
        false
      );
      expect(() =>
        assertCanCreateComment(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)
      ).toThrowError(/permission to comment/);
    });

    it('allows author to edit comment within 15 minutes', () => {
      const recent = new Date(Date.now() - 5 * 60 * 1000); // 5 mins ago
      expect(
        canEditComment({
          authorId: 'user-1',
          userId: 'user-1',
          createdAt: recent,
        })
      ).toBe(true);
      expect(() =>
        assertCanEditComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          authorId: 'user-1',
          userId: 'user-1',
          createdAt: recent,
        })
      ).not.toThrow();
    });

    it('denies editing comment if author does not match (403)', () => {
      const recent = new Date(Date.now() - 5 * 60 * 1000);
      expect(
        canEditComment({
          authorId: 'user-1',
          userId: 'user-2',
          createdAt: recent,
        })
      ).toBe(false);
      expect(() =>
        assertCanEditComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          authorId: 'user-1',
          userId: 'user-2',
          createdAt: recent,
        })
      ).toThrowError(/only edit your own comments/);
    });

    it('denies editing comment after 15-minute window expires (400)', () => {
      const old = new Date(Date.now() - (COMMENT_EDIT_WINDOW_MS + 1000)); // 15 mins + 1 sec
      expect(
        canEditComment({
          authorId: 'user-1',
          userId: 'user-1',
          createdAt: old,
        })
      ).toBe(false);
      expect(() =>
        assertCanEditComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          authorId: 'user-1',
          userId: 'user-1',
          createdAt: old,
        })
      ).toThrowError(/only be edited within 15 minutes/);
    });

    it('allows author or moderators (LEAD, ADMIN, OWNER) to delete comment', () => {
      // Author can delete
      expect(
        canDeleteComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          authorId: 'user-1',
          userId: 'user-1',
        })
      ).toBe(true);

      // Lead can moderate
      expect(
        canDeleteComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.LEAD,
          authorId: 'user-1',
          userId: 'lead-user',
        })
      ).toBe(true);

      // Owner/Admin can moderate
      expect(
        canDeleteComment({
          workspaceRole: WorkspaceRoles.OWNER,
          projectMemberRole: null,
          authorId: 'user-1',
          userId: 'owner-user',
        })
      ).toBe(true);
    });

    it('forbids other contributors and viewers from deleting comments (403)', () => {
      expect(
        canDeleteComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          authorId: 'user-1',
          userId: 'other-contributor',
        })
      ).toBe(false);
      expect(() =>
        assertCanDeleteComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          authorId: 'user-1',
          userId: 'other-contributor',
        })
      ).toThrowError(/permission to delete this comment/);
    });
  });

  describe('canViewTaskActivities', () => {
    it('allows workspace OWNER, ADMIN, and project members to view activities', () => {
      expect(canViewTaskActivities(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canViewTaskActivities(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(canViewTaskActivities(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(
        true
      );
      expect(
        canViewTaskActivities(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).toBe(true);
      expect(
        canViewTaskActivities(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)
      ).toBe(true);
    });

    it('denies access to non-project workspace members and unauthenticated callers', () => {
      expect(canViewTaskActivities(WorkspaceRoles.MEMBER, null)).toBe(false);
      expect(canViewTaskActivities(null, null)).toBe(false);
      expect(() => assertCanViewTaskActivities(WorkspaceRoles.MEMBER, null)).toThrowError(
        /Project not found/
      );
    });
  });

  describe('canReorderTask & assertCanReorderTask', () => {
    it('allows workspace OWNER and ADMIN to reorder tasks', () => {
      expect(canReorderTask(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canReorderTask(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(() => assertCanReorderTask(WorkspaceRoles.OWNER, null)).not.toThrow();
    });

    it('allows project LEAD and CONTRIBUTOR to reorder tasks', () => {
      expect(canReorderTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(true);
      expect(canReorderTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)).toBe(
        true
      );
      expect(() =>
        assertCanReorderTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)
      ).not.toThrow();
      expect(() =>
        assertCanReorderTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).not.toThrow();
    });

    it('forbids project VIEWER from reordering tasks (403)', () => {
      expect(canReorderTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(
        false
      );
      expect(() =>
        assertCanReorderTask(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)
      ).toThrowError(/permission to reorder tasks/);
    });

    it('returns 404 anti-enumeration for non-project workspace members', () => {
      expect(canReorderTask(WorkspaceRoles.MEMBER, null)).toBe(false);
      expect(() => assertCanReorderTask(WorkspaceRoles.MEMBER, null)).toThrowError(
        /Project not found/
      );
    });
  });
});
