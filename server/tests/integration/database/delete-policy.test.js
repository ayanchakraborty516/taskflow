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

describe('Integration: Database Delete Policies & Referential Integrity', () => {
  const prisma = getTestPrisma();
  const workspaceRepo = new WorkspaceRepository(prisma);
  const projectRepo = new ProjectRepository(prisma);
  const taskRepo = new TaskRepository(prisma);
  const commentRepo = new CommentRepository(prisma);
  const userRepo = new UserRepository(prisma);

  let creator;
  let ws;
  let project;
  let task;

  beforeEach(async () => {
    await cleanTestDatabase();

    creator = await userRepo.createUser({
      email: 'creator@example.com',
      displayName: 'Creator User',
    });

    ws = await workspaceRepo.createWorkspace({
      name: 'Delete Policy Workspace',
      slug: 'del-policy-ws',
      creatorId: creator.id,
    });

    project = await projectRepo.createProject({
      workspaceId: ws.id,
      name: 'Main Project',
      key: 'MAIN',
      creatorId: creator.id,
    });

    task = await taskRepo.createTask({
      workspaceId: ws.id,
      projectId: project.id,
      title: 'Important Task',
      reporterId: creator.id,
    });

    await taskRepo.createSubtask({
      workspaceId: ws.id,
      taskId: task.id,
      title: 'Subtask 1',
    });

    await commentRepo.addComment({
      workspaceId: ws.id,
      taskId: task.id,
      authorId: creator.id,
      content: 'Important comment',
    });
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('1. should RESTRICT deleting a user who is the creator of a workspace or reporter of a task', async () => {
    // Attempting to delete the creator must fail because workspaces.creatorId has onDelete: RESTRICT
    await expect(
      prisma.user.delete({
        where: { id: creator.id },
      })
    ).rejects.toThrow();
  });

  it('2. should CASCADE delete child tasks, subtasks, and comments when a project is deleted', async () => {
    // Delete project
    await prisma.project.delete({ where: { id: project.id } });

    // Verify tasks, subtasks, and comments were cascade deleted
    const tasks = await prisma.task.findMany({ where: { projectId: project.id } });
    const subtasks = await prisma.subtask.findMany({ where: { taskId: task.id } });
    const comments = await prisma.taskComment.findMany({ where: { taskId: task.id } });

    expect(tasks.length).toBe(0);
    expect(subtasks.length).toBe(0);
    expect(comments.length).toBe(0);

    // Workspace itself should still exist
    const wsInDb = await workspaceRepo.findById(ws.id);
    expect(wsInDb).not.toBeNull();
  });

  it('3. should CASCADE delete all projects and tasks when a workspace is deleted', async () => {
    // Delete workspace
    await prisma.workspace.delete({ where: { id: ws.id } });

    const projectsInDb = await prisma.project.findMany({ where: { workspaceId: ws.id } });
    const tasksInDb = await prisma.task.findMany({ where: { workspaceId: ws.id } });

    expect(projectsInDb.length).toBe(0);
    expect(tasksInDb.length).toBe(0);
  });
});
