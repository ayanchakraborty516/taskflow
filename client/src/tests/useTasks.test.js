import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { taskApi } from '../features/tasks/api/taskApi.js';
import { useTasks } from '../features/tasks/hooks/useTasks.js';

describe('useTasks board updates', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps a newer server change when an optimistic move fails late', async () => {
    const original = { id: 'first', status: 'TODO' };
    const changed = { ...original, status: 'DONE', title: 'Finished elsewhere' };
    const list = vi
      .spyOn(taskApi, 'listTasks')
      .mockResolvedValueOnce({ tasks: [original] })
      .mockResolvedValue({ tasks: [changed] });
    let fail;
    vi.spyOn(taskApi, 'reorderTask').mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        })
    );

    const { result } = renderHook(() =>
      useTasks('project', { workspaceId: 'workspace' })
    );
    await waitFor(() => expect(result.current.tasks).toEqual([original]));
    let move;
    act(() => {
      move = result.current.reorderTask({ taskId: 'first', targetStatus: 'IN_PROGRESS' });
    });
    expect(result.current.tasks[0].status).toBe('IN_PROGRESS');

    act(() => {
      result.current.refresh();
      result.current.refresh();
    });
    await waitFor(() => expect(result.current.tasks).toEqual([changed]));
    expect(list).toHaveBeenCalledTimes(2);
    await act(async () => {
      fail(new Error('Conflict'));
      await expect(move).rejects.toThrow('Conflict');
    });
    expect(result.current.tasks).toEqual([changed]);
  });

  it('returns to the last remaining page after concurrent deletion', async () => {
    vi.spyOn(taskApi, 'listTasks')
      .mockResolvedValueOnce({
        tasks: [{ id: 'first' }],
        pagination: { page: 1, totalPages: 2 },
      })
      .mockResolvedValueOnce({
        tasks: [{ id: 'last' }],
        pagination: { page: 2, totalPages: 2 },
      })
      .mockResolvedValueOnce({ tasks: [], pagination: { page: 2, totalPages: 1 } })
      .mockResolvedValue({
        tasks: [{ id: 'first' }],
        pagination: { page: 1, totalPages: 1 },
      });
    const { result } = renderHook(() =>
      useTasks('project', { workspaceId: 'workspace', limit: 1 })
    );
    await waitFor(() => expect(result.current.tasks[0]?.id).toBe('first'));
    act(() => result.current.setPage(2));
    await waitFor(() => expect(result.current.tasks[0]?.id).toBe('last'));
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.tasks[0]?.id).toBe('first'));
    expect(result.current.page).toBe(1);
    expect(result.current.pagination.totalPages).toBe(1);
  });
});
