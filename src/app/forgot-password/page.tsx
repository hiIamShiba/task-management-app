import { AccountLayout, accountTitle } from "@/components/account/account-page";
import { ResetRequestForm } from "@/components/account/reset-request-form";

export const generateMetadata = () => accountTitle("auth.forgotPassword");

export default function ForgotPasswordPage() {
  return (
    <AccountLayout title="auth.forgotPassword">
      <ResetRequestForm />
    </AccountLayout>
  );
}
