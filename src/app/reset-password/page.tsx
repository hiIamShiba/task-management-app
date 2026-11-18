import { AccountLayout, accountTitle } from "@/components/account/account-page";
import { ResetConfirmForm } from "@/components/account/reset-confirm-form";

export const generateMetadata = () => accountTitle("auth.resetPassword");

export default function ResetPasswordPage() {
  return (
    <AccountLayout title="auth.resetPassword">
      <ResetConfirmForm />
    </AccountLayout>
  );
}
