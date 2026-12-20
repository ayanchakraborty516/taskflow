import React from 'react';

export const Card = ({ children, className = '', ...props }) => (
  <div
    className={`bg-surface border border-border-subtle rounded-xl p-5 shadow-sm transition-all ${className}`}
    {...props}
  >
    {children}
  </div>
);

export const CardHeader = ({ children, className = '', ...props }) => (
  <div className={`flex flex-col gap-1 mb-4 ${className}`} {...props}>
    {children}
  </div>
);

export const CardTitle = ({ children, className = '', ...props }) => (
  <h3
    className={`text-base font-semibold text-text-primary tracking-tight ${className}`}
    {...props}
  >
    {children}
  </h3>
);

export const CardDescription = ({ children, className = '', ...props }) => (
  <p className={`text-xs text-text-muted ${className}`} {...props}>
    {children}
  </p>
);

export const CardContent = ({ children, className = '', ...props }) => (
  <div className={`space-y-3 ${className}`} {...props}>
    {children}
  </div>
);

export const CardFooter = ({ children, className = '', ...props }) => (
  <div
    className={`mt-5 pt-3 border-t border-border-subtle flex items-center justify-between ${className}`}
    {...props}
  >
    {children}
  </div>
);

export default Card;
