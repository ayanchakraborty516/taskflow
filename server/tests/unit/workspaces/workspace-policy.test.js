import { describe, it, expect } from 'vitest';
import {
  WorkspaceRoles,
  WorkspacePermissions,
  hasPermission,
  assertPermission,
  canInviteRole,
  assertCanInviteRole,
  canManageMemberRole,
  assertCanManageMemberRole,
  canRemoveMember,
  assertCanRemoveMember,
  canRevokeInvitation,
  assertCanRevokeInvitation,
} from '../../../src/modules/workspaces/workspace.policy.js';

describe('Unit: Workspace RBAC Policy & Permissions', () => {
  describe('Basic Role Permissions', () => {
    it('1. OWNER role holds all workspace core permissions', () => {
      expect(
        hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.WORKSPACE_READ)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.WORKSPACE_UPDATE)
      ).toBe(true);
      expect(hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.MEMBER_LIST)).toBe(
        true
      );
      expect(
        hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.INVITATION_CREATE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.INVITATION_LIST)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.INVITATION_REVOKE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.MEMBER_UPDATE_ROLE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.MEMBER_REMOVE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.WORKSPACE_LEAVE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.OWNER, WorkspacePermissions.WORKSPACE_TRANSFER)
      ).toBe(true);
    });

    it('2. ADMIN role may update metadata, invite, manage non-admin members, but cannot transfer', () => {
      expect(
        hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.WORKSPACE_READ)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.WORKSPACE_UPDATE)
      ).toBe(true);
      expect(hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.MEMBER_LIST)).toBe(
        true
      );
      expect(
        hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.INVITATION_CREATE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.INVITATION_LIST)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.INVITATION_REVOKE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.MEMBER_UPDATE_ROLE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.MEMBER_REMOVE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.WORKSPACE_LEAVE)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.WORKSPACE_TRANSFER)
      ).toBe(false);
    });

    it('3. MEMBER role may read workspace, list members, and leave, but cannot manage others', () => {
      expect(
        hasPermission(WorkspaceRoles.MEMBER, WorkspacePermissions.WORKSPACE_READ)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.MEMBER, WorkspacePermissions.WORKSPACE_UPDATE)
      ).toBe(false);
      expect(hasPermission(WorkspaceRoles.MEMBER, WorkspacePermissions.MEMBER_LIST)).toBe(
        true
      );
      expect(
        hasPermission(WorkspaceRoles.MEMBER, WorkspacePermissions.INVITATION_CREATE)
      ).toBe(false);
      expect(
        hasPermission(WorkspaceRoles.MEMBER, WorkspacePermissions.INVITATION_LIST)
      ).toBe(false);
      expect(
        hasPermission(WorkspaceRoles.MEMBER, WorkspacePermissions.WORKSPACE_LEAVE)
      ).toBe(true);
    });

    it('4. VIEWER role may read workspace, list members, and leave, but cannot modify anything', () => {
      expect(
        hasPermission(WorkspaceRoles.VIEWER, WorkspacePermissions.WORKSPACE_READ)
      ).toBe(true);
      expect(
        hasPermission(WorkspaceRoles.VIEWER, WorkspacePermissions.WORKSPACE_UPDATE)
      ).toBe(false);
      expect(hasPermission(WorkspaceRoles.VIEWER, WorkspacePermissions.MEMBER_LIST)).toBe(
        true
      );
      expect(
        hasPermission(WorkspaceRoles.VIEWER, WorkspacePermissions.INVITATION_CREATE)
      ).toBe(false);
      expect(
        hasPermission(WorkspaceRoles.VIEWER, WorkspacePermissions.WORKSPACE_LEAVE)
      ).toBe(true);
    });

    it('5. Invalid or unknown roles hold zero permissions', () => {
      expect(hasPermission('UNKNOWN', WorkspacePermissions.WORKSPACE_READ)).toBe(false);
      expect(hasPermission(null, WorkspacePermissions.WORKSPACE_READ)).toBe(false);
      expect(hasPermission(undefined, WorkspacePermissions.WORKSPACE_READ)).toBe(false);
      expect(hasPermission('', WorkspacePermissions.WORKSPACE_READ)).toBe(false);
    });

    it('6. assertPermission throws HTTP 403 AppError for unauthorized roles', () => {
      expect(() =>
        assertPermission(WorkspaceRoles.MEMBER, WorkspacePermissions.WORKSPACE_UPDATE)
      ).toThrowError(/permission/i);

      try {
        assertPermission(WorkspaceRoles.VIEWER, WorkspacePermissions.WORKSPACE_UPDATE);
        expect.fail('Should have thrown');
      } catch (err) {
        expect(err.statusCode).toBe(403);
        expect(err.code).toBe('INSUFFICIENT_PERMISSIONS');
      }
    });

    it('7. assertPermission succeeds without throwing for authorized roles', () => {
      expect(() =>
        assertPermission(WorkspaceRoles.OWNER, WorkspacePermissions.WORKSPACE_UPDATE)
      ).not.toThrow();
      expect(() =>
        assertPermission(WorkspaceRoles.ADMIN, WorkspacePermissions.WORKSPACE_UPDATE)
      ).not.toThrow();
    });
  });

  describe('Invitation Permissions (canInviteRole / assertCanInviteRole)', () => {
    it('prohibits direct invitation for OWNER role by any actor', () => {
      expect(canInviteRole(WorkspaceRoles.OWNER, WorkspaceRoles.OWNER)).toBe(false);
      expect(canInviteRole(WorkspaceRoles.ADMIN, WorkspaceRoles.OWNER)).toBe(false);
    });

    it('allows OWNER to invite ADMIN, MEMBER, VIEWER', () => {
      expect(canInviteRole(WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN)).toBe(true);
      expect(canInviteRole(WorkspaceRoles.OWNER, WorkspaceRoles.MEMBER)).toBe(true);
      expect(canInviteRole(WorkspaceRoles.OWNER, WorkspaceRoles.VIEWER)).toBe(true);
      expect(() =>
        assertCanInviteRole(WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN)
      ).not.toThrow();
    });

    it('allows ADMIN to invite MEMBER and VIEWER, but not ADMIN or OWNER', () => {
      expect(canInviteRole(WorkspaceRoles.ADMIN, WorkspaceRoles.MEMBER)).toBe(true);
      expect(canInviteRole(WorkspaceRoles.ADMIN, WorkspaceRoles.VIEWER)).toBe(true);
      expect(canInviteRole(WorkspaceRoles.ADMIN, WorkspaceRoles.ADMIN)).toBe(false);
      expect(() =>
        assertCanInviteRole(WorkspaceRoles.ADMIN, WorkspaceRoles.ADMIN)
      ).toThrowError(/cannot invite/i);
    });

    it('disallows MEMBER and VIEWER from inviting anyone', () => {
      expect(canInviteRole(WorkspaceRoles.MEMBER, WorkspaceRoles.MEMBER)).toBe(false);
      expect(canInviteRole(WorkspaceRoles.VIEWER, WorkspaceRoles.VIEWER)).toBe(false);
    });
  });

  describe('Member Role Management (canManageMemberRole / assertCanManageMemberRole)', () => {
    it('prohibits promoting anyone to OWNER or modifying an OWNER via role update', () => {
      expect(
        canManageMemberRole(
          WorkspaceRoles.OWNER,
          WorkspaceRoles.ADMIN,
          WorkspaceRoles.OWNER
        )
      ).toBe(false);
      expect(
        canManageMemberRole(
          WorkspaceRoles.OWNER,
          WorkspaceRoles.OWNER,
          WorkspaceRoles.ADMIN
        )
      ).toBe(false);
    });

    it('allows OWNER to change non-owner roles between ADMIN, MEMBER, VIEWER', () => {
      expect(
        canManageMemberRole(
          WorkspaceRoles.OWNER,
          WorkspaceRoles.MEMBER,
          WorkspaceRoles.ADMIN
        )
      ).toBe(true);
      expect(
        canManageMemberRole(
          WorkspaceRoles.OWNER,
          WorkspaceRoles.ADMIN,
          WorkspaceRoles.VIEWER
        )
      ).toBe(true);
    });

    it('allows ADMIN to change MEMBER to VIEWER and vice-versa, but not modify ADMIN', () => {
      expect(
        canManageMemberRole(
          WorkspaceRoles.ADMIN,
          WorkspaceRoles.MEMBER,
          WorkspaceRoles.VIEWER
        )
      ).toBe(true);
      expect(
        canManageMemberRole(
          WorkspaceRoles.ADMIN,
          WorkspaceRoles.VIEWER,
          WorkspaceRoles.MEMBER
        )
      ).toBe(true);
      expect(
        canManageMemberRole(
          WorkspaceRoles.ADMIN,
          WorkspaceRoles.MEMBER,
          WorkspaceRoles.ADMIN
        )
      ).toBe(false);
      expect(
        canManageMemberRole(
          WorkspaceRoles.ADMIN,
          WorkspaceRoles.ADMIN,
          WorkspaceRoles.MEMBER
        )
      ).toBe(false);
      expect(() =>
        assertCanManageMemberRole(
          WorkspaceRoles.ADMIN,
          WorkspaceRoles.ADMIN,
          WorkspaceRoles.MEMBER
        )
      ).toThrowError(/cannot change role/i);
    });
  });

  describe('Member Removal (canRemoveMember / assertCanRemoveMember)', () => {
    it('prohibits removing an OWNER directly', () => {
      expect(canRemoveMember(WorkspaceRoles.OWNER, WorkspaceRoles.OWNER)).toBe(false);
      expect(canRemoveMember(WorkspaceRoles.ADMIN, WorkspaceRoles.OWNER)).toBe(false);
    });

    it('allows OWNER to remove ADMIN, MEMBER, VIEWER', () => {
      expect(canRemoveMember(WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN)).toBe(true);
      expect(canRemoveMember(WorkspaceRoles.OWNER, WorkspaceRoles.MEMBER)).toBe(true);
      expect(canRemoveMember(WorkspaceRoles.OWNER, WorkspaceRoles.VIEWER)).toBe(true);
    });

    it('allows ADMIN to remove MEMBER and VIEWER, but not another ADMIN', () => {
      expect(canRemoveMember(WorkspaceRoles.ADMIN, WorkspaceRoles.MEMBER)).toBe(true);
      expect(canRemoveMember(WorkspaceRoles.ADMIN, WorkspaceRoles.VIEWER)).toBe(true);
      expect(canRemoveMember(WorkspaceRoles.ADMIN, WorkspaceRoles.ADMIN)).toBe(false);
      expect(() =>
        assertCanRemoveMember(WorkspaceRoles.ADMIN, WorkspaceRoles.ADMIN)
      ).toThrowError(/cannot remove/i);
    });

    it('disallows MEMBER and VIEWER from removing any member', () => {
      expect(canRemoveMember(WorkspaceRoles.MEMBER, WorkspaceRoles.MEMBER)).toBe(false);
      expect(canRemoveMember(WorkspaceRoles.VIEWER, WorkspaceRoles.VIEWER)).toBe(false);
    });
  });

  describe('Invitation Revocation (canRevokeInvitation / assertCanRevokeInvitation)', () => {
    it('allows OWNER to revoke invitations of any role', () => {
      expect(canRevokeInvitation(WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN)).toBe(true);
      expect(canRevokeInvitation(WorkspaceRoles.OWNER, WorkspaceRoles.MEMBER)).toBe(true);
      expect(canRevokeInvitation(WorkspaceRoles.OWNER, WorkspaceRoles.VIEWER)).toBe(true);
    });

    it('allows ADMIN to revoke MEMBER and VIEWER invitations, but not ADMIN invitations', () => {
      expect(canRevokeInvitation(WorkspaceRoles.ADMIN, WorkspaceRoles.MEMBER)).toBe(true);
      expect(canRevokeInvitation(WorkspaceRoles.ADMIN, WorkspaceRoles.VIEWER)).toBe(true);
      expect(canRevokeInvitation(WorkspaceRoles.ADMIN, WorkspaceRoles.ADMIN)).toBe(false);
      expect(() =>
        assertCanRevokeInvitation(WorkspaceRoles.ADMIN, WorkspaceRoles.ADMIN)
      ).toThrowError(/cannot revoke/i);
    });

    it('disallows MEMBER and VIEWER from revoking invitations', () => {
      expect(canRevokeInvitation(WorkspaceRoles.MEMBER, WorkspaceRoles.MEMBER)).toBe(
        false
      );
      expect(canRevokeInvitation(WorkspaceRoles.VIEWER, WorkspaceRoles.VIEWER)).toBe(
        false
      );
    });
  });
});
