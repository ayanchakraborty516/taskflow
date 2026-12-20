import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import WorkspaceSwitcher from '../features/workspaces/components/WorkspaceSwitcher.jsx';
import CreateWorkspaceDialog from '../features/workspaces/components/CreateWorkspaceDialog.jsx';
import WorkspaceEmptyState from '../features/workspaces/components/WorkspaceEmptyState.jsx';
import WorkspaceMemberList from '../features/workspaces/components/WorkspaceMemberList.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { workspaceApi } from '../features/workspaces/api/workspaceApi.js';
import { ApiError } from '../lib/api/apiError.js';

describe('Workspace UI Components: Switcher, Dialog, Empty State & Member List', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('WorkspaceSwitcher', () => {
    it('1. renders active workspace name, initials, and role badge', () => {
      const mockContext = {
        workspaces: [{ id: 'ws-1', name: 'Acme Corp', slug: 'acme-corp', role: 'OWNER' }],
        activeWorkspace: {
          id: 'ws-1',
          name: 'Acme Corp',
          slug: 'acme-corp',
          role: 'OWNER',
        },
        activeWorkspaceId: 'ws-1',
        selectWorkspace: vi.fn(),
        isEmpty: false,
      };

      render(
        <WorkspaceContext.Provider value={mockContext}>
          <WorkspaceSwitcher />
        </WorkspaceContext.Provider>
      );

      expect(screen.getByText('Acme Corp')).toBeInTheDocument();
      expect(screen.getByText('acme-corp')).toBeInTheDocument();
      expect(screen.getByText('OWNER')).toBeInTheDocument();
      expect(screen.getByText('AC')).toBeInTheDocument();
    });

    it('2. opens dropdown on click and displays all workspaces and create action', () => {
      const mockContext = {
        workspaces: [
          { id: 'ws-1', name: 'Acme Corp', slug: 'acme-corp', role: 'OWNER' },
          { id: 'ws-2', name: 'Beta Labs', slug: 'beta-labs', role: 'MEMBER' },
        ],
        activeWorkspace: {
          id: 'ws-1',
          name: 'Acme Corp',
          slug: 'acme-corp',
          role: 'OWNER',
        },
        activeWorkspaceId: 'ws-1',
        selectWorkspace: vi.fn(),
        isEmpty: false,
      };

      render(
        <WorkspaceContext.Provider value={mockContext}>
          <WorkspaceSwitcher />
        </WorkspaceContext.Provider>
      );

      const triggerBtn = screen.getByRole('button', { name: /select workspace/i });
      expect(triggerBtn).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(triggerBtn);

      expect(triggerBtn).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('listbox', { name: /workspaces/i })).toBeInTheDocument();
      expect(screen.getByText('Workspaces (2)')).toBeInTheDocument();
      expect(screen.getByText('Beta Labs')).toBeInTheDocument();
      expect(screen.getByText('Create Workspace')).toBeInTheDocument();
    });

    it('3. switches active workspace when an option is clicked', () => {
      const selectWorkspaceMock = vi.fn();
      const mockContext = {
        workspaces: [
          { id: 'ws-1', name: 'Acme Corp', slug: 'acme-corp', role: 'OWNER' },
          { id: 'ws-2', name: 'Beta Labs', slug: 'beta-labs', role: 'MEMBER' },
        ],
        activeWorkspace: {
          id: 'ws-1',
          name: 'Acme Corp',
          slug: 'acme-corp',
          role: 'OWNER',
        },
        activeWorkspaceId: 'ws-1',
        selectWorkspace: selectWorkspaceMock,
        isEmpty: false,
      };

      render(
        <WorkspaceContext.Provider value={mockContext}>
          <WorkspaceSwitcher />
        </WorkspaceContext.Provider>
      );

      fireEvent.click(screen.getByRole('button', { name: /select workspace/i }));
      fireEvent.click(screen.getByText('Beta Labs'));

      expect(selectWorkspaceMock).toHaveBeenCalledWith('ws-2');
    });

    it('4. closes dropdown when Escape key is pressed', () => {
      const mockContext = {
        workspaces: [{ id: 'ws-1', name: 'Acme Corp', slug: 'acme-corp', role: 'OWNER' }],
        activeWorkspace: {
          id: 'ws-1',
          name: 'Acme Corp',
          slug: 'acme-corp',
          role: 'OWNER',
        },
        activeWorkspaceId: 'ws-1',
        selectWorkspace: vi.fn(),
        isEmpty: false,
      };

      render(
        <WorkspaceContext.Provider value={mockContext}>
          <WorkspaceSwitcher />
        </WorkspaceContext.Provider>
      );

      fireEvent.click(screen.getByRole('button', { name: /select workspace/i }));
      expect(screen.getByRole('listbox')).toBeInTheDocument();

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
  });

  describe('CreateWorkspaceDialog', () => {
    it('1. does not render when isOpen is false', () => {
      render(<CreateWorkspaceDialog isOpen={false} onClose={vi.fn()} />);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('2. renders accessible dialog and auto-generates slug from name input', () => {
      render(
        <WorkspaceContext.Provider value={{ createWorkspace: vi.fn() }}>
          <CreateWorkspaceDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
      expect(
        screen.getByRole('heading', { name: /create workspace/i })
      ).toBeInTheDocument();

      const nameInput = screen.getByLabelText(/workspace name/i);
      const slugInput = screen.getByLabelText(/workspace slug/i);

      fireEvent.change(nameInput, { target: { value: 'Delta Force Ops' } });

      expect(slugInput).toHaveValue('delta-force-ops');
    });

    it('3. stops auto-generating slug when slug input is manually edited', () => {
      render(
        <WorkspaceContext.Provider value={{ createWorkspace: vi.fn() }}>
          <CreateWorkspaceDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      const nameInput = screen.getByLabelText(/workspace name/i);
      const slugInput = screen.getByLabelText(/workspace slug/i);

      fireEvent.change(nameInput, { target: { value: 'Alpha' } });
      expect(slugInput).toHaveValue('alpha');

      // Manually edit slug
      fireEvent.change(slugInput, { target: { value: 'custom-slug' } });
      expect(slugInput).toHaveValue('custom-slug');

      // Now change name again: slug should remain custom-slug
      fireEvent.change(nameInput, { target: { value: 'Alpha Omega' } });
      expect(slugInput).toHaveValue('custom-slug');
    });

    it('4. displays client-side validation errors when submitting empty inputs', async () => {
      render(
        <WorkspaceContext.Provider value={{ createWorkspace: vi.fn() }}>
          <CreateWorkspaceDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      fireEvent.click(screen.getByRole('button', { name: /^create workspace$/i }));

      expect(await screen.findByText('Workspace name is required')).toBeInTheDocument();
      expect(await screen.findByText('Workspace slug is required')).toBeInTheDocument();
    });

    it('5. successfully creates workspace and invokes onSuccess and onClose', async () => {
      const createWorkspaceMock = vi.fn().mockResolvedValueOnce({
        id: 'ws-new',
        name: 'Gamma Team',
        slug: 'gamma-team',
      });
      const onCloseMock = vi.fn();
      const onSuccessMock = vi.fn();

      render(
        <WorkspaceContext.Provider value={{ createWorkspace: createWorkspaceMock }}>
          <CreateWorkspaceDialog
            isOpen={true}
            onClose={onCloseMock}
            onSuccess={onSuccessMock}
          />
        </WorkspaceContext.Provider>
      );

      fireEvent.change(screen.getByLabelText(/workspace name/i), {
        target: { value: 'Gamma Team' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^create workspace$/i }));

      await waitFor(() => {
        expect(createWorkspaceMock).toHaveBeenCalledWith({
          name: 'Gamma Team',
          slug: 'gamma-team',
        });
      });

      expect(onSuccessMock).toHaveBeenCalledWith({
        id: 'ws-new',
        name: 'Gamma Team',
        slug: 'gamma-team',
      });
      expect(onCloseMock).toHaveBeenCalled();
    });

    it('6. handles 409 SLUG_ALREADY_EXISTS conflict with inline error', async () => {
      const conflictError = new ApiError('Slug already exists', {
        status: 409,
        code: 'SLUG_ALREADY_EXISTS',
      });
      const createWorkspaceMock = vi.fn().mockRejectedValueOnce(conflictError);

      render(
        <WorkspaceContext.Provider value={{ createWorkspace: createWorkspaceMock }}>
          <CreateWorkspaceDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      fireEvent.change(screen.getByLabelText(/workspace name/i), {
        target: { value: 'Existing Team' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^create workspace$/i }));

      await screen.findByText(
        'A workspace with this slug already exists. Please choose a different slug.'
      );
    });

    it('7. handles 429 RATE_LIMIT_EXCEEDED with banner error', async () => {
      const rateLimitError = new ApiError('Too many requests', {
        status: 429,
        code: 'RATE_LIMIT_EXCEEDED',
      });
      const createWorkspaceMock = vi.fn().mockRejectedValueOnce(rateLimitError);

      render(
        <WorkspaceContext.Provider value={{ createWorkspace: createWorkspaceMock }}>
          <CreateWorkspaceDialog isOpen={true} onClose={vi.fn()} />
        </WorkspaceContext.Provider>
      );

      fireEvent.change(screen.getByLabelText(/workspace name/i), {
        target: { value: 'Spam Team' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^create workspace$/i }));

      await screen.findByText(
        'Too many workspace creation requests. Please try again in 15 minutes.'
      );
    });
  });

  describe('WorkspaceEmptyState', () => {
    it('1. renders empty state prompt and opens creation dialog on button click', () => {
      render(
        <WorkspaceContext.Provider value={{ createWorkspace: vi.fn() }}>
          <WorkspaceEmptyState />
        </WorkspaceContext.Provider>
      );

      expect(screen.getByText('No Workspaces Found')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /create your first workspace/i })
      ).toBeInTheDocument();

      fireEvent.click(
        screen.getByRole('button', { name: /create your first workspace/i })
      );

      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });

  describe('WorkspaceMemberList', () => {
    it('1. renders member list with display name, email, role badge, and joined date', async () => {
      const mockMembers = [
        {
          userId: 'u-1',
          displayName: 'Carol Danvers',
          email: 'carol@example.com',
          role: 'OWNER',
          joinedAt: '2026-01-15T00:00:00.000Z',
        },
        {
          userId: 'u-2',
          displayName: 'Peter Parker',
          email: 'peter@example.com',
          role: 'MEMBER',
          joinedAt: '2026-02-01T00:00:00.000Z',
        },
      ];

      vi.spyOn(workspaceApi, 'getWorkspaceMembers').mockResolvedValueOnce(mockMembers);

      render(
        <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-123' }}>
          <WorkspaceMemberList workspaceId="ws-123" />
        </WorkspaceContext.Provider>
      );

      await screen.findByText('Carol Danvers');
      expect(screen.getByText('carol@example.com')).toBeInTheDocument();
      expect(screen.getByText('OWNER')).toBeInTheDocument();
      expect(screen.getByText('Peter Parker')).toBeInTheDocument();
      expect(screen.getByText('MEMBER')).toBeInTheDocument();

      // Read-only invariant: No delete, remove, or invite buttons rendered
      expect(screen.queryByRole('button', { name: /remove/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /invite/i })).not.toBeInTheDocument();
    });

    it('2. handles error state with retry button', async () => {
      const serverError = new ApiError('Failed to fetch members', { status: 500 });
      vi.spyOn(workspaceApi, 'getWorkspaceMembers')
        .mockRejectedValueOnce(serverError)
        .mockResolvedValueOnce([
          {
            userId: 'u-1',
            displayName: 'Carol Danvers',
            email: 'carol@example.com',
            role: 'OWNER',
          },
        ]);

      render(
        <WorkspaceContext.Provider value={{ activeWorkspaceId: 'ws-123' }}>
          <WorkspaceMemberList workspaceId="ws-123" />
        </WorkspaceContext.Provider>
      );

      await screen.findByText('Failed to fetch members');
      const retryBtn = screen.getByRole('button', { name: /retry/i });

      fireEvent.click(retryBtn);

      await screen.findByText('Carol Danvers');
    });
  });
});
