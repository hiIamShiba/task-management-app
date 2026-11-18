import { AccountPage, accountTitle } from "@/components/account/account-page";

export const generateMetadata = () => accountTitle("auth.login");

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { returnTo, expired, reset } = await searchParams;
  return (
    <AccountPage
      mode="login"
      returnTo={returnTo}
      expired={expired === "1"}
      resetComplete={reset === "complete"}
    />
  );
}
