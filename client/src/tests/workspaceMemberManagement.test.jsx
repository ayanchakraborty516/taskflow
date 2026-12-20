import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ChangeMemberRoleDialog from '../features/workspaces/components/ChangeMemberRoleDialog.jsx';
import RemoveMemberDialog from '../features/workspaces/components/RemoveMemberDialog.jsx';
import LeaveWorkspaceDialog from '../features/workspaces/components/LeaveWorkspaceDialog.jsx';
import TransferOwnershipDialog from '../features/workspaces/components/TransferOwnershipDialog.jsx';
import WorkspaceSettingsTabs from '../features/workspaces/components/WorkspaceSettingsTabs.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { workspaceApi } from '../features/workspaces/api/workspaceApi.js';
import { ApiError } from '../lib/api/apiError.js';

describe('Workspace Member Management & Ownership Lifecycle', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('ChangeMemberRoleDialog', () => {
    it('1. OWNER can change role to ADMIN, MEMBER, or VIEWER', () => {
      const member = { userId: 'u-2', displayName: 'Bob', role: 'MEMBER' };

      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'OWNER' }}
        >
          <ChangeMemberRoleDialog
            isOpen={true}
            onClose={vi.fn()}
            member={member}
            workspaceId="ws-123"
          />
        </WorkspaceContext.Provider>
      );

      expect(screen.getByText('Change Member Role')).toBeInTheDocument();
      expect(screen.getByText('ADMIN')).toBeInTheDocument();
      expect(screen.getByText('VIEWER')).toBeInTheDocument();
    });

    it('2. submits role update and calls onSuccess', async () => {
      const member = { userId: 'u-2', displayName: 'Bob', role: 'MEMBER' };
      const updateSpy = vi
        .spyOn(workspaceApi, 'updateMemberRole')
        .mockResolvedValueOnce({ userId: 'u-2', role: 'ADMIN' });
      const onSuccessMock = vi.fn();
      const onCloseMock = vi.fn();

      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'OWNER' }}
        >
          <ChangeMemberRoleDialog
            isOpen={true}
            onClose={onCloseMock}
            onSuccess={onSuccessMock}
            member={member}
            workspaceId="ws-123"
          />
        </WorkspaceContext.Provider>
      );

      fireEvent.click(screen.getByLabelText(/admin/i));
      fireEvent.click(screen.getByRole('button', { name: /save role/i }));

      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith('ws-123', 'u-2', 'ADMIN');
      });
      expect(onSuccessMock).toHaveBeenCalled();
      expect(onCloseMock).toHaveBeenCalled();
    });
  });

  describe('RemoveMemberDialog', () => {
    it('1. renders removal impact confirmation and calls removeMember', async () => {
      const member = {
        userId: 'u-3',
        displayName: 'Charlie',
        email: 'charlie@example.com',
      };
      const removeSpy = vi
        .spyOn(workspaceApi, 'removeMember')
        .mockResolvedValueOnce({ memberId: 'u-3', removed: true });
      const onSuccessMock = vi.fn();

      render(
        <WorkspaceContext.Provider
          value={{
            activeWorkspaceId: 'ws-123',
            activeWorkspace: { name: 'Acme HQ' },
            currentUserRole: 'OWNER',
          }}
        >
          <RemoveMemberDialog
            isOpen={true}
            onClose={vi.fn()}
            onSuccess={onSuccessMock}
            member={member}
            workspaceId="ws-123"
            workspaceName="Acme HQ"
          />
        </WorkspaceContext.Provider>
      );

      expect(screen.getByRole('heading', { name: /remove member/i })).toBeInTheDocument();
      expect(screen.getByText(/immediately lose access/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /^remove member$/i }));

      await waitFor(() => {
        expect(removeSpy).toHaveBeenCalledWith('ws-123', 'u-3');
      });
      expect(onSuccessMock).toHaveBeenCalledWith('u-3');
    });
  });

  describe('LeaveWorkspaceDialog', () => {
    it('1. warns OWNER about sole owner restriction and calls leaveWorkspace', async () => {
      const leaveMock = vi.fn().mockResolvedValueOnce({ left: true });

      render(
        <WorkspaceContext.Provider
          value={{
            activeWorkspaceId: 'ws-123',
            activeWorkspace: { name: 'Acme HQ' },
            currentUserRole: 'OWNER',
            leaveWorkspace: leaveMock,
          }}
        >
          <LeaveWorkspaceDialog
            isOpen={true}
            onClose={vi.fn()}
            workspaceId="ws-123"
            workspaceName="Acme HQ"
          />
        </WorkspaceContext.Provider>
      );

      expect(screen.getByText(/Owner Notice:/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /^leave workspace$/i }));

      await waitFor(() => {
        expect(leaveMock).toHaveBeenCalledWith('ws-123');
      });
    });

    it('2. handles LAST_OWNER_CANNOT_LEAVE error with instructive message', async () => {
      const leaveMock = vi.fn().mockRejectedValueOnce(
        new ApiError('Last owner cannot leave', {
          status: 400,
          code: 'LAST_OWNER_CANNOT_LEAVE',
        })
      );

      render(
        <WorkspaceContext.Provider
          value={{
            activeWorkspaceId: 'ws-123',
            activeWorkspace: { name: 'Acme HQ' },
            currentUserRole: 'OWNER',
            leaveWorkspace: leaveMock,
          }}
        >
          <LeaveWorkspaceDialog
            isOpen={true}
            onClose={vi.fn()}
            workspaceId="ws-123"
            workspaceName="Acme HQ"
          />
        </WorkspaceContext.Provider>
      );

      fireEvent.click(screen.getByRole('button', { name: /^leave workspace$/i }));

      expect(
        await screen.findByText(
          'You are the last owner of this workspace. You must transfer ownership to another member before leaving.'
        )
      ).toBeInTheDocument();
    });
  });

  describe('TransferOwnershipDialog', () => {
    it('1. filters out current user and existing owners from target selection', () => {
      const members = [
        { userId: 'u-1', displayName: 'Owner Self', role: 'OWNER' },
        { userId: 'u-2', displayName: 'Alice Admin', role: 'ADMIN' },
        { userId: 'u-3', displayName: 'Bob Member', role: 'MEMBER' },
      ];

      render(
        <WorkspaceContext.Provider
          value={{
            activeWorkspaceId: 'ws-123',
            activeWorkspace: { name: 'Acme HQ' },
            currentUserRole: 'OWNER',
            transferOwnership: vi.fn(),
          }}
        >
          <TransferOwnershipDialog
            isOpen={true}
            onClose={vi.fn()}
            members={members}
            workspaceId="ws-123"
            workspaceName="Acme HQ"
          />
        </WorkspaceContext.Provider>
      );

      const select = screen.getByLabelText(/select new owner/i);
      const options = Array.from(select.querySelectorAll('option')).map(o => o.value);

      expect(options).toEqual(['u-2', 'u-3']);
      expect(options).not.toContain('u-1');
    });

    it('2. requires confirmation checkbox before enabling transfer button', async () => {
      const members = [{ userId: 'u-2', displayName: 'Alice Admin', role: 'ADMIN' }];
      const transferMock = vi.fn().mockResolvedValueOnce({
        target: { userId: 'u-2', role: 'OWNER' },
        actor: { userId: 'u-1', role: 'ADMIN' },
      });

      render(
        <WorkspaceContext.Provider
          value={{
            activeWorkspaceId: 'ws-123',
            activeWorkspace: { name: 'Acme HQ' },
            currentUserRole: 'OWNER',
            transferOwnership: transferMock,
          }}
        >
          <TransferOwnershipDialog
            isOpen={true}
            onClose={vi.fn()}
            members={members}
            workspaceId="ws-123"
            workspaceName="Acme HQ"
          />
        </WorkspaceContext.Provider>
      );

      const transferBtn = screen.getByRole('button', { name: /^transfer ownership$/i });
      expect(transferBtn).toBeDisabled();

      // Check confirmation box
      fireEvent.click(screen.getByRole('checkbox'));
      expect(transferBtn).not.toBeDisabled();

      fireEvent.click(transferBtn);

      await waitFor(() => {
        expect(transferMock).toHaveBeenCalledWith('ws-123', {
          targetUserId: 'u-2',
          demoteToRole: 'ADMIN',
        });
      });
    });
  });

  describe('WorkspaceSettingsTabs', () => {
    it('1. renders all 4 tabs for OWNER', () => {
      render(
        <WorkspaceContext.Provider
          value={{
            activeWorkspace: { id: 'ws-123', name: 'Acme HQ', slug: 'acme-hq' },
            activeWorkspaceId: 'ws-123',
            currentUserRole: 'OWNER',
            updateWorkspace: vi.fn(),
          }}
        >
          <WorkspaceSettingsTabs />
        </WorkspaceContext.Provider>
      );

      expect(screen.getByRole('tab', { name: /general/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /members/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /invitations/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /danger zone/i })).toBeInTheDocument();
    });

    it('2. hides Invitations tab for standard MEMBER role', () => {
      render(
        <WorkspaceContext.Provider
          value={{
            activeWorkspace: { id: 'ws-123', name: 'Acme HQ', slug: 'acme-hq' },
            activeWorkspaceId: 'ws-123',
            currentUserRole: 'MEMBER',
            updateWorkspace: vi.fn(),
          }}
        >
          <WorkspaceSettingsTabs />
        </WorkspaceContext.Provider>
      );

      expect(screen.getByRole('tab', { name: /general/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /members/i })).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: /invitations/i })).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /danger zone/i })).toBeInTheDocument();
    });

    it('3. switches tabs and displays corresponding panel', () => {
      render(
        <WorkspaceContext.Provider
          value={{
            activeWorkspace: { id: 'ws-123', name: 'Acme HQ', slug: 'acme-hq' },
            activeWorkspaceId: 'ws-123',
            currentUserRole: 'OWNER',
            updateWorkspace: vi.fn(),
          }}
        >
          <WorkspaceSettingsTabs />
        </WorkspaceContext.Provider>
      );

      fireEvent.click(screen.getByRole('tab', { name: /danger zone/i }));
      expect(
        screen.getByRole('button', { name: /transfer ownership/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /leave workspace/i })
      ).toBeInTheDocument();
    });
  });
});
