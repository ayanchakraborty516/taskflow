import React, { useContext } from 'react';
import { Menu, Bell, LogOut } from 'lucide-react';
import Badge from '../ui/Badge.jsx';
import { AuthContext } from '../../app/providers/AuthProvider.jsx';

export const TopNav = ({ onMenuClick, isMobileOpen = false, title = 'TaskFlow' }) => {
  const auth = useContext(AuthContext);
  const user = auth?.user;
  const initials = user?.displayName
    ? user.displayName
        .split(' ')
        .map(n => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase()
    : 'AD';
  const displayName = user?.displayName || 'Admin User';

  return (
    <header className="h-16 bg-surface border-b border-border-subtle px-4 sm:px-6 flex items-center justify-between shrink-0 select-none">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Toggle navigation menu"
          aria-expanded={isMobileOpen}
          aria-controls="mobile-navigation"
          className="md:hidden p-2 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2">
          <h1 className="text-sm sm:text-base font-semibold text-text-primary tracking-tight">
            {title}
          </h1>
          <Badge variant="neutral" className="hidden sm:inline-flex text-[10px]">
            Production Foundation
          </Badge>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {/* Subtle notification icon placeholder */}
        <button
          type="button"
          aria-label="Notifications"
          className="p-2 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
        >
          <Bell className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* User profile avatar placeholder */}
        <div className="flex items-center gap-2.5 pl-2 border-l border-border-subtle">
          <div
            role="img"
            aria-label="User Account"
            className="w-8 h-8 rounded-full bg-surface-elevated border border-border-subtle flex items-center justify-center text-xs font-semibold text-accent-light"
          >
            {initials}
          </div>
          <span className="hidden lg:inline text-xs font-medium text-text-primary">
            {displayName}
          </span>
          {auth?.isAuthenticated && (
            <button
              type="button"
              onClick={() => auth.logout()}
              aria-label="Sign out"
              title="Sign out"
              className="p-1.5 ml-1 rounded-md text-text-muted hover:text-red-400 hover:bg-surface-elevated transition-colors"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};

export default TopNav;
