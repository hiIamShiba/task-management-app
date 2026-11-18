import type { Metadata } from "next";
import { catalogs } from "@/messages/catalog";
import { LanguageProvider } from "@/messages/provider";
import { getRequestLocale } from "@/server/locale";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const messages = catalogs[await getRequestLocale()];
  return {
    title: {
      default: messages["app.name"],
      template: `%s | ${messages["app.name"]}`,
    },
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const locale = await getRequestLocale();
  return (
    <html lang={locale}>
      <body>
        <LanguageProvider locale={locale} messages={catalogs[locale]}>
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
