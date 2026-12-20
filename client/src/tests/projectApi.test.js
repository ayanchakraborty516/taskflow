import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { projectApi } from '../features/projects/api/projectApi.js';
import { apiClient } from '../lib/api/apiClient.js';

describe('projectApi: Project API Client Service', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. createProject sends trimmed name, uppercase key, and description to POST /workspaces/:wsId/projects', async () => {
    const mockCreated = {
      id: 'proj-101',
      name: 'Mobile App',
      key: 'MA',
      description: 'Native mobile client',
      status: 'ACTIVE',
    };

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      project: mockCreated,
    });

    const result = await projectApi.createProject('ws-1', {
      name: '  Mobile App  ',
      key: '  ma  ',
      description: '  Native mobile client  ',
    });

    expect(postSpy).toHaveBeenCalledWith(
      '/workspaces/ws-1/projects',
      {
        name: 'Mobile App',
        key: 'MA',
        description: 'Native mobile client',
      },
      {}
    );
    expect(result).toEqual(mockCreated);
  });

  it('2. createProject throws error if workspaceId is missing', async () => {
    await expect(
      projectApi.createProject(null, { name: 'Test', key: 'TEST' })
    ).rejects.toThrow('Workspace ID is required.');
  });

  it('3. getProjects sends GET with query parameters for status and pagination', async () => {
    const mockList = [
      { id: 'proj-1', name: 'Alpha', key: 'ALP', status: 'ACTIVE' },
      { id: 'proj-2', name: 'Beta', key: 'BET', status: 'ACTIVE' },
    ];
    const mockPagination = { page: 1, limit: 20, total: 2, totalPages: 1 };

    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      projects: mockList,
      pagination: mockPagination,
    });

    const result = await projectApi.getProjects('ws-1', {
      status: 'ACTIVE',
      page: 1,
      limit: 20,
    });

    expect(getSpy).toHaveBeenCalledWith(
      '/workspaces/ws-1/projects?status=ACTIVE&page=1&limit=20',
      {}
    );
    expect(result.projects).toEqual(mockList);
    expect(result.pagination).toEqual(mockPagination);
  });

  it('4. getProject sends GET /workspaces/:wsId/projects/:projectId', async () => {
    const mockProj = { id: 'p-123', name: 'Design System', key: 'DS' };
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      project: mockProj,
    });

    const result = await projectApi.getProject('ws-1', 'p-123');
    expect(getSpy).toHaveBeenCalledWith('/workspaces/ws-1/projects/p-123', {});
    expect(result).toEqual(mockProj);
  });

  it('5. updateProject sends PATCH with trimmed fields', async () => {
    const mockUpdated = { id: 'p-123', name: 'New Name', description: 'Updated' };
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      project: mockUpdated,
    });

    const result = await projectApi.updateProject('ws-1', 'p-123', {
      name: '  New Name  ',
      description: '  Updated  ',
    });

    expect(patchSpy).toHaveBeenCalledWith(
      '/workspaces/ws-1/projects/p-123',
      { name: 'New Name', description: 'Updated' },
      {}
    );
    expect(result).toEqual(mockUpdated);
  });

  it('6. updateProjectStatus sends PATCH with status', async () => {
    const mockUpdated = { id: 'p-123', status: 'COMPLETED' };
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      project: mockUpdated,
    });

    const result = await projectApi.updateProjectStatus('ws-1', 'p-123', 'COMPLETED');
    expect(patchSpy).toHaveBeenCalledWith(
      '/workspaces/ws-1/projects/p-123/status',
      { status: 'COMPLETED' },
      {}
    );
    expect(result).toEqual(mockUpdated);
  });

  it('7. getProjectMembers sends GET /workspaces/:wsId/projects/:projectId/members', async () => {
    const mockMembers = [{ userId: 'u-1', role: 'LEAD' }];
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      members: mockMembers,
    });

    const result = await projectApi.getProjectMembers('ws-1', 'p-123');
    expect(getSpy).toHaveBeenCalledWith('/workspaces/ws-1/projects/p-123/members', {});
    expect(result.members).toEqual(mockMembers);
  });

  it('8. addProjectMember sends POST with userId and role', async () => {
    const mockMember = { userId: 'u-2', role: 'CONTRIBUTOR' };
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      member: mockMember,
    });

    const result = await projectApi.addProjectMember('ws-1', 'p-123', {
      userId: 'u-2',
      role: 'CONTRIBUTOR',
    });

    expect(postSpy).toHaveBeenCalledWith(
      '/workspaces/ws-1/projects/p-123/members',
      { userId: 'u-2', role: 'CONTRIBUTOR' },
      {}
    );
    expect(result).toEqual(mockMember);
  });

  it('9. updateProjectMemberRole sends PATCH with role', async () => {
    const mockMember = { userId: 'u-2', role: 'LEAD' };
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      member: mockMember,
    });

    const result = await projectApi.updateProjectMemberRole(
      'ws-1',
      'p-123',
      'u-2',
      'LEAD'
    );

    expect(patchSpy).toHaveBeenCalledWith(
      '/workspaces/ws-1/projects/p-123/members/u-2',
      { role: 'LEAD' },
      {}
    );
    expect(result).toEqual(mockMember);
  });

  it('10. removeProjectMember sends DELETE /workspaces/:wsId/projects/:pId/members/:uId', async () => {
    const delSpy = vi.spyOn(apiClient, 'delete').mockResolvedValueOnce({ success: true });

    const result = await projectApi.removeProjectMember('ws-1', 'p-123', 'u-2');
    expect(delSpy).toHaveBeenCalledWith(
      '/workspaces/ws-1/projects/p-123/members/u-2',
      {}
    );
    expect(result).toEqual({ success: true });
  });

  it('11. leaveProject sends POST /workspaces/:wsId/projects/:pId/leave', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ success: true });

    const result = await projectApi.leaveProject('ws-1', 'p-123');
    expect(postSpy).toHaveBeenCalledWith('/workspaces/ws-1/projects/p-123/leave', {}, {});
    expect(result).toEqual({ success: true });
  });
});
