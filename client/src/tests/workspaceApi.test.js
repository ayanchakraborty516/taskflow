import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { workspaceApi } from '../features/workspaces/api/workspaceApi.js';
import { apiClient } from '../lib/api/apiClient.js';

describe('workspaceApi: Workspace API Client Service', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. createWorkspace sends trimmed name and lowercase slug to POST /workspaces', async () => {
    const mockCreated = {
      id: 'ws-101',
      name: 'Acme Corp',
      slug: 'acme-corp',
      role: 'OWNER',
    };

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      workspace: mockCreated,
    });

    const result = await workspaceApi.createWorkspace({
      name: '  Acme Corp  ',
      slug: '  ACME-CORP  ',
    });

    expect(postSpy).toHaveBeenCalledWith(
      '/workspaces',
      {
        name: 'Acme Corp',
        slug: 'acme-corp',
      },
      {}
    );
    expect(result).toEqual(mockCreated);
  });

  it('2. getMyWorkspaces sends GET /workspaces and returns workspaces array', async () => {
    const mockList = [
      { id: 'ws-1', name: 'Workspace 1', slug: 'ws-1', role: 'OWNER' },
      { id: 'ws-2', name: 'Workspace 2', slug: 'ws-2', role: 'MEMBER' },
    ];

    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      workspaces: mockList,
    });

    const result = await workspaceApi.getMyWorkspaces();

    expect(getSpy).toHaveBeenCalledWith('/workspaces', {});
    expect(result).toEqual(mockList);
  });

  it('3. getWorkspace sends GET /workspaces/:id and returns single workspace', async () => {
    const mockWs = { id: 'ws-123', name: 'Alpha', slug: 'alpha', role: 'ADMIN' };
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      workspace: mockWs,
    });

    const result = await workspaceApi.getWorkspace('ws-123');

    expect(getSpy).toHaveBeenCalledWith('/workspaces/ws-123', {});
    expect(result).toEqual(mockWs);
  });

  it('4. getWorkspace throws if workspaceId is missing', async () => {
    await expect(workspaceApi.getWorkspace('')).rejects.toThrow(
      'Workspace ID is required.'
    );
  });

  it('5. updateWorkspace sends PATCH /workspaces/:id with trimmed name', async () => {
    const mockUpdated = { id: 'ws-123', name: 'Alpha Renovated', slug: 'alpha' };
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      workspace: mockUpdated,
    });

    const result = await workspaceApi.updateWorkspace('ws-123', {
      name: '  Alpha Renovated  ',
    });

    expect(patchSpy).toHaveBeenCalledWith(
      '/workspaces/ws-123',
      { name: 'Alpha Renovated' },
      {}
    );
    expect(result).toEqual(mockUpdated);
  });

  it('6. updateWorkspace throws if workspaceId is missing', async () => {
    await expect(workspaceApi.updateWorkspace('', { name: 'New' })).rejects.toThrow(
      'Workspace ID is required.'
    );
  });

  it('7. getWorkspaceMembers sends GET /workspaces/:id/members', async () => {
    const mockMembers = [
      { userId: 'u-1', displayName: 'Alice', role: 'OWNER' },
      { userId: 'u-2', displayName: 'Bob', role: 'MEMBER' },
    ];
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      members: mockMembers,
    });

    const result = await workspaceApi.getWorkspaceMembers('ws-123');

    expect(getSpy).toHaveBeenCalledWith('/workspaces/ws-123/members', {});
    expect(result).toEqual(mockMembers);
  });

  it('8. forwards request options (e.g. AbortSignal) correctly', async () => {
    const controller = new AbortController();
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      workspaces: [],
    });

    await workspaceApi.getMyWorkspaces({ signal: controller.signal });

    expect(getSpy).toHaveBeenCalledWith('/workspaces', {
      signal: controller.signal,
    });
  });

  it('9. inviteMember sends POST /workspaces/:id/invitations with normalized email and role', async () => {
    const mockResponse = {
      invitation: { id: 'inv-1', email: 'alice@example.com', role: 'MEMBER' },
      emailDelivered: true,
    };
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce(mockResponse);

    const result = await workspaceApi.inviteMember('ws-123', {
      email: '  Alice@Example.COM  ',
      role: 'MEMBER',
    });

    expect(postSpy).toHaveBeenCalledWith(
      '/workspaces/ws-123/invitations',
      { email: 'alice@example.com', role: 'MEMBER' },
      {}
    );
    expect(result).toEqual(mockResponse);
  });

  it('10. getInvitations sends GET /workspaces/:id/invitations', async () => {
    const mockInvites = [{ id: 'inv-1', email: 'alice@example.com', role: 'MEMBER' }];
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      invitations: mockInvites,
    });

    const result = await workspaceApi.getInvitations('ws-123');

    expect(getSpy).toHaveBeenCalledWith('/workspaces/ws-123/invitations', {});
    expect(result).toEqual(mockInvites);
  });

  it('11. revokeInvitation sends DELETE /workspaces/:id/invitations/:invitationId', async () => {
    const mockRevoked = { id: 'inv-1', status: 'REVOKED' };
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValueOnce({
      invitation: mockRevoked,
    });

    const result = await workspaceApi.revokeInvitation('ws-123', 'inv-1');

    expect(deleteSpy).toHaveBeenCalledWith('/workspaces/ws-123/invitations/inv-1', {});
    expect(result).toEqual(mockRevoked);
  });

  it('12. acceptInvitation sends POST /workspaces/invitations/accept with raw token', async () => {
    const mockRes = {
      workspace: { id: 'ws-123', name: 'Alpha' },
      invitation: { id: 'inv-1', status: 'ACCEPTED' },
    };
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce(mockRes);

    const result = await workspaceApi.acceptInvitation('raw-token-123');

    expect(postSpy).toHaveBeenCalledWith(
      '/workspaces/invitations/accept',
      { token: 'raw-token-123' },
      {}
    );
    expect(result).toEqual(mockRes);
  });

  it('13. declineInvitation sends POST /workspaces/invitations/decline with raw token', async () => {
    const mockRes = { invitation: { id: 'inv-1', status: 'DECLINED' } };
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce(mockRes);

    const result = await workspaceApi.declineInvitation('raw-token-123');

    expect(postSpy).toHaveBeenCalledWith(
      '/workspaces/invitations/decline',
      { token: 'raw-token-123' },
      {}
    );
    expect(result).toEqual(mockRes.invitation);
  });

  it('14. updateMemberRole sends PATCH /workspaces/:id/members/:userId', async () => {
    const mockMember = { userId: 'u-2', role: 'ADMIN' };
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      member: mockMember,
    });

    const result = await workspaceApi.updateMemberRole('ws-123', 'u-2', 'ADMIN');

    expect(patchSpy).toHaveBeenCalledWith(
      '/workspaces/ws-123/members/u-2',
      { role: 'ADMIN' },
      {}
    );
    expect(result).toEqual(mockMember);
  });

  it('15. removeMember sends DELETE /workspaces/:id/members/:userId', async () => {
    const mockRes = { memberId: 'u-2', removed: true };
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValueOnce(mockRes);

    const result = await workspaceApi.removeMember('ws-123', 'u-2');

    expect(deleteSpy).toHaveBeenCalledWith('/workspaces/ws-123/members/u-2', {});
    expect(result).toEqual(mockRes);
  });

  it('16. leaveWorkspace sends POST /workspaces/:id/leave', async () => {
    const mockRes = { workspaceId: 'ws-123', left: true };
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce(mockRes);

    const result = await workspaceApi.leaveWorkspace('ws-123');

    expect(postSpy).toHaveBeenCalledWith('/workspaces/ws-123/leave', {}, {});
    expect(result).toEqual(mockRes);
  });

  it('17. transferOwnership sends POST /workspaces/:id/transfer-ownership', async () => {
    const mockRes = {
      target: { userId: 'u-2', role: 'OWNER' },
      actor: { userId: 'u-1', role: 'ADMIN' },
    };
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce(mockRes);

    const result = await workspaceApi.transferOwnership('ws-123', {
      targetUserId: 'u-2',
      demoteToRole: 'ADMIN',
    });

    expect(postSpy).toHaveBeenCalledWith(
      '/workspaces/ws-123/transfer-ownership',
      { targetUserId: 'u-2', demoteToRole: 'ADMIN' },
      {}
    );
    expect(result).toEqual(mockRes);
  });
});
