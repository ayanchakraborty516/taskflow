import React from 'react';
import { useNavigate } from 'react-router-dom';
import { HelpCircle, ArrowLeft } from 'lucide-react';
import Button from '../components/ui/Button';

export const NotFoundPage = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center p-6">
      <div className="w-14 h-14 rounded-2xl bg-surface-elevated border border-border-subtle flex items-center justify-center text-accent-light mb-5">
        <HelpCircle className="w-7 h-7" aria-hidden="true" />
      </div>
      <h2 className="text-3xl font-extrabold tracking-tight text-text-primary mb-2">
        404 — Page Not Found
      </h2>
      <p className="text-sm text-text-muted max-w-md mb-8 leading-relaxed">
        The requested page does not exist or has been relocated within TaskFlow 2.0.
      </p>
      <Button variant="primary" size="md" icon={ArrowLeft} onClick={() => navigate('/')}>
        Return to Dashboard
      </Button>
    </div>
  );
};

export default NotFoundPage;
