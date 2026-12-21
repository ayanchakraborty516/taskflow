import React from 'react';
import { Loader2 } from 'lucide-react';

const sizeMap = {
  sm: 'w-4 h-4',
  md: 'w-6 h-6',
  lg: 'w-8 h-8',
};

export const Spinner = ({ size = 'md', className = '', ...props }) => (
  <div
    role="status"
    aria-label="Loading"
    className="flex items-center justify-center p-2"
    {...props}
  >
    <Loader2
      aria-hidden="true"
      className={`animate-spin text-accent ${sizeMap[size] || sizeMap.md} ${className}`}
    />
    <span className="sr-only">Loading...</span>
  </div>
);

export const Skeleton = ({ className = '', ...props }) => (
  <div
    aria-hidden="true"
    className={`animate-pulse rounded-md bg-surface-elevated/70 ${className}`}
    {...props}
  />
);

export default Spinner;
