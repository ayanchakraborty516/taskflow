import React from 'react';
import { CheckSquare, Filter } from 'lucide-react';
import Button from '../components/ui/Button';
import Card, {
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '../components/ui/Card';
import EmptyState from '../components/ui/EmptyState';

export const MyTasksPage = () => {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border-subtle">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-text-primary">
            My Tasks
          </h2>
          <p className="text-xs sm:text-sm text-text-muted mt-1">
            Personal triage queue and items assigned directly to you.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" icon={Filter} disabled>
            Filter
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Assigned Work Queue</CardTitle>
          <CardDescription>
            Personal task deadlines, statuses, and sprint items.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <EmptyState
            icon={CheckSquare}
            title="No tasks assigned to you"
            description="You are currently completely caught up. When tasks are assigned to your account in Phase 2, they will appear here grouped by urgency and status."
          />
        </CardContent>
      </Card>
    </div>
  );
};

export default MyTasksPage;
