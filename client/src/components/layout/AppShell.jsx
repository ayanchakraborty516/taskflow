import React, { useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import TopNav from './TopNav';
import MobileNav from './MobileNav';
import ErrorBoundary from '../ui/ErrorBoundary.jsx';

const pageTitles = {
  '/': 'Dashboard Overview',
  '/projects': 'Projects',
  '/my-tasks': 'My Tasks',
  '/settings': 'Workspace Settings',
};

const resolveTitle = pathname => {
  if (pageTitles[pathname]) return pageTitles[pathname];
  if (pathname.startsWith('/projects/')) return 'Project Details';
  return 'TaskFlow';
};

export const AppShell = () => {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const location = useLocation();
  const currentTitle = resolveTitle(location.pathname);

  useEffect(() => {
    document.title = `${currentTitle} — TaskFlow`;
  }, [currentTitle]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-text-primary">
      {/* Desktop Sidebar */}
      <Sidebar />

      {/* Mobile Navigation Drawer */}
      <MobileNav isOpen={isMobileOpen} onClose={() => setIsMobileOpen(false)} />

      {/* Main Content Area */}
      <div className="flex flex-col flex-1 min-w-0 h-full overflow-hidden">
        <TopNav
          title={currentTitle}
          isMobileOpen={isMobileOpen}
          onMenuClick={() => setIsMobileOpen(true)}
        />

        <main
          id="main-content"
          tabIndex="-1"
          className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 outline-none"
        >
          <div className="max-w-7xl mx-auto w-full">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
};

export default AppShell;
