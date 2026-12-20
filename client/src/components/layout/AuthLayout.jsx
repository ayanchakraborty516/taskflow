import React from 'react';
import { Layers } from 'lucide-react';

export const AuthLayout = ({ children, title, subtitle }) => {
  return (
    <div className="min-h-screen w-full flex flex-col justify-center items-center bg-background text-text-primary px-4 py-8 sm:px-6 sm:py-12 select-none">
      {/* Brand Header */}
      <div className="flex items-center gap-2.5 mb-6 sm:mb-8">
        <div className="w-10 h-10 rounded-xl bg-accent flex items-center justify-center text-white shadow-md shadow-accent/20">
          <Layers className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="flex flex-col">
          <span className="text-lg font-bold tracking-tight text-text-primary leading-tight">
            TaskFlow
          </span>
          <span className="text-[10px] uppercase font-semibold tracking-wider text-text-muted">
            Enterprise Management
          </span>
        </div>
      </div>

      {/* Main Auth Card Container */}
      <div className="w-full max-w-md bg-surface border border-border-subtle rounded-2xl p-6 sm:p-8 shadow-xl shadow-black/40">
        {(title || subtitle) && (
          <div className="mb-6 text-center">
            {title && (
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-text-primary">
                {title}
              </h1>
            )}
            {subtitle && (
              <p className="text-xs sm:text-sm text-text-muted mt-1.5 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
        )}

        {children}
      </div>

      {/* Subtle Security & Compliance Footer */}
      <footer className="mt-8 text-center text-xs text-text-muted">
        <p>
          Encrypted Session Security &bull; Argon2id &bull; PostgreSQL Concurrency Safe
        </p>
      </footer>
    </div>
  );
};

export default AuthLayout;
