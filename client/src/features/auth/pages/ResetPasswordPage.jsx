import React from 'react';
import AuthLayout from '../../../components/layout/AuthLayout.jsx';
import ResetPasswordForm from '../components/ResetPasswordForm.jsx';

export const ResetPasswordPage = () => {
  return (
    <AuthLayout
      title="Set a new password"
      subtitle="Ensure your new password is at least 10 characters long"
    >
      <ResetPasswordForm />
    </AuthLayout>
  );
};

export default ResetPasswordPage;
