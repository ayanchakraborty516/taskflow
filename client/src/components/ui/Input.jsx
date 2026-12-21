import React, { useId } from 'react';

export const Input = React.forwardRef(
  (
    {
      label,
      error,
      hint,
      id,
      name,
      type = 'text',
      icon: Icon,
      rightElement,
      className = '',
      required = false,
      disabled = false,
      'aria-describedby': ariaDescribedBy,
      ...props
    },
    ref
  ) => {
    const reactId = useId();
    const inputId = id || name || `input-${reactId}`;
    const errorId = error ? `${inputId}-error` : undefined;
    const hintId = hint ? `${inputId}-hint` : undefined;
    const describedBy =
      [error ? errorId : hint ? hintId : null, ariaDescribedBy]
        .filter(Boolean)
        .join(' ') || undefined;

    return (
      <div className="w-full flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="text-xs font-medium text-text-primary flex items-center justify-between"
          >
            <span>
              {label}
              {required && (
                <span className="text-accent ml-1" aria-hidden="true">
                  *
                </span>
              )}
            </span>
          </label>
        )}

        <div className="relative flex items-center">
          {Icon && (
            <div
              className="absolute left-3 text-text-muted pointer-events-none"
              aria-hidden="true"
            >
              <Icon className="w-4 h-4" />
            </div>
          )}
          <input
            ref={ref}
            id={inputId}
            name={name}
            type={type}
            disabled={disabled}
            required={required}
            aria-invalid={!!error}
            aria-describedby={describedBy}
            className={`w-full bg-surface-elevated text-text-primary text-sm rounded-lg border transition-colors duration-150 py-2 px-3 placeholder:text-text-muted/60 focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed ${
              Icon ? 'pl-9' : ''
            } ${rightElement ? 'pr-10' : ''} ${
              error
                ? 'border-red-500/80 focus:ring-red-500'
                : 'border-border-subtle hover:border-text-muted/50'
            } ${className}`}
            {...props}
          />
          {rightElement && (
            <div className="absolute right-2.5 flex items-center">{rightElement}</div>
          )}
        </div>

        {error && (
          <p id={errorId} className="text-xs text-red-400 font-medium" role="alert">
            {error}
          </p>
        )}

        {!error && hint && (
          <p id={hintId} className="text-xs text-text-muted">
            {hint}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';
export default Input;
