import React from 'react';
import { Loader2 } from 'lucide-react';

const variantClasses = {
  primary:
    'bg-accent hover:bg-accent-hover text-white shadow-sm border border-transparent',
  secondary:
    'bg-surface-elevated hover:bg-surface text-text-primary border border-border-subtle',
  outline:
    'bg-transparent hover:bg-surface-elevated text-text-primary border border-border-subtle hover:border-text-muted',
  ghost:
    'bg-transparent hover:bg-surface-elevated text-text-muted hover:text-text-primary border border-transparent',
  danger: 'bg-red-950/40 hover:bg-red-900/60 text-red-400 border border-red-800/60',
};

const sizeClasses = {
  sm: 'text-xs px-2.5 py-1.5 gap-1.5 rounded-md',
  md: 'text-sm px-3.5 py-2 gap-2 rounded-lg',
  lg: 'text-base px-5 py-2.5 gap-2.5 rounded-lg',
};

export const Button = React.forwardRef(
  (
    {
      children,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      disabled = false,
      className = '',
      type = 'button',
      icon: Icon,
      iconPosition = 'left',
      ...props
    },
    ref
  ) => {
    const isActuallyDisabled = disabled || isLoading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isActuallyDisabled}
        aria-busy={isLoading}
        className={`inline-flex items-center justify-center font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 disabled:pointer-events-none select-none ${variantClasses[variant] || variantClasses.primary} ${sizeClasses[size] || sizeClasses.md} ${className}`}
        {...props}
      >
        {isLoading && (
          <Loader2 className="w-4 h-4 animate-spin text-current" aria-hidden="true" />
        )}
        {!isLoading && Icon && iconPosition === 'left' && (
          <Icon className="w-4 h-4 text-current" aria-hidden="true" />
        )}
        <span>{children}</span>
        {!isLoading && Icon && iconPosition === 'right' && (
          <Icon className="w-4 h-4 text-current" aria-hidden="true" />
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
export default Button;
