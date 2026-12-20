import React, { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import TopNav from './TopNav';
import MobileNav from './MobileNav';

const pageTitles = {
  '/': 'Dashboard Overview',
  '/projects': 'Projects',
  '/my-tasks': 'My Tasks',
  '/settings': 'Workspace Settings',
};

export const AppShell = () => {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const location = useLocation();

  const currentTitle = pageTitles[location.pathname] || 'TaskFlow';

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-text-primary">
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
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};

export default AppShell;
