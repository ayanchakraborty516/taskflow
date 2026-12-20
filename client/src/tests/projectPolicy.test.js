import { describe, it, expect } from 'vitest';
import {
  WorkspaceRoles,
  ProjectMemberRoles,
  canCreateProject,
  canViewProject,
  canUpdateProject,
  canListProjectMembers,
  canManageProjectMembers,
  canChangeProjectStatus,
  canLeaveProject,
  getAllowedProjectMemberRoles,
} from '../features/projects/validation/projectPolicy.js';

describe('Project Policy & RBAC Evaluation', () => {
  describe('canCreateProject', () => {
    it('1. permits OWNER, ADMIN, and MEMBER to create projects', () => {
      expect(canCreateProject(WorkspaceRoles.OWNER)).toBe(true);
      expect(canCreateProject(WorkspaceRoles.ADMIN)).toBe(true);
      expect(canCreateProject(WorkspaceRoles.MEMBER)).toBe(true);
    });

    it('2. forbids VIEWER or missing role from creating projects', () => {
      expect(canCreateProject(WorkspaceRoles.VIEWER)).toBe(false);
      expect(canCreateProject(null)).toBe(false);
      expect(canCreateProject(undefined)).toBe(false);
    });
  });

  describe('canViewProject & canListProjectMembers', () => {
    it('1. permits workspace OWNER and ADMIN to view any project and roster', () => {
      expect(canViewProject(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canViewProject(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(canListProjectMembers(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canListProjectMembers(WorkspaceRoles.ADMIN, null)).toBe(true);
    });

    it('2. permits workspace MEMBER only if they are an assigned project member', () => {
      expect(canViewProject(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(true);
      expect(canViewProject(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)).toBe(
        true
      );
      expect(canViewProject(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(true);
      expect(canViewProject(WorkspaceRoles.MEMBER, null)).toBe(false);
    });

    it('3. permits workspace VIEWER only if assigned to the project', () => {
      expect(canViewProject(WorkspaceRoles.VIEWER, ProjectMemberRoles.VIEWER)).toBe(true);
      expect(canViewProject(WorkspaceRoles.VIEWER, null)).toBe(false);
    });
  });

  describe('canUpdateProject', () => {
    it('1. permits workspace OWNER, ADMIN, and project LEAD to update metadata', () => {
      expect(canUpdateProject(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canUpdateProject(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(canUpdateProject(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(true);
    });

    it('2. forbids CONTRIBUTOR, VIEWER, and non-leads from updating metadata', () => {
      expect(
        canUpdateProject(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).toBe(false);
      expect(canUpdateProject(WorkspaceRoles.MEMBER, ProjectMemberRoles.VIEWER)).toBe(
        false
      );
      expect(canUpdateProject(WorkspaceRoles.MEMBER, null)).toBe(false);
    });
  });

  describe('canManageProjectMembers & canChangeProjectStatus', () => {
    it('1. permits OWNER, ADMIN, and LEAD to manage members and status', () => {
      expect(canManageProjectMembers(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canManageProjectMembers(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(
        canManageProjectMembers(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)
      ).toBe(true);

      expect(canChangeProjectStatus(WorkspaceRoles.OWNER, null)).toBe(true);
      expect(canChangeProjectStatus(WorkspaceRoles.ADMIN, null)).toBe(true);
      expect(canChangeProjectStatus(WorkspaceRoles.MEMBER, ProjectMemberRoles.LEAD)).toBe(
        true
      );
    });

    it('2. forbids CONTRIBUTOR and VIEWER from managing members or status', () => {
      expect(
        canManageProjectMembers(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).toBe(false);
      expect(
        canChangeProjectStatus(WorkspaceRoles.MEMBER, ProjectMemberRoles.CONTRIBUTOR)
      ).toBe(false);
    });
  });

  describe('canLeaveProject', () => {
    it('1. forbids sole lead from leaving project', () => {
      expect(canLeaveProject(ProjectMemberRoles.LEAD, true)).toBe(false);
    });

    it('2. permits lead to leave if another lead exists', () => {
      expect(canLeaveProject(ProjectMemberRoles.LEAD, false)).toBe(true);
    });

    it('3. permits CONTRIBUTOR and VIEWER to leave anytime', () => {
      expect(canLeaveProject(ProjectMemberRoles.CONTRIBUTOR, false)).toBe(true);
      expect(canLeaveProject(ProjectMemberRoles.VIEWER, false)).toBe(true);
    });

    it('4. returns false if user has no project role', () => {
      expect(canLeaveProject(null, false)).toBe(false);
    });
  });

  describe('getAllowedProjectMemberRoles', () => {
    it('returns LEAD, CONTRIBUTOR, and VIEWER', () => {
      expect(getAllowedProjectMemberRoles()).toEqual(['LEAD', 'CONTRIBUTOR', 'VIEWER']);
    });
  });
});
