import { describe, it, expect } from 'vitest';
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  workspaceParamsSchema,
  inviteMemberSchema,
  invitationTokenSchema,
  updateMemberRoleSchema,
  transferOwnershipSchema,
  invitationParamsSchema,
  memberParamsSchema,
} from '../../../src/modules/workspaces/workspace.validation.js';

describe('Unit: Workspace Validation Schemas', () => {
  describe('createWorkspaceSchema', () => {
    it('1. accepts valid name and slug', () => {
      const valid = {
        name: 'Acme Global',
        slug: 'acme-global',
      };
      const result = createWorkspaceSchema.safeParse(valid);
      expect(result.success).toBe(true);
      expect(result.data.name).toBe('Acme Global');
      expect(result.data.slug).toBe('acme-global');
    });

    it('2. accepts single-word slug with minimum 3 characters', () => {
      const result = createWorkspaceSchema.safeParse({
        name: 'Dev',
        slug: 'dev',
      });
      expect(result.success).toBe(true);
    });

    it('3. rejects slug with less than 3 characters', () => {
      const result = createWorkspaceSchema.safeParse({
        name: 'AB Team',
        slug: 'ab',
      });
      expect(result.success).toBe(false);
      expect(result.error.flatten().fieldErrors.slug).toBeDefined();
    });

    it('4. rejects slug with uppercase characters', () => {
      const result = createWorkspaceSchema.safeParse({
        name: 'Alpha Team',
        slug: 'Alpha-Team',
      });
      expect(result.success).toBe(false);
      expect(result.error.flatten().fieldErrors.slug).toBeDefined();
    });

    it('5. rejects slug with leading or trailing hyphens', () => {
      expect(
        createWorkspaceSchema.safeParse({ name: 'Alpha', slug: '-alpha' }).success
      ).toBe(false);
      expect(
        createWorkspaceSchema.safeParse({ name: 'Alpha', slug: 'alpha-' }).success
      ).toBe(false);
    });

    it('6. rejects slug with consecutive hyphens or spaces', () => {
      expect(
        createWorkspaceSchema.safeParse({ name: 'Alpha', slug: 'alpha--beta' }).success
      ).toBe(false);
      expect(
        createWorkspaceSchema.safeParse({ name: 'Alpha', slug: 'alpha beta' }).success
      ).toBe(false);
    });

    it('7. strictly rejects unknown fields (mass assignment guard)', () => {
      const payload = {
        name: 'Alpha Team',
        slug: 'alpha-team',
        role: 'OWNER',
        creatorId: '00000000-0000-0000-0000-000000000000',
      };
      const result = createWorkspaceSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('8. rejects empty or whitespace-only name', () => {
      expect(
        createWorkspaceSchema.safeParse({ name: '   ', slug: 'valid-slug' }).success
      ).toBe(false);
    });

    it('9. rejects name exceeding 64 characters', () => {
      expect(
        createWorkspaceSchema.safeParse({
          name: 'A'.repeat(65),
          slug: 'valid-slug',
        }).success
      ).toBe(false);
    });
  });

  describe('updateWorkspaceSchema', () => {
    it('1. accepts valid name update', () => {
      const result = updateWorkspaceSchema.safeParse({
        name: 'Renamed Workspace',
      });
      expect(result.success).toBe(true);
      expect(result.data.name).toBe('Renamed Workspace');
    });

    it('2. strictly rejects slug or other fields in update payload', () => {
      const result = updateWorkspaceSchema.safeParse({
        name: 'Valid Name',
        slug: 'new-slug',
      });
      expect(result.success).toBe(false);
    });

    it('3. rejects empty name in update', () => {
      expect(updateWorkspaceSchema.safeParse({ name: '' }).success).toBe(false);
      expect(updateWorkspaceSchema.safeParse({ name: '   ' }).success).toBe(false);
    });
  });

  describe('inviteMemberSchema', () => {
    it('1. accepts valid email and role', () => {
      const result = inviteMemberSchema.safeParse({
        email: 'collaborator@example.com',
        role: 'MEMBER',
      });
      expect(result.success).toBe(true);
      expect(result.data.email).toBe('collaborator@example.com');
      expect(result.data.role).toBe('MEMBER');
    });

    it('2. normalizes email to lowercase and trims whitespace', () => {
      const result = inviteMemberSchema.safeParse({
        email: '  User@Example.COM  ',
        role: 'VIEWER',
      });
      expect(result.success).toBe(true);
      expect(result.data.email).toBe('user@example.com');
    });

    it('3. rejects role OWNER', () => {
      const result = inviteMemberSchema.safeParse({
        email: 'user@example.com',
        role: 'OWNER',
      });
      expect(result.success).toBe(false);
    });

    it('4. rejects invalid email', () => {
      expect(
        inviteMemberSchema.safeParse({ email: 'not-an-email', role: 'MEMBER' }).success
      ).toBe(false);
    });

    it('5. strictly rejects unknown fields', () => {
      expect(
        inviteMemberSchema.safeParse({
          email: 'user@example.com',
          role: 'ADMIN',
          extra: true,
        }).success
      ).toBe(false);
    });
  });

  describe('invitationTokenSchema', () => {
    it('1. accepts valid 64-character token', () => {
      const token = 'a'.repeat(64);
      const result = invitationTokenSchema.safeParse({ token });
      expect(result.success).toBe(true);
      expect(result.data.token).toBe(token);
    });

    it('2. rejects token shorter than 32 characters', () => {
      expect(invitationTokenSchema.safeParse({ token: 'short' }).success).toBe(false);
    });

    it('3. rejects missing or non-string token', () => {
      expect(invitationTokenSchema.safeParse({}).success).toBe(false);
      expect(invitationTokenSchema.safeParse({ token: 12345 }).success).toBe(false);
    });
  });

  describe('updateMemberRoleSchema', () => {
    it('1. accepts valid roles ADMIN, MEMBER, VIEWER', () => {
      expect(updateMemberRoleSchema.safeParse({ role: 'ADMIN' }).success).toBe(true);
      expect(updateMemberRoleSchema.safeParse({ role: 'MEMBER' }).success).toBe(true);
      expect(updateMemberRoleSchema.safeParse({ role: 'VIEWER' }).success).toBe(true);
    });

    it('2. rejects role OWNER', () => {
      expect(updateMemberRoleSchema.safeParse({ role: 'OWNER' }).success).toBe(false);
    });

    it('3. rejects unknown fields', () => {
      expect(
        updateMemberRoleSchema.safeParse({ role: 'MEMBER', userId: '123' }).success
      ).toBe(false);
    });
  });

  describe('transferOwnershipSchema', () => {
    it('1. accepts valid targetUserId and default demoteToRole ADMIN', () => {
      const result = transferOwnershipSchema.safeParse({
        targetUserId: 'c1f4e3c2-8495-4eb8-a53f-a3964923e51a',
      });
      expect(result.success).toBe(true);
      expect(result.data.demoteToRole).toBe('ADMIN');
    });

    it('2. accepts explicit demoteToRole VIEWER', () => {
      const result = transferOwnershipSchema.safeParse({
        targetUserId: 'c1f4e3c2-8495-4eb8-a53f-a3964923e51a',
        demoteToRole: 'VIEWER',
      });
      expect(result.success).toBe(true);
      expect(result.data.demoteToRole).toBe('VIEWER');
    });

    it('3. rejects demoteToRole OWNER', () => {
      expect(
        transferOwnershipSchema.safeParse({
          targetUserId: 'c1f4e3c2-8495-4eb8-a53f-a3964923e51a',
          demoteToRole: 'OWNER',
        }).success
      ).toBe(false);
    });

    it('4. rejects invalid UUID for targetUserId', () => {
      expect(
        transferOwnershipSchema.safeParse({
          targetUserId: 'not-a-uuid',
        }).success
      ).toBe(false);
    });
  });

  describe('workspaceParamsSchema', () => {
    it('1. accepts valid UUID', () => {
      const result = workspaceParamsSchema.safeParse({
        workspaceId: 'c1f4e3c2-8495-4eb8-a53f-a3964923e51a',
      });
      expect(result.success).toBe(true);
    });

    it('2. rejects non-UUID strings', () => {
      expect(workspaceParamsSchema.safeParse({ workspaceId: 'not-a-uuid' }).success).toBe(
        false
      );
      expect(workspaceParamsSchema.safeParse({ workspaceId: '12345' }).success).toBe(
        false
      );
    });
  });

  describe('invitationParamsSchema & memberParamsSchema', () => {
    it('1. invitationParamsSchema validates workspaceId and invitationId', () => {
      expect(
        invitationParamsSchema.safeParse({
          workspaceId: 'c1f4e3c2-8495-4eb8-a53f-a3964923e51a',
          invitationId: 'd2f4e3c2-8495-4eb8-a53f-a3964923e51b',
        }).success
      ).toBe(true);
      expect(
        invitationParamsSchema.safeParse({
          workspaceId: 'invalid',
          invitationId: 'd2f4e3c2-8495-4eb8-a53f-a3964923e51b',
        }).success
      ).toBe(false);
    });

    it('2. memberParamsSchema validates workspaceId and userId', () => {
      expect(
        memberParamsSchema.safeParse({
          workspaceId: 'c1f4e3c2-8495-4eb8-a53f-a3964923e51a',
          userId: 'd2f4e3c2-8495-4eb8-a53f-a3964923e51b',
        }).success
      ).toBe(true);
      expect(
        memberParamsSchema.safeParse({
          workspaceId: 'c1f4e3c2-8495-4eb8-a53f-a3964923e51a',
          userId: 'invalid',
        }).success
      ).toBe(false);
    });
  });
});
