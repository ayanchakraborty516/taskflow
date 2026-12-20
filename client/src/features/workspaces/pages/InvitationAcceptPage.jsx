import React, { useEffect, useContext } from 'react';
import { AuthContext } from '../../../app/providers/AuthProvider.jsx';
import { pendingInvitationStore } from '../security/pendingInvitationStore.js';
import InvitationResponseCard from '../components/InvitationResponseCard.jsx';
import { Layers } from 'lucide-react';
import Badge from '../../../components/ui/Badge.jsx';

export const InvitationAcceptPage = () => {
  const auth = useContext(AuthContext);
  const isAuthenticated = Boolean(auth?.isAuthenticated);
  const user = auth?.user;

  // Extract token from URL fragment on mount and scrub immediately
  useEffect(() => {
    try {
      const hash = window.location.hash;
      if (hash && hash.includes('token=')) {
        const rawHash = hash.replace(/^#/, '');
        const params = new URLSearchParams(rawHash);
        const token = params.get('token');

        if (token && pendingInvitationStore.isValidTokenFormat(token)) {
          pendingInvitationStore.setToken(token);
        }

        // Scrub fragment from URL immediately to prevent token exposure in history/copy-paste
        window.history.replaceState(null, '', window.location.pathname);
      }
    } catch {
      // Ignore URL parsing errors
    }
  }, []);

  return (
    <div className="min-h-screen w-full bg-background flex flex-col items-center justify-center p-4">
      {/* Brand Header */}
      <div className="flex items-center gap-2.5 mb-8">
        <div className="w-9 h-9 rounded-xl bg-accent/20 border border-accent/40 flex items-center justify-center text-accent">
          <Layers className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="flex items-center gap-2">
          <span className="font-bold text-lg tracking-tight text-text-primary">
            TaskFlow
          </span>
          <Badge variant="default" className="text-[10px] px-1.5 py-0 font-semibold">
            2.0
          </Badge>
        </div>
      </div>

      {/* Main Card */}
      <InvitationResponseCard isAuthenticated={isAuthenticated} user={user} />
    </div>
  );
};

export default InvitationAcceptPage;
