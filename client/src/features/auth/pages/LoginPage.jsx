import React from 'react';
import AuthLayout from '../../../components/layout/AuthLayout.jsx';
import LoginForm from '../components/LoginForm.jsx';

export const LoginPage = () => {
  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to your TaskFlow account to continue"
    >
      <LoginForm />
    </AuthLayout>
  );
};

export default LoginPage;
