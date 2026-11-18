import { AccountPage, accountTitle } from "@/components/account/account-page";

export const generateMetadata = () => accountTitle("auth.login");

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { returnTo, expired } = await searchParams;
  return (
    <AccountPage mode="login" returnTo={returnTo} expired={expired === "1"} />
  );
}
