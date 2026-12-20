import React from 'react';
import { Inbox } from 'lucide-react';

export const EmptyState = ({
  icon: Icon = Inbox,
  title = 'No items found',
  description = 'There are currently no items to display.',
  action = null,
  className = '',
  ...props
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center p-8 md:p-12 text-center rounded-xl border border-dashed border-border-subtle bg-surface/50 max-w-lg mx-auto ${className}`}
      {...props}
    >
      <div className="w-12 h-12 rounded-xl bg-surface-elevated border border-border-subtle flex items-center justify-center text-text-muted mb-4">
        <Icon className="w-6 h-6 text-accent-light" aria-hidden="true" />
      </div>
      <h4 className="text-base font-semibold text-text-primary mb-1.5">{title}</h4>
      <p className="text-xs text-text-muted max-w-sm mb-6 leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
};

export default EmptyState;
