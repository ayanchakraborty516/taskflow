import { describe, it, expect } from 'vitest';
import {
  WorkspaceRoles,
  ProjectMemberRoles,
  canViewTasks,
  canCreateTask,
  canUpdateTaskStatus,
  canUpdateTaskDetails,
  canManageTaskAssignees,
  canReorderTask,
  canCreateSubtask,
  canUpdateSubtask,
  canDeleteSubtask,
  canCreateComment,
  canEditComment,
  canDeleteComment,
} from '../features/tasks/utils/taskPolicy.js';

describe('Task Policy & RBAC Evaluation', () => {
  describe('canViewTasks', () => {
    it('1. permits workspace OWNER and ADMIN to view tasks regardless of project membership', () => {
      expect(canViewTasks(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canViewTasks(WorkspaceRoles.ADMIN, null)).toBe(true);
    });

    it('2. permits workspace MEMBER only if they have a project member role', () => {
      expect(canViewTasks(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(true);
      expect(canViewTasks(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)).toBe(
        true
      );
      expect(canViewTasks(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(true);
      expect(canViewTasks(WorkspaceRoles.MEMBER, null)).toBe(false);
      expect(canViewTasks(WorkspaceRoles.MEMBER, undefined)).toBe(false);
    });

    it('3. permits workspace VIEWER only if assigned to project', () => {
      expect(canViewTasks(WorkspaceRoles.VIEWER, ProjectMemberRoles.VIEWER)).toBe(true);
      expect(canViewTasks(WorkspaceRoles.VIEWER, null)).toBe(false);
    });
  });

  describe('canCreateTask, canUpdateTaskStatus, canReorderTask, canCreateSubtask, canCreateComment', () => {
    it('1. permits OWNER, ADMIN, LEAD, and CONTRIBUTOR', () => {
      [
        canCreateTask,
        canUpdateTaskStatus,
        canReorderTask,
        canCreateSubtask,
        canCreateComment,
      ].forEach(fn => {
        expect(fn(WorkspaceRoles.OWNER, null)).toBe(true);
        expect(fn(WorkspaceRoles.ADMIN, null)).toBe(true);
        expect(fn(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(true);
        expect(fn(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)).toBe(true);
      });
    });

    it('2. forbids VIEWER and unassigned members', () => {
      [
        canCreateTask,
        canUpdateTaskStatus,
        canReorderTask,
        canCreateSubtask,
        canCreateComment,
      ].forEach(fn => {
        expect(fn(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(false);
        expect(fn(WorkspaceRoles.VIEWER, ProjectMemberRoles.VIEWER)).toBe(false);
        expect(fn(WorkspaceRoles.MEMBER, null)).toBe(false);
        expect(fn(null, null)).toBe(false);
      });
    });
  });

  describe('canUpdateTaskDetails', () => {
    it('1. permits OWNER, ADMIN, and LEAD unconditionally', () => {
      expect(canUpdateTaskDetails(WorkspaceRoles.OWNER, null, false)).toBe(true);
      expect(canUpdateTaskDetails(WorkspaceRoles.ADMIN, null, false)).toBe(true);
      expect(
        canUpdateTaskDetails(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD, false)
      ).toBe(true);
    });

    it('2. permits CONTRIBUTOR only if they are reporter or assignee', () => {
      expect(
        canUpdateTaskDetails(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR, true)
      ).toBe(true);
      expect(
        canUpdateTaskDetails(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR, false)
      ).toBe(false);
    });

    it('3. forbids project VIEWER even if reporter or assignee', () => {
      expect(
        canUpdateTaskDetails(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER, true)
      ).toBe(false);
    });
  });

  describe('canManageTaskAssignees', () => {
    it('1. permits OWNER, ADMIN, and LEAD', () => {
      expect(canManageTaskAssignees(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canManageTaskAssignees(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(canManageTaskAssignees(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(
        true
      );
    });

    it('2. forbids CONTRIBUTOR and VIEWER', () => {
      expect(
        canManageTaskAssignees(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).toBe(false);
      expect(
        canManageTaskAssignees(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)
      ).toBe(false);
    });
  });

  describe('canUpdateSubtask', () => {
    it('1. permits OWNER, ADMIN, and LEAD for all updates', () => {
      expect(
        canUpdateSubtask({
          workspaceRole: WorkspaceRoles.OWNER,
          projectMemberRole: null,
          hasTitleChange: true,
        })
      ).toBe(true);
      expect(
        canUpdateSubtask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.LEAD,
          hasTitleChange: true,
        })
      ).toBe(true);
    });

    it('2. permits CONTRIBUTOR to toggle completion without being reporter/assignee', () => {
      expect(
        canUpdateSubtask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: false,
          hasTitleChange: false,
        })
      ).toBe(true);
    });

    it('3. requires CONTRIBUTOR to be reporter or assignee to rename subtask', () => {
      expect(
        canUpdateSubtask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: true,
          hasTitleChange: true,
        })
      ).toBe(true);
      expect(
        canUpdateSubtask({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          isReporterOrAssignee: false,
          hasTitleChange: true,
        })
      ).toBe(false);
    });
  });

  describe('canDeleteSubtask', () => {
    it('1. permits OWNER, ADMIN, and LEAD', () => {
      expect(canDeleteSubtask(WorkspaceRoles.OWNER, null, false)).toBe(true);
      expect(
        canDeleteSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD, false)
      ).toBe(true);
    });

    it('2. permits CONTRIBUTOR only if reporter or assignee', () => {
      expect(
        canDeleteSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR, true)
      ).toBe(true);
      expect(
        canDeleteSubtask(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR, false)
      ).toBe(false);
    });
  });

  describe('canEditComment & canDeleteComment', () => {
    it('1. permits author to edit comment within 15 minute window', () => {
      const recent = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      expect(
        canEditComment({
          authorId: 'user-1',
          userId: 'user-1',
          createdAt: recent,
        })
      ).toBe(true);
    });

    it('2. forbids author from editing comment after 15 minute window expires', () => {
      const old = new Date(Date.now() - 16 * 60 * 1000).toISOString();
      expect(
        canEditComment({
          authorId: 'user-1',
          userId: 'user-1',
          createdAt: old,
        })
      ).toBe(false);
    });

    it('3. forbids non-author from editing comment', () => {
      const recent = new Date().toISOString();
      expect(
        canEditComment({
          authorId: 'user-1',
          userId: 'user-2',
          createdAt: recent,
        })
      ).toBe(false);
    });

    it('4. permits OWNER, ADMIN, LEAD, or author to delete comment', () => {
      expect(
        canDeleteComment({
          workspaceRole: WorkspaceRoles.OWNER,
          projectMemberRole: null,
          authorId: 'user-2',
          userId: 'user-1',
        })
      ).toBe(true);

      expect(
        canDeleteComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.LEAD,
          authorId: 'user-2',
          userId: 'user-1',
        })
      ).toBe(true);

      expect(
        canDeleteComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          authorId: 'user-2',
          userId: 'user-2',
        })
      ).toBe(true);

      expect(
        canDeleteComment({
          workspaceRole: WorkspaceRoles.MEMBER,
          projectMemberRole: ProjectMemberRoles.CONTRIBUTOR,
          authorId: 'user-2',
          userId: 'user-3',
        })
      ).toBe(false);
    });
  });
});
