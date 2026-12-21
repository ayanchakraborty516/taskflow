import React, { useEffect, useState } from 'react';
import { useAuth } from '../../auth/hooks/useAuth.js';
import { pendingInvitationStore } from '../security/pendingInvitationStore.js';
import InvitationResponseCard from '../components/InvitationResponseCard.jsx';
import Loading from '../../../components/ui/Loading.jsx';
import { Layers } from 'lucide-react';
import Badge from '../../../components/ui/Badge.jsx';

const extractInitialToken = () => {
  try {
    const hash = window.location.hash;
    if (hash && hash.includes('token=')) {
      const params = new URLSearchParams(hash.replace(/^#/, ''));
      const candidate = params.get('token');
      if (candidate && pendingInvitationStore.isValidTokenFormat(candidate)) {
        pendingInvitationStore.setToken(candidate);
        return candidate;
      }
    }
  } catch {
    // Ignore malformed hash
  }
  return pendingInvitationStore.getToken();
};

export const InvitationAcceptPage = () => {
  const { isAuthenticated, isInitializing, user } = useAuth();
  // Synchronously capture token before child renders to prevent mount-order race
  const [inviteToken] = useState(extractInitialToken);

  // Scrub URL fragment immediately after mount
  useEffect(() => {
    try {
      if (window.location.hash && window.location.hash.includes('token=')) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    } catch {
      // Ignore URL scrubbing errors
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
          <h1 className="font-bold text-lg tracking-tight text-text-primary">TaskFlow</h1>
          <Badge variant="default" className="text-[10px] px-1.5 py-0 font-semibold">
            2.0
          </Badge>
        </div>
      </div>

      {/* Main Card */}
      {isInitializing ? (
        <div
          role="status"
          className="flex flex-col items-center gap-2 text-text-muted p-6"
        >
          <Loading aria-hidden="true" />
          <span className="text-xs">Checking your session...</span>
        </div>
      ) : (
        <InvitationResponseCard
          isAuthenticated={isAuthenticated}
          user={user}
          initialToken={inviteToken}
        />
      )}
    </div>
  );
};

export default InvitationAcceptPage;
