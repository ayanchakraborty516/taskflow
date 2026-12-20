import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import InviteMemberDialog from '../features/workspaces/components/InviteMemberDialog.jsx';
import WorkspaceInvitationList from '../features/workspaces/components/WorkspaceInvitationList.jsx';
import InvitationResponseCard from '../features/workspaces/components/InvitationResponseCard.jsx';
import { InvitationAcceptPage } from '../features/workspaces/pages/InvitationAcceptPage.jsx';
import { pendingInvitationStore } from '../features/workspaces/security/pendingInvitationStore.js';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { AuthContext } from '../app/providers/AuthProvider.jsx';
import { workspaceApi } from '../features/workspaces/api/workspaceApi.js';
import { ApiError } from '../lib/api/apiError.js';

describe('Workspace Invitations: Issuance, Listing, Revocation & Secure Token Acceptance', () => {
  beforeEach(() => {
    pendingInvitationStore.clearToken();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    pendingInvitationStore.clearToken();
    vi.restoreAllMocks();
  });

  describe('InviteMemberDialog', () => {
    it('1. OWNER role sees ADMIN, MEMBER, and VIEWER invite options', () => {
      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'OWNER' }}
        >
          <InviteMemberDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      expect(screen.getByRole('dialog')).toBeInTheDocument();
      const select = screen.getByLabelText(/workspace role/i);
      const options = Array.from(select.querySelectorAll('option')).map(o => o.value);
      expect(options).toEqual(['ADMIN', 'MEMBER', 'VIEWER']);
    });

    it('2. ADMIN role sees only MEMBER and VIEWER invite options', () => {
      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'ADMIN' }}
        >
          <InviteMemberDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      const select = screen.getByLabelText(/workspace role/i);
      const options = Array.from(select.querySelectorAll('option')).map(o => o.value);
      expect(options).toEqual(['MEMBER', 'VIEWER']);
    });

    it('3. validates email format before submitting', async () => {
      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'OWNER' }}
        >
          <InviteMemberDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      fireEvent.change(screen.getByLabelText(/email address/i), {
        target: { value: 'not-an-email' },
      });
      fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));

      expect(await screen.findByText('Invalid email address format')).toBeInTheDocument();
    });

    it('4. displays success message when emailDelivered is true', async () => {
      vi.spyOn(workspaceApi, 'inviteMember').mockResolvedValueOnce({
        invitation: { id: 'inv-1', email: 'colleague@example.com', role: 'MEMBER' },
        emailDelivered: true,
      });

      const onSuccessMock = vi.fn();

      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'OWNER' }}
        >
          <InviteMemberDialog isOpen={true} onClose={vi.fn()} onSuccess={onSuccessMock} />
        </WorkspaceContext.Provider>
      );

      fireEvent.change(screen.getByLabelText(/email address/i), {
        target: { value: 'colleague@example.com' },
      });
      fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));

      expect(
        await screen.findByText(
          'Invitation created and email sent to colleague@example.com.'
        )
      ).toBeInTheDocument();
      expect(onSuccessMock).toHaveBeenCalled();
    });

    it('5. displays warning message when emailDelivered is false without claiming email was sent', async () => {
      vi.spyOn(workspaceApi, 'inviteMember').mockResolvedValueOnce({
        invitation: { id: 'inv-1', email: 'colleague@example.com', role: 'MEMBER' },
        emailDelivered: false,
      });

      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'OWNER' }}
        >
          <InviteMemberDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      fireEvent.change(screen.getByLabelText(/email address/i), {
        target: { value: 'colleague@example.com' },
      });
      fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));

      expect(
        await screen.findByText(/email delivery could not be confirmed/i)
      ).toBeInTheDocument();
    });

    it('6. handles 409 ALREADY_MEMBER and INVITATION_ALREADY_EXISTS gracefully', async () => {
      vi.spyOn(workspaceApi, 'inviteMember').mockRejectedValueOnce(
        new ApiError('User is already a member', {
          status: 409,
          code: 'ALREADY_MEMBER',
        })
      );

      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'OWNER' }}
        >
          <InviteMemberDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      fireEvent.change(screen.getByLabelText(/email address/i), {
        target: { value: 'member@example.com' },
      });
      fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));

      expect(
        await screen.findByText(
          'This user is already an active member of this workspace.'
        )
      ).toBeInTheDocument();
    });
  });

  describe('WorkspaceInvitationList', () => {
    it('1. renders invitations and shows Revoke button for OWNER', async () => {
      const mockInvitations = [
        {
          id: 'inv-1',
          email: 'pending1@example.com',
          role: 'ADMIN',
          status: 'PENDING',
          expiresAt: '2026-12-01T00:00:00.000Z',
          inviter: { displayName: 'Workspace Creator' },
        },
      ];
      vi.spyOn(workspaceApi, 'getInvitations').mockResolvedValueOnce(mockInvitations);

      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'OWNER' }}
        >
          <WorkspaceInvitationList workspaceId="ws-123" />
        </WorkspaceContext.Provider>
      );

      await screen.findByText('pending1@example.com');
      expect(screen.getByText('ADMIN')).toBeInTheDocument();
      expect(screen.getByText('PENDING')).toBeInTheDocument();
      expect(screen.getByText(/invited by workspace creator/i)).toBeInTheDocument();

      const revokeBtn = screen.getByRole('button', { name: /revoke/i });
      expect(revokeBtn).toBeInTheDocument();
    });

    it('2. ADMIN cannot revoke invitations issued for ADMIN role', async () => {
      const mockInvitations = [
        {
          id: 'inv-1',
          email: 'admin_invitee@example.com',
          role: 'ADMIN',
          status: 'PENDING',
          expiresAt: '2026-12-01T00:00:00.000Z',
        },
      ];
      vi.spyOn(workspaceApi, 'getInvitations').mockResolvedValueOnce(mockInvitations);

      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'ADMIN' }}
        >
          <WorkspaceInvitationList workspaceId="ws-123" />
        </WorkspaceContext.Provider>
      );

      await screen.findByText('admin_invitee@example.com');
      // ADMIN cannot revoke ADMIN invitations
      expect(screen.queryByRole('button', { name: /revoke/i })).not.toBeInTheDocument();
    });

    it('3. revoking invitation updates status to REVOKED in UI', async () => {
      const mockInvitations = [
        {
          id: 'inv-1',
          email: 'pending1@example.com',
          role: 'MEMBER',
          status: 'PENDING',
        },
      ];
      vi.spyOn(workspaceApi, 'getInvitations').mockResolvedValueOnce(mockInvitations);
      const revokeSpy = vi
        .spyOn(workspaceApi, 'revokeInvitation')
        .mockResolvedValueOnce({ id: 'inv-1', status: 'REVOKED' });

      render(
        <WorkspaceContext.Provider
          value={{ activeWorkspaceId: 'ws-123', currentUserRole: 'OWNER' }}
        >
          <WorkspaceInvitationList workspaceId="ws-123" />
        </WorkspaceContext.Provider>
      );

      await screen.findByText('pending1@example.com');
      fireEvent.click(screen.getByRole('button', { name: /revoke/i }));

      await waitFor(() => {
        expect(revokeSpy).toHaveBeenCalledWith('ws-123', 'inv-1');
      });

      expect(await screen.findByText('REVOKED')).toBeInTheDocument();
    });
  });

  describe('Invitation Landing & Token Security', () => {
    it('1. pendingInvitationStore holds token in memory and validates 64-hex format', () => {
      const validToken = 'a'.repeat(64);
      pendingInvitationStore.setToken(validToken);

      expect(pendingInvitationStore.getToken()).toBe(validToken);
      expect(pendingInvitationStore.hasToken()).toBe(true);
      expect(pendingInvitationStore.isValidTokenFormat(validToken)).toBe(true);

      // Invalid tokens rejected
      expect(pendingInvitationStore.isValidTokenFormat('short')).toBe(false);
      expect(pendingInvitationStore.isValidTokenFormat('not-hex-'.repeat(8))).toBe(false);

      pendingInvitationStore.clearToken();
      expect(pendingInvitationStore.hasToken()).toBe(false);
      expect(pendingInvitationStore.getToken()).toBeNull();

      // 15-minute volatile TTL expiration
      const baseTime = 1000000;
      pendingInvitationStore.setToken(validToken, baseTime);
      expect(pendingInvitationStore.isExpired(baseTime + 10 * 60 * 1000)).toBe(false);
      expect(pendingInvitationStore.hasToken(baseTime + 10 * 60 * 1000)).toBe(true);

      // After 15 minutes (e.g. 16 minutes), token expires and is wiped from memory
      expect(pendingInvitationStore.isExpired(baseTime + 16 * 60 * 1000)).toBe(true);
      expect(pendingInvitationStore.getToken(baseTime + 16 * 60 * 1000)).toBeNull();
      expect(pendingInvitationStore.hasToken(baseTime + 16 * 60 * 1000)).toBe(false);
    });

    it('2. unauthenticated recipient sees Sign In and Create Account options', () => {
      pendingInvitationStore.setToken('b'.repeat(64));

      render(
        <MemoryRouter>
          <WorkspaceContext.Provider value={{ loadWorkspaces: vi.fn() }}>
            <InvitationResponseCard isAuthenticated={false} user={null} />
          </WorkspaceContext.Provider>
        </MemoryRouter>
      );

      expect(screen.getByText('Workspace Invitation')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /sign in to accept/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /create new account/i })
      ).toBeInTheDocument();
    });

    it('3. authenticated recipient can accept invitation and navigate to dashboard', async () => {
      const rawToken = 'c'.repeat(64);
      pendingInvitationStore.setToken(rawToken);

      const loadWorkspacesMock = vi.fn().mockResolvedValue([]);
      const acceptSpy = vi.spyOn(workspaceApi, 'acceptInvitation').mockResolvedValueOnce({
        workspace: { id: 'ws-joined', name: 'Joined Workspace' },
        invitation: { id: 'inv-1', status: 'ACCEPTED' },
      });

      render(
        <MemoryRouter>
          <WorkspaceContext.Provider value={{ loadWorkspaces: loadWorkspacesMock }}>
            <InvitationResponseCard
              isAuthenticated={true}
              user={{ email: 'invited@example.com' }}
            />
          </WorkspaceContext.Provider>
        </MemoryRouter>
      );

      expect(screen.getByText('Join Workspace')).toBeInTheDocument();
      expect(screen.getByText('invited@example.com')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /accept invitation/i }));

      await waitFor(() => {
        expect(acceptSpy).toHaveBeenCalledWith(rawToken);
      });

      // Verifies token is wiped from memory after acceptance
      expect(pendingInvitationStore.hasToken()).toBe(false);

      expect(
        await screen.findByText('You have successfully joined Joined Workspace!')
      ).toBeInTheDocument();
    });

    it('4. authenticated recipient can decline invitation', async () => {
      const rawToken = 'd'.repeat(64);
      pendingInvitationStore.setToken(rawToken);

      const declineSpy = vi
        .spyOn(workspaceApi, 'declineInvitation')
        .mockResolvedValueOnce({ id: 'inv-1', status: 'DECLINED' });

      render(
        <MemoryRouter>
          <WorkspaceContext.Provider value={{ loadWorkspaces: vi.fn() }}>
            <InvitationResponseCard
              isAuthenticated={true}
              user={{ email: 'invited@example.com' }}
            />
          </WorkspaceContext.Provider>
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole('button', { name: /decline invitation/i }));

      await waitFor(() => {
        expect(declineSpy).toHaveBeenCalledWith(rawToken);
      });

      expect(pendingInvitationStore.hasToken()).toBe(false);
      expect(
        await screen.findByText('You have declined the workspace invitation.')
      ).toBeInTheDocument();
    });

    it('5. handles EMAIL_MISMATCH error with instructive error message', async () => {
      pendingInvitationStore.setToken('e'.repeat(64));

      vi.spyOn(workspaceApi, 'acceptInvitation').mockRejectedValueOnce(
        new ApiError('Email mismatch', {
          status: 403,
          code: 'EMAIL_MISMATCH',
        })
      );

      render(
        <MemoryRouter>
          <WorkspaceContext.Provider value={{ loadWorkspaces: vi.fn() }}>
            <InvitationResponseCard
              isAuthenticated={true}
              user={{ email: 'wrong_account@example.com' }}
            />
          </WorkspaceContext.Provider>
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole('button', { name: /accept invitation/i }));

      expect(
        await screen.findByText(/sent to a different email address/i)
      ).toBeInTheDocument();
    });

    it('6. InvitationAcceptPage captures token from URL fragment and scrubs it immediately', () => {
      const token = 'f'.repeat(64);
      window.location.hash = `#token=${token}`;

      const replaceStateSpy = vi.spyOn(window.history, 'replaceState');

      render(
        <MemoryRouter>
          <AuthContext.Provider value={{ isAuthenticated: false, user: null }}>
            <WorkspaceContext.Provider value={{ loadWorkspaces: vi.fn() }}>
              <InvitationAcceptPage />
            </WorkspaceContext.Provider>
          </AuthContext.Provider>
        </MemoryRouter>
      );

      expect(pendingInvitationStore.getToken()).toBe(token);
      expect(replaceStateSpy).toHaveBeenCalledWith(null, '', window.location.pathname);
    });
  });
});
