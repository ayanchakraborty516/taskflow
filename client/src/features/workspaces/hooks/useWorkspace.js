import { useContext } from 'react';
import { WorkspaceContext } from '../context/WorkspaceProvider.jsx';

/**
 * Custom hook to access the active workspace context.
 *
 * @returns {Object} Workspace state and action handlers
 */
export const useWorkspace = () => {
  const context = useContext(WorkspaceContext);

  if (!context) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }

  return context;
};

export default useWorkspace;
