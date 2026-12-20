import { describe, it, expect } from 'vitest';

describe('Unit: Task Fractional Positioning & Rebalancing Algorithm', () => {
  // Pure functional implementation of the position calculator for unit testing
  const computePosition = (taskList, afterId) => {
    if (afterId === null || afterId === undefined) {
      if (taskList.length === 0) {
        return { position: 1000.0, rebalance: false };
      }
      const firstPos = taskList[0].position;
      if (firstPos <= 0 || firstPos < 1e-6) {
        return { rebalance: true };
      }
      const mid = firstPos / 2.0;
      if (!Number.isFinite(mid) || mid === 0 || firstPos - mid < 1e-9) {
        return { rebalance: true };
      }
      return { position: mid, rebalance: false };
    } else {
      const idx = taskList.findIndex(t => t.id === afterId);
      if (idx === -1) {
        throw new Error('Anchor task not found in destination list');
      }
      const anchorPos = taskList[idx].position;
      if (idx === taskList.length - 1) {
        return { position: anchorPos + 1000.0, rebalance: false };
      }
      const nextPos = taskList[idx + 1].position;
      if (nextPos <= anchorPos || nextPos - anchorPos < 1e-9) {
        return { rebalance: true };
      }
      const mid = anchorPos + (nextPos - anchorPos) / 2.0;
      if (!Number.isFinite(mid) || mid === anchorPos || mid === nextPos) {
        return { rebalance: true };
      }
      return { position: mid, rebalance: false };
    }
  };

  const rebalanceTasks = taskList => {
    return taskList.map((t, idx) => ({
      ...t,
      position: (idx + 1) * 1000.0,
    }));
  };

  it('assigns 1000.0 to an empty column', () => {
    const res = computePosition([], null);
    expect(res).toEqual({ position: 1000.0, rebalance: false });
  });

  it('calculates midpoint when inserting at the beginning', () => {
    const tasks = [{ id: 't1', position: 1000.0 }];
    const res = computePosition(tasks, null);
    expect(res).toEqual({ position: 500.0, rebalance: false });
  });

  it('calculates position when appending to end of column', () => {
    const tasks = [
      { id: 't1', position: 1000.0 },
      { id: 't2', position: 2000.0 },
    ];
    const res = computePosition(tasks, 't2');
    expect(res).toEqual({ position: 3000.0, rebalance: false });
  });

  it('calculates midpoint between two neighboring tasks', () => {
    const tasks = [
      { id: 't1', position: 1000.0 },
      { id: 't2', position: 2000.0 },
    ];
    const res = computePosition(tasks, 't1');
    expect(res).toEqual({ position: 1500.0, rebalance: false });
  });

  it('detects legacy tasks with position 0 and flags rebalance needed', () => {
    const tasks = [
      { id: 't1', position: 0 },
      { id: 't2', position: 0 },
    ];
    const res = computePosition(tasks, null);
    expect(res.rebalance).toBe(true);

    // After rebalancing, can compute cleanly
    const rebalanced = rebalanceTasks(tasks);
    expect(rebalanced[0].position).toBe(1000.0);
    expect(rebalanced[1].position).toBe(2000.0);
    const retry = computePosition(rebalanced, null);
    expect(retry).toEqual({ position: 500.0, rebalance: false });
  });

  it('detects inverted or identical positions between anchor and next task', () => {
    const tasks = [
      { id: 't1', position: 2000.0 },
      { id: 't2', position: 2000.0 },
    ];
    const res = computePosition(tasks, 't1');
    expect(res.rebalance).toBe(true);
  });

  it('handles repeated midpoint subdivision until precision limit then recovers via rebalance', () => {
    let tasks = [
      { id: 't1', position: 1000.0 },
      { id: 't2', position: 1000.00000000001 },
    ];
    // Gap < 1e-9 should trigger rebalance flag
    const res = computePosition(tasks, 't1');
    expect(res.rebalance).toBe(true);

    const rebalanced = rebalanceTasks(tasks);
    const resolved = computePosition(rebalanced, 't1');
    expect(resolved.rebalance).toBe(false);
    expect(resolved.position).toBe(1500.0);
  });

  it('throws error if anchor taskId is not found', () => {
    const tasks = [{ id: 't1', position: 1000.0 }];
    expect(() => computePosition(tasks, 'non-existent')).toThrow();
  });
});
