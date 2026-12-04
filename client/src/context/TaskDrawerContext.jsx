import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useAuth } from './AuthContext';

const TaskDrawerContext = createContext(null);

export const TaskDrawerProvider = ({ children }) => {
  const { currentWorkspace, user } = useAuth();
  const [activeTaskId, setActiveTaskId] = useState(null);
  const [onUpdateCallback, setOnUpdateCallback] = useState(null);

  const openDrawer = useCallback((taskId, onUpdate) => {
    setActiveTaskId(taskId);
    if (onUpdate) {
      setOnUpdateCallback(() => onUpdate);
    } else {
      setOnUpdateCallback(null);
    }
  }, []);

  const closeDrawer = useCallback(() => {
    setActiveTaskId(null);
    setOnUpdateCallback(null);
  }, []);
  useEffect(() => { closeDrawer(); }, [currentWorkspace?._id, user?._id, closeDrawer]);

  const triggerUpdate = useCallback(() => {
    if (onUpdateCallback) {
      onUpdateCallback();
    }
  }, [onUpdateCallback]);

  return (
    <TaskDrawerContext.Provider
      value={{
        activeTaskId,
        openDrawer,
        closeDrawer,
        triggerUpdate,
      }}
    >
      {children}
    </TaskDrawerContext.Provider>
  );
};

export const useTaskDrawer = () => {
  const context = useContext(TaskDrawerContext);
  if (!context) {
    throw new Error('useTaskDrawer must be used within a TaskDrawerProvider');
  }
  return context;
};
