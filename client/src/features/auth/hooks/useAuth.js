import { useContext } from 'react';
import { AuthContext } from '../../../app/providers/AuthProvider.jsx';

/**
 * Custom hook to access authentication context.
 *
 * @returns {Object} { user, status, isAuthenticated, isInitializing, login, logout, ... }
 */
export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }

  return context;
};

export default useAuth;
