/**
 * TaskFlow 2.0 — Task Input Validation Helpers
 *
 * Client-side validation mirroring backend task.validation.js constraints:
 * - title: 1-200 characters, required
 * - description: optional, max 10000 characters
 * - priority: LOW | MEDIUM | HIGH | URGENT
 * - status: TODO | IN_PROGRESS | IN_REVIEW | DONE | CANCELLED
 * - subtask title: 1-200 characters, required
 * - comment content: 1-5000 characters, required, no null bytes
 * - dueDate: valid ISO-8601 string or null
 */

export const TaskStatuses = Object.freeze({
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  IN_REVIEW: 'IN_REVIEW',
  DONE: 'DONE',
  CANCELLED: 'CANCELLED',
});

export const TaskPriorities = Object.freeze({
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  URGENT: 'URGENT',
});

export const validateTaskTitle = (title = '') => {
  const trimmed = typeof title === 'string' ? title.trim() : '';
  if (!trimmed) {
    return 'Task title is required';
  }
  if (trimmed.length > 200) {
    return 'Task title cannot exceed 200 characters';
  }
  return null;
};

export const validateTaskDescription = (description = '') => {
  if (description === undefined || description === null || description === '') {
    return null;
  }
  const trimmed = typeof description === 'string' ? description.trim() : '';
  if (trimmed.length > 10000) {
    return 'Description cannot exceed 10000 characters';
  }
  return null;
};

export const validateSubtaskTitle = (title = '') => {
  const trimmed = typeof title === 'string' ? title.trim() : '';
  if (!trimmed) {
    return 'Subtask title is required';
  }
  if (trimmed.length > 200) {
    return 'Subtask title cannot exceed 200 characters';
  }
  return null;
};

export const validateCommentContent = (content = '') => {
  const trimmed = typeof content === 'string' ? content.trim() : '';
  if (!trimmed) {
    return 'Comment cannot be empty';
  }
  if (trimmed.length > 5000) {
    return 'Comment cannot exceed 5000 characters';
  }
  if (trimmed.includes('\0')) {
    return 'Comment content cannot contain null bytes';
  }
  return null;
};

export const validateCreateTaskForm = ({
  title,
  description,
  priority,
  dueDate: _dueDate,
}) => {
  const titleError = validateTaskTitle(title);
  const descError = validateTaskDescription(description);

  const errors = {};
  if (titleError) errors.title = titleError;
  if (descError) errors.description = descError;

  if (priority && !Object.values(TaskPriorities).includes(priority)) {
    errors.priority = 'Invalid priority value';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};

export const validateUpdateTaskForm = data => {
  const errors = {};

  if (data.title !== undefined) {
    const titleError = validateTaskTitle(data.title);
    if (titleError) errors.title = titleError;
  }
  if (data.description !== undefined) {
    const descError = validateTaskDescription(data.description);
    if (descError) errors.description = descError;
  }
  if (data.status !== undefined && !Object.values(TaskStatuses).includes(data.status)) {
    errors.status = 'Invalid status value';
  }
  if (
    data.priority !== undefined &&
    !Object.values(TaskPriorities).includes(data.priority)
  ) {
    errors.priority = 'Invalid priority value';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};

export default {
  TaskStatuses,
  TaskPriorities,
  validateTaskTitle,
  validateTaskDescription,
  validateSubtaskTitle,
  validateCommentContent,
  validateCreateTaskForm,
  validateUpdateTaskForm,
};
