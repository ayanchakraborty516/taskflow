import React from 'react';
import { Layers, Plus, SearchX } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import EmptyState from '../../../components/ui/EmptyState.jsx';

export const TaskEmptyState = ({
  isFiltered = false,
  canCreate = false,
  onNewTaskClick,
}) => {
  if (isFiltered) {
    return (
      <EmptyState
        icon={SearchX}
        title="No matching tasks"
        description="We couldn't find any tasks matching your active filters or search terms."
      />
    );
  }

  return (
    <EmptyState
      icon={Layers}
      title="No tasks in this project"
      description="Start collaborating by creating your team's first task. Organize priorities, assign colleagues, and track milestones."
      action={
        canCreate && onNewTaskClick ? (
          <Button variant="primary" size="sm" icon={Plus} onClick={onNewTaskClick}>
            Create First Task
          </Button>
        ) : null
      }
    />
  );
};

export default TaskEmptyState;
