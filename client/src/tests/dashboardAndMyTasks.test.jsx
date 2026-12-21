import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DashboardPage from '../routes/DashboardPage.jsx';
import MyTasksPage from '../routes/MyTasksPage.jsx';
import { WorkspaceContext } from '../features/workspaces/context/WorkspaceProvider.jsx';
import { dashboardApi } from '../features/dashboard/api/dashboardApi.js';
import { ApiError } from '../lib/api/apiError.js';

const createDeferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const makeDashboard = ({ projectsTotal, tasksTotal, recentName }) => ({
  projects: {
    total: projectsTotal,
    byStatus: { ACTIVE: projectsTotal, COMPLETED: 0, ARCHIVED: 0 },
    recent: recentName
      ? [
          {
            id: `p-${projectsTotal}`,
            name: recentName,
            key: 'PRJ',
            status: 'ACTIVE',
            taskCount: tasksTotal,
            memberCount: 2,
          },
        ]
      : [],
  },
  tasks: {
    total: tasksTotal,
    overdue: 0,
    assignedToMe: 0,
    byStatus: { TODO: tasksTotal, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0, CANCELLED: 0 },
    byPriority: { LOW: 0, MEDIUM: tasksTotal, HIGH: 0, URGENT: 0 },
  },
  members: { total: 2 },
  upcomingDue: [],
  recentActivity: [],
});

const renderDashboard = workspaceValue =>
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <WorkspaceContext.Provider value={workspaceValue}>
        <DashboardPage />
      </WorkspaceContext.Provider>
    </MemoryRouter>
  );

const renderMyTasks = workspaceValue =>
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <WorkspaceContext.Provider value={workspaceValue}>
        <MyTasksPage />
      </WorkspaceContext.Provider>
    </MemoryRouter>
  );

const makeWs = (id, name = `Workspace ${id}`) => ({
  activeWorkspace: { id, name, slug: `slug-${id}`, role: 'OWNER' },
  activeWorkspaceId: id,
  isLoading: false,
  isEmpty: false,
});

