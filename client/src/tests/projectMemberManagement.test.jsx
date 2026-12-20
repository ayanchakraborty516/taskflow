import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ProjectMemberList from '../features/projects/components/ProjectMemberList.jsx';
import AddProjectMemberDialog from '../features/projects/components/AddProjectMemberDialog.jsx';
import ChangeProjectRoleDialog from '../features/projects/components/ChangeProjectRoleDialog.jsx';
import RemoveProjectMemberDialog from '../features/projects/components/RemoveProjectMemberDialog.jsx';
import LeaveProjectDialog from '../features/projects/components/LeaveProjectDialog.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { projectApi } from '../features/projects/api/projectApi.js';
import { workspaceApi } from '../features/workspaces/api/workspaceApi.js';

describe('Project Member Management, Roles & Administrative Recovery', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mockProject = {
    id: 'p-1',
    name: 'Atlas Project',
    key: 'ATL',
  };

  const mockMembers = [
    {
      userId: 'u-1',
      role: 'LEAD',
      user: { id: 'u-1', displayName: 'Alice', email: 'alice@test.com' },
    },
    {
      userId: 'u-2',
      role: 'CONTRIBUTOR',
      user: { id: 'u-2', displayName: 'Bob', email: 'bob@test.com' },
    },
  ];

  it('1. renders member list and action buttons for authorized managers', () => {
    render(
      <WorkspaceContext.Provider
        value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
      >
        <ProjectMemberList
          project={mockProject}
          members={mockMembers}
          leadsCount={1}
          workspaceRole="OWNER"
          currentUserId="u-1"
        />
      </WorkspaceContext.Provider>
    );

    expect(screen.getByText('Team Members (2)')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add member/i })).toBeInTheDocument();
  });

  it('2. renders Policy B Administrative Recovery banner when leadsCount is 0', () => {
    const zeroLeadMembers = [
      {
        userId: 'u-2',
        role: 'CONTRIBUTOR',
        user: { id: 'u-2', displayName: 'Bob', email: 'bob@test.com' },
      },
    ];

    render(
      <WorkspaceContext.Provider
        value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
      >
        <ProjectMemberList
          project={mockProject}
          members={zeroLeadMembers}
          leadsCount={0}
          workspaceRole="OWNER"
          currentUserId="u-admin"
        />
      </WorkspaceContext.Provider>
    );

    expect(
      screen.getByText(/Administrative Attention Needed: No Project Lead/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /appoint lead/i })).toBeInTheDocument();
  });

  it('3. AddProjectMemberDialog filters out existing members and adds new member', async () => {
    const mockWsMembers = [
      { userId: 'u-1', displayName: 'Alice', email: 'alice@test.com' },
      { userId: 'u-2', displayName: 'Bob', email: 'bob@test.com' },
      { userId: 'u-3', displayName: 'Charlie', email: 'charlie@test.com' },
    ];

    vi.spyOn(workspaceApi, 'getWorkspaceMembers').mockResolvedValueOnce(mockWsMembers);
    const addSpy = vi.spyOn(projectApi, 'addProjectMember').mockResolvedValueOnce({
      userId: 'u-3',
      role: 'CONTRIBUTOR',
      user: mockWsMembers[2],
    });

    const onSuccessMock = vi.fn();

    render(
      <WorkspaceContext.Provider
        value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
      >
        <AddProjectMemberDialog
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={onSuccessMock}
          project={mockProject}
          existingMembers={mockMembers}
        />
      </WorkspaceContext.Provider>
    );

    // Charlie should be the only eligible member
    expect(await screen.findByText(/Charlie \(charlie@test\.com\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Alice \(alice@test\.com\)/i)).not.toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /^add member$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(addSpy).toHaveBeenCalledWith('ws-1', 'p-1', {
        userId: 'u-3',
        role: 'CONTRIBUTOR',
      });
      expect(onSuccessMock).toHaveBeenCalled();
    });
  });

  it('4. ChangeProjectRoleDialog blocks demoting the sole project lead', async () => {
    render(
      <WorkspaceContext.Provider
        value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
      >
        <ChangeProjectRoleDialog
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          project={mockProject}
          member={mockMembers[0]} // Alice, LEAD
          isLastLead={true}
        />
      </WorkspaceContext.Provider>
    );

    expect(screen.getByText('Change Member Role')).toBeInTheDocument();

    // Select CONTRIBUTOR
    const contributorRadio = screen.getByLabelText(/CONTRIBUTOR/i);
    fireEvent.click(contributorRadio);

    expect(
      screen.getByText(/This user is the only Lead in this project/i)
    ).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /update role/i });
    fireEvent.click(submitBtn);

    expect(
      await screen.findByText(/Cannot demote the sole Project Lead/i)
    ).toBeInTheDocument();
  });

  it('5. RemoveProjectMemberDialog removes contributor successfully', async () => {
    const removeSpy = vi
      .spyOn(projectApi, 'removeProjectMember')
      .mockResolvedValueOnce({ success: true });
    const onSuccessMock = vi.fn();

    render(
      <WorkspaceContext.Provider
        value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'OWNER' }}
      >
        <RemoveProjectMemberDialog
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={onSuccessMock}
          project={mockProject}
          member={mockMembers[1]} // Bob, CONTRIBUTOR
          isLastLead={false}
        />
      </WorkspaceContext.Provider>
    );

    expect(screen.getByText('Remove Project Member')).toBeInTheDocument();
    const removeBtn = screen.getByRole('button', { name: /^remove member$/i });
    fireEvent.click(removeBtn);

    await waitFor(() => {
      expect(removeSpy).toHaveBeenCalledWith('ws-1', 'p-1', 'u-2');
      expect(onSuccessMock).toHaveBeenCalledWith('u-2');
    });
  });

  it('6. LeaveProjectDialog warns and blocks sole lead from leaving', () => {
    render(
      <WorkspaceContext.Provider
        value={{ activeWorkspaceId: 'ws-1', currentUserRole: 'MEMBER' }}
      >
        <LeaveProjectDialog
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          project={mockProject}
          isLastLead={true}
        />
      </WorkspaceContext.Provider>
    );

    expect(
      screen.getByRole('heading', { level: 2, name: 'Leave Project' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Cannot Leave: Sole Project Lead/i)).toBeInTheDocument();

    const leaveBtn = screen.getByRole('button', { name: /^leave project$/i });
    expect(leaveBtn).toBeDisabled();
  });
});
