import React from 'react';
import { LayoutDashboard, CheckCircle2, Activity, Users } from 'lucide-react';
import Card, {
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import EmptyState from '../components/ui/EmptyState';
import { useWorkspace } from '../features/workspaces/hooks/useWorkspace.js';
import WorkspaceEmptyState from '../features/workspaces/components/WorkspaceEmptyState.jsx';

export const DashboardPage = () => {
  const { activeWorkspace, isEmpty } = useWorkspace();

  if (isEmpty) {
    return <WorkspaceEmptyState />;
  }

  const memberCount =
    typeof activeWorkspace?.memberCount === 'number' ? activeWorkspace.memberCount : 1;

  return (
    <div className="space-y-6">
      {/* Top Welcome / Context Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border-subtle">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-text-primary">
            {activeWorkspace ? activeWorkspace.name : 'Welcome to TaskFlow 2.0'}
          </h2>
          <p className="text-xs sm:text-sm text-text-muted mt-1">
            {activeWorkspace
              ? `Workspace /${activeWorkspace.slug} • Production-grade multi-tenant foundation.`
              : 'Production-grade foundation initialized with multi-tenant architecture.'}
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {activeWorkspace?.role && (
            <Badge
              variant="default"
              className="text-xs py-1 px-2.5 uppercase font-semibold"
            >
              {activeWorkspace.role}
            </Badge>
          )}
          <Badge variant="success" className="gap-1.5 py-1 px-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Phase 1 Ready
          </Badge>
        </div>
      </div>

      {/* Metric Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="hover:border-border-subtle/80">
          <CardHeader>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
                System Status
              </span>
              <Activity className="w-4 h-4 text-accent" />
            </div>
            <CardTitle className="text-2xl mt-1">Operational</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-text-muted">Core Express 5 engine online</p>
          </CardContent>
        </Card>

        <Card className="hover:border-border-subtle/80">
          <CardHeader>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
                Workspace Members
              </span>
              <Users className="w-4 h-4 text-emerald-400" />
            </div>
            <CardTitle className="text-2xl mt-1">
              {memberCount} {memberCount === 1 ? 'Member' : 'Members'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-text-muted">
              {activeWorkspace?.role
                ? `Active role: ${activeWorkspace.role}`
                : 'Multi-tenant membership active'}
            </p>
          </CardContent>
        </Card>

        <Card className="hover:border-border-subtle/80">
          <CardHeader>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
                Active Projects
              </span>
              <span className="text-xs text-text-muted font-mono">0</span>
            </div>
            <CardTitle className="text-2xl mt-1">0 Projects</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-text-muted">Awaiting Phase 2 schema</p>
          </CardContent>
        </Card>

        <Card className="hover:border-border-subtle/80">
          <CardHeader>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
                Assigned Tasks
              </span>
              <CheckCircle2 className="w-4 h-4 text-accent-light" />
            </div>
            <CardTitle className="text-2xl mt-1">0 Tasks</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-text-muted">Clean slate</p>
          </CardContent>
        </Card>
      </div>

      {/* Main Activity / Overview Section */}
      <Card>
        <CardHeader>
          <CardTitle>Workspace Overview</CardTitle>
          <CardDescription>
            Live team projects, deliverables, and Kanban progress will appear here in
            Phase 2.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <EmptyState
            icon={LayoutDashboard}
            title="No activity recorded yet"
            description="Your workspace is properly configured and running on a production-grade foundation. Business models and task boards will be wired in the upcoming phase."
          />
        </CardContent>
      </Card>
    </div>
  );
};

export default DashboardPage;
