import React from 'react';

const variantClasses = {
  default: 'bg-accent/15 text-accent-light border-accent/30',
  success: 'bg-emerald-950/40 text-emerald-300 border-emerald-800/40',
  warning: 'bg-amber-950/40 text-amber-300 border-amber-800/40',
  danger: 'bg-red-950/40 text-red-300 border-red-800/40',
  neutral: 'bg-surface-elevated text-text-muted border-border-subtle',
};

export const Badge = ({ children, variant = 'default', className = '', ...props }) => {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border select-none ${
        variantClasses[variant] || variantClasses.default
      } ${className}`}
      {...props}
    >
      {children}
    </span>
  );
};

export default Badge;
