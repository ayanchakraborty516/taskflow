import React from 'react';
import AuthLayout from '../../../components/layout/AuthLayout.jsx';
import RegisterForm from '../components/RegisterForm.jsx';

export const RegisterPage = () => {
  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start orchestrating tasks with multi-tenant isolation"
    >
      <RegisterForm />
    </AuthLayout>
  );
};

export default RegisterPage;
