import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { WorkspaceRepository } from '../../../src/modules/workspaces/workspace.repository.js';
import { ProjectRepository } from '../../../src/modules/projects/project.repository.js';
import { TaskRepository } from '../../../src/modules/tasks/task.repository.js';
import { CommentRepository } from '../../../src/modules/comments/comment.repository.js';
import { UserRepository } from '../../../src/modules/users/user.repository.js';

describe('Integration: Task Management Data & Constraints', () => {
  const prisma = getTestPrisma();
  const workspaceRepo = new WorkspaceRepository(prisma);
  const projectRepo = new ProjectRepository(prisma);
  const taskRepo = new TaskRepository(prisma);
  const commentRepo = new CommentRepository(prisma);
  const userRepo = new UserRepository(prisma);

  let userA;
  let userB;
  let ws;
  let project;

  beforeEach(async () => {
    await cleanTestDatabase();

    userA = await userRepo.createUser({
      email: 'task.a@example.com',
      displayName: 'Task User A',
    });
    userB = await userRepo.createUser({
      email: 'task.b@example.com',
      displayName: 'Task User B',
    });

    ws = await workspaceRepo.createWorkspace({
      name: 'Task Workspace',
      slug: 'task-ws',
      creatorId: userA.id,
    });
    await workspaceRepo.addMember({
      workspaceId: ws.id,
      userId: userB.id,
      role: 'MEMBER',
    });

    project = await projectRepo.createProject({
      workspaceId: ws.id,
      name: 'Frontend Web App',
      key: 'WEB',
      creatorId: userA.id,
    });
    await projectRepo.addMember({
      workspaceId: ws.id,
      projectId: project.id,
      userId: userB.id,
      role: 'CONTRIBUTOR',
    });
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('1. should create tasks with sequential concurrency-safe keys (WEB-1, WEB-2)', async () => {
    const t1 = await taskRepo.createTask({
      workspaceId: ws.id,
      projectId: project.id,
      title: 'First Task',
      reporterId: userA.id,
    });

    const t2 = await taskRepo.createTask({
      workspaceId: ws.id,
      projectId: project.id,
      title: 'Second Task',
      reporterId: userA.id,
    });

    expect(t1.taskNumber).toBe(1);
    expect(t1.key).toBe('WEB-1');
    expect(t2.taskNumber).toBe(2);
    expect(t2.key).toBe('WEB-2');
  });

  it('2. should prevent duplicate task assignees for the same task', async () => {
    const task = await taskRepo.createTask({
      workspaceId: ws.id,
      projectId: project.id,
      title: 'Assignment Task',
      reporterId: userA.id,
    });

    // Assign userB
    await taskRepo.assignUser({
      workspaceId: ws.id,
      taskId: task.id,
      userId: userB.id,
    });

    // Duplicate assignment of userB to same task must fail
    await expect(
      taskRepo.assignUser({
        workspaceId: ws.id,
        taskId: task.id,
        userId: userB.id,
      })
    ).rejects.toThrow();
  });

  it('3. should support subtask creation, ordering, and cascade deletion', async () => {
    const task = await taskRepo.createTask({
      workspaceId: ws.id,
      projectId: project.id,
      title: 'Parent Task',
      reporterId: userA.id,
    });

    const sub1 = await taskRepo.createSubtask({
      workspaceId: ws.id,
      taskId: task.id,
      title: 'Step 1: Planning',
      position: 1,
    });

    const sub2 = await taskRepo.createSubtask({
      workspaceId: ws.id,
      taskId: task.id,
      title: 'Step 2: Execution',
      position: 2,
    });

    expect(sub1.id).toBeDefined();
    expect(sub2.id).toBeDefined();

    const fetched = await taskRepo.findById(ws.id, task.id);
    expect(fetched.subtasks.length).toBe(2);
    expect(fetched.subtasks[0].title).toBe('Step 1: Planning');

    // Delete task -> subtasks must cascade delete
    await prisma.task.delete({ where: { id: task.id } });
    const remainingSubtasks = await prisma.subtask.findMany({
      where: { taskId: task.id },
    });
    expect(remainingSubtasks.length).toBe(0);
  });

  it('4. should enforce check constraints (negative position or task number reject)', async () => {
    // Attempting task with negative position
    await expect(
      prisma.task.create({
        data: {
          workspaceId: ws.id,
          projectId: project.id,
          taskNumber: 99,
          key: 'WEB-99',
          title: 'Negative Position Task',
          reporterId: userA.id,
          position: -5,
        },
      })
    ).rejects.toThrow();

    // Attempting task with zero or negative task_number
    await expect(
      prisma.task.create({
        data: {
          workspaceId: ws.id,
          projectId: project.id,
          taskNumber: 0,
          key: 'WEB-0',
          title: 'Zero Task Number',
          reporterId: userA.id,
          position: 10,
        },
      })
    ).rejects.toThrow();
  });

  it('5. should record task comments and activities with composite integrity', async () => {
    const task = await taskRepo.createTask({
      workspaceId: ws.id,
      projectId: project.id,
      title: 'Commentable Task',
      reporterId: userA.id,
    });

    const comment = await commentRepo.addComment({
      workspaceId: ws.id,
      taskId: task.id,
      authorId: userB.id,
      content: 'LGTM! Looks good to proceed.',
    });
    expect(comment.id).toBeDefined();
    expect(comment.author.email).toBe(userB.email);

    const activity = await commentRepo.recordActivity({
      workspaceId: ws.id,
      taskId: task.id,
      actorId: userB.id,
      eventType: 'TASK_COMMENT_ADDED',
      metadata: { commentId: comment.id },
    });
    expect(activity.id).toBeDefined();
    expect(activity.eventType).toBe('TASK_COMMENT_ADDED');
  });
});
