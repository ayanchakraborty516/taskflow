import React, { useState } from 'react';
import { Menu, LogOut } from 'lucide-react';
import { useAuth } from '../../features/auth/hooks/useAuth.js';
import NotificationBell from '../../features/notifications/components/NotificationBell.jsx';

export const TopNav = ({ onMenuClick, isMobileOpen = false, title = 'TaskFlow' }) => {
  const auth = useAuth();
  const user = auth?.user;
  const [isSigningOut, setIsSigningOut] = useState(false);

  const initials = user?.displayName
    ? user.displayName
        .split(' ')
        .filter(Boolean)
        .map(n => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase()
    : '?';
  const displayName = user?.displayName || user?.email || 'Account';

  const handleLogout = async () => {
    if (isSigningOut || !auth?.logout) return;
    setIsSigningOut(true);
    try {
      await auth.logout();
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <header className="h-16 bg-surface border-b border-border-subtle px-4 sm:px-6 flex items-center justify-between shrink-0">
      <div className="flex items-center gap-3 min-w-0">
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

        <h1 className="text-sm sm:text-base font-semibold text-text-primary tracking-tight truncate">
          {title}
        </h1>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {auth?.isAuthenticated && <NotificationBell />}

        <div className="flex items-center gap-2.5 pl-2 border-l border-border-subtle">
          <div
            role="img"
            aria-label={displayName}
            className="w-8 h-8 rounded-full bg-surface-elevated border border-border-subtle flex items-center justify-center text-xs font-semibold text-accent-light"
          >
            {initials}
          </div>
          <span className="hidden lg:inline text-xs font-medium text-text-primary max-w-[160px] truncate">
            {displayName}
          </span>
          {auth?.isAuthenticated && (
            <button
              type="button"
              onClick={handleLogout}
              disabled={isSigningOut}
              aria-label="Sign out"
              title="Sign out"
              className="p-2 ml-0.5 rounded-md text-text-muted hover:text-red-400 hover:bg-surface-elevated disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
