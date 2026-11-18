import { AccountPage, accountTitle } from "@/components/account/account-page";

export const generateMetadata = () => accountTitle("auth.register");

export default async function RegisterPage({
  searchParams,
}: PageProps<"/register">) {
  return (
    <AccountPage mode="register" returnTo={(await searchParams).returnTo} />
  );
}
