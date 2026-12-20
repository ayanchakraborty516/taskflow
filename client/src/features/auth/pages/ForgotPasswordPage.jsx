import React from 'react';
import AuthLayout from '../../../components/layout/AuthLayout.jsx';
import ForgotPasswordForm from '../components/ForgotPasswordForm.jsx';

export const ForgotPasswordPage = () => {
  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter your email to receive recovery instructions"
    >
      <ForgotPasswordForm />
    </AuthLayout>
  );
};

export default ForgotPasswordPage;
