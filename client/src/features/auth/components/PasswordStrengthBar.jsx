import React from 'react';
import { calculatePasswordStrength } from '../validation/authValidation.js';

export const PasswordStrengthBar = ({ password = '' }) => {
  if (!password) return null;

  const { score, label, colorClass } = calculatePasswordStrength(password);

  return (
    <div
      className="mt-1.5 space-y-1 select-none"
      aria-live="polite"
      aria-label={`Password strength: ${label}`}
    >
      <div className="flex gap-1.5 h-1 w-full" aria-hidden="true">
        {[1, 2, 3, 4].map(step => (
          <div
            key={step}
            className={`flex-1 rounded-full transition-colors duration-200 ${
              step <= score
                ? colorClass
                : 'bg-surface-elevated border border-border-subtle'
            }`}
          />
        ))}
      </div>
      <div className="flex justify-between items-center text-[11px] text-text-muted">
        <span>Strength: {label}</span>
        {password.length < 10 && (
          <span className="text-amber-400/90">Must be at least 10 characters</span>
        )}
      </div>
    </div>
  );
};

export default PasswordStrengthBar;
