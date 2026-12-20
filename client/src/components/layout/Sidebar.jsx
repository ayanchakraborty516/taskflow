import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderKanban,
  CheckSquare,
  Settings,
  Layers,
} from 'lucide-react';
import Badge from '../ui/Badge';
import WorkspaceSwitcher from '../../features/workspaces/components/WorkspaceSwitcher.jsx';

export const navItems = [
  { name: 'Dashboard', to: '/', icon: LayoutDashboard },
  { name: 'Projects', to: '/projects', icon: FolderKanban },
  { name: 'My Tasks', to: '/my-tasks', icon: CheckSquare },
  { name: 'Settings', to: '/settings', icon: Settings },
];

export const Sidebar = ({ className = '' }) => {
  return (
    <aside
      className={`hidden md:flex flex-col w-64 bg-surface border-r border-border-subtle shrink-0 min-h-screen select-none ${className}`}
      aria-label="Sidebar Navigation"
    >
      {/* Brand header */}
      <div className="h-16 flex items-center px-6 gap-3 border-b border-border-subtle">
        <div className="w-8 h-8 rounded-lg bg-accent/20 border border-accent/40 flex items-center justify-center text-accent">
          <Layers className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="flex items-center gap-2">
          <span className="font-bold text-base tracking-tight text-text-primary">
            TaskFlow
          </span>
          <Badge variant="default" className="text-[10px] px-1.5 py-0 font-semibold">
            2.0
          </Badge>
        </div>
      </div>

      {/* Navigation list */}
      <nav className="flex-1 py-6 px-3 space-y-1" aria-label="Main Navigation">
        {navItems.map(item => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 ${
                  isActive
                    ? 'bg-surface-elevated text-text-primary border-l-2 border-accent'
                    : 'text-text-muted hover:text-text-primary hover:bg-surface-elevated/50'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{item.name}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Workspace Switcher Footer */}
      <div className="p-3 border-t border-border-subtle">
        <WorkspaceSwitcher position="bottom" />
      </div>
    </aside>
  );
};

export default Sidebar;