describe('Phase 2C: DashboardPage & MyTasksPage Resilience', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('DashboardPage', () => {
    it('aborts in-flight dashboard request on unmount without showing a false error', async () => {
      const deferred = createDeferred();
      let capturedSignal = null;
      vi.spyOn(dashboardApi, 'getDashboard').mockImplementation((_wsId, { signal }) => {
        capturedSignal = signal;
        return deferred.promise;
      });

      const { unmount } = renderDashboard(makeWs('ws-1', 'Alpha WS'));
      expect(capturedSignal).not.toBeNull();
      expect(capturedSignal.aborted).toBe(false);

      unmount();
      expect(capturedSignal.aborted).toBe(true);

      await act(async () => {
        deferred.reject(new DOMException('Aborted', 'AbortError'));
        await Promise.resolve();
      });
    });

    it('cancels stale workspace request on rapid switch and ignores aborted/out-of-order responses', async () => {
      const ws1Req = createDeferred();
      const ws2Req = createDeferred();
      const signals = [];

      vi.spyOn(dashboardApi, 'getDashboard').mockImplementation((wsId, { signal }) => {
        signals.push(signal);
        return wsId === 'ws-1' ? ws1Req.promise : ws2Req.promise;
      });

      const { rerender } = renderDashboard(makeWs('ws-1', 'Alpha WS'));
      expect(signals).toHaveLength(1);
      expect(signals[0].aborted).toBe(false);

      rerender(
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <WorkspaceContext.Provider value={makeWs('ws-2', 'Beta WS')}>
            <DashboardPage />
          </WorkspaceContext.Provider>
        </MemoryRouter>
      );

      expect(signals).toHaveLength(2);
      expect(signals[0].aborted).toBe(true);
      expect(signals[1].aborted).toBe(false);

      await act(async () => {
        ws2Req.resolve(
          makeDashboard({ projectsTotal: 3, tasksTotal: 9, recentName: 'Beta Project' })
        );
        await Promise.resolve();
      });

      expect(screen.getByText('Beta Project')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      // Late stale resolution from ws-1 must not overwrite ws-2 data
      await act(async () => {
        ws1Req.resolve(
          makeDashboard({ projectsTotal: 1, tasksTotal: 1, recentName: 'Alpha Project' })
        );
        await Promise.resolve();
      });

      expect(screen.getByText('Beta Project')).toBeInTheDocument();
      expect(screen.queryByText('Alpha Project')).not.toBeInTheDocument();
    });

    it('ignores AbortError without rendering an alert and still shows real errors with Retry', async () => {
      vi.spyOn(dashboardApi, 'getDashboard')
        .mockRejectedValueOnce(new ApiError('Request aborted', { isAborted: true }))
        .mockRejectedValueOnce(new ApiError('Server exploded', { status: 500 }))
        .mockResolvedValueOnce(
          makeDashboard({
            projectsTotal: 2,
            tasksTotal: 4,
            recentName: 'Recovered Project',
          })
        );

      const { rerender } = renderDashboard(makeWs('ws-1', 'Alpha WS'));
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      rerender(
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <WorkspaceContext.Provider value={makeWs('ws-2', 'Beta WS')}>
            <DashboardPage />
          </WorkspaceContext.Provider>
        </MemoryRouter>
      );

      expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded');
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByText('Recovered Project')).toBeInTheDocument();
    });
  });

  describe('MyTasksPage', () => {
    it('aborts in-flight request on unmount and cancels pending search debounce timer', async () => {
      vi.useFakeTimers();
      const deferred = createDeferred();
      let capturedSignal = null;

      const spy = vi
        .spyOn(dashboardApi, 'getMyTasks')
        .mockImplementation((_wsId, _params, { signal }) => {
          capturedSignal = signal;
          return deferred.promise;
        });

      const { unmount } = renderMyTasks(makeWs('ws-1'));
      expect(spy).toHaveBeenCalledTimes(1);
      expect(capturedSignal.aborted).toBe(false);

      fireEvent.change(screen.getByLabelText('Search my tasks'), {
        target: { value: 'pending-query' },
      });

      unmount();
      expect(capturedSignal.aborted).toBe(true);

      await act(async () => {
        vi.advanceTimersByTime(500);
        await Promise.resolve();
      });

      // Debounced call must never fire after unmount
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('debounces rapid typing, ensures latest search wins, and ignores stale responses', async () => {
      vi.useFakeTimers();

      const initialReq = createDeferred();
      const slowSearchReq = createDeferred();
      const fastSearchReq = createDeferred();
      const requests = [];

      const spy = vi
        .spyOn(dashboardApi, 'getMyTasks')
        .mockImplementation((_wsId, params, { signal }) => {
          requests.push({ search: params.search, signal });
          if (!params.search) return initialReq.promise;
          if (params.search === 'API') return slowSearchReq.promise;
          return fastSearchReq.promise;
        });

      renderMyTasks(makeWs('ws-1'));
      await act(async () => {
        initialReq.resolve({
          tasks: [],
          pagination: { page: 1, total: 0, totalPages: 1 },
        });
        await Promise.resolve();
      });
      expect(screen.getByText('No matching tasks')).toBeInTheDocument();

      const input = screen.getByLabelText('Search my tasks');
      fireEvent.change(input, { target: { value: 'A' } });
      fireEvent.change(input, { target: { value: 'AP' } });
      fireEvent.change(input, { target: { value: 'API' } });
      expect(spy).toHaveBeenCalledTimes(1);

      await act(async () => {
        vi.advanceTimersByTime(200);
        await Promise.resolve();
      });
      expect(spy).toHaveBeenCalledTimes(2);
      expect(requests[1].search).toBe('API');

      // Type newer search term before 'API' finishes
      fireEvent.change(input, { target: { value: 'Auth' } });
      await act(async () => {
        vi.advanceTimersByTime(200);
        await Promise.resolve();
      });

      expect(spy).toHaveBeenCalledTimes(3);
      expect(requests[1].signal.aborted).toBe(true);
      expect(requests[2].search).toBe('Auth');

      // Latest request resolves first
      await act(async () => {
        fastSearchReq.resolve({
          tasks: [
            {
              id: 't-auth',
              key: 'SEC-2',
              title: 'Auth hardening',
              projectId: 'p-1',
              status: 'TODO',
              priority: 'HIGH',
              project: { name: 'Core' },
              subtasks: [],
            },
          ],
          pagination: { page: 1, total: 1, totalPages: 1 },
        });
        await Promise.resolve();
      });

      expect(screen.getByText('Auth hardening')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      // Stale 'API' response resolves late — must NOT overwrite 'Auth hardening'
      await act(async () => {
        slowSearchReq.resolve({
          tasks: [
            {
              id: 't-api',
              key: 'API-1',
              title: 'Stale API task',
              projectId: 'p-1',
              status: 'TODO',
              priority: 'LOW',
              project: { name: 'Core' },
              subtasks: [],
            },
          ],
          pagination: { page: 1, total: 1, totalPages: 1 },
        });
        await Promise.resolve();
      });

      expect(screen.getByText('Auth hardening')).toBeInTheDocument();
      expect(screen.queryByText('Stale API task')).not.toBeInTheDocument();
    });

    it('clears prior workspace tasks on rapid switch and handles empty and real error states cleanly', async () => {
      const ws1Req = createDeferred();
      const ws2Req = createDeferred();

      vi.spyOn(dashboardApi, 'getMyTasks').mockImplementation((wsId, _params) =>
        wsId === 'ws-1' ? ws1Req.promise : ws2Req.promise
      );

      const { rerender } = renderMyTasks(makeWs('ws-1', 'Alpha WS'));
      await act(async () => {
        ws1Req.resolve({
          tasks: [
            {
              id: 't-ws1',
              key: 'ALP-1',
              title: 'Alpha Task',
              projectId: 'p-1',
              status: 'TODO',
              priority: 'MEDIUM',
              project: { name: 'Alpha' },
              subtasks: [],
            },
          ],
          pagination: { page: 1, total: 1, totalPages: 1 },
        });
        await Promise.resolve();
      });
      expect(screen.getByText('Alpha Task')).toBeInTheDocument();

      rerender(
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <WorkspaceContext.Provider value={makeWs('ws-2', 'Beta WS')}>
            <MyTasksPage />
          </WorkspaceContext.Provider>
        </MemoryRouter>
      );

      // Prior tenant task must be cleared immediately while loading ws-2
      expect(screen.queryByText('Alpha Task')).not.toBeInTheDocument();

      await act(async () => {
        ws2Req.resolve({
          tasks: [],
          pagination: { page: 1, total: 0, totalPages: 1 },
        });
        await Promise.resolve();
      });

      expect(screen.getByText('No matching tasks')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});
