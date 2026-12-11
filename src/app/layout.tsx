import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { AuthProvider } from "@/context/AuthContext";
import { EnregistrementServiceWorker } from "@/components/EnregistrementServiceWorker";
import { InviteInstallation } from "@/components/InviteInstallation";
import { NotificationsProvider } from "@/components/notifications/Notifications";
import { AppelsProvider } from "@/components/appel/Appels";
import { SuiviNavigation } from "@/lib/navigation";
import "./globals.css";

const roboto = localFont({
  variable: "--font-roboto",
  src: [
    { path: "./fonts/roboto-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/roboto-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/roboto-latin-700-normal.woff2", weight: "700", style: "normal" },
    { path: "./fonts/roboto-latin-900-normal.woff2", weight: "900", style: "normal" },
  ],
  display: "swap",
  fallback: ["Arial", "sans-serif"],
});

const geistMono = localFont({
  variable: "--font-geist-mono",
  src: [
    { path: "./fonts/geist-mono-latin-wght-normal.woff2", weight: "100 900", style: "normal" },
  ],
  display: "swap",
  fallback: ["ui-monospace", "monospace"],
});

export const metadata: Metadata = {
  title: "Ordi'Space Commercial",
  description: "Espace Commercial OrdiSpace.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Commercial",
  },
};

export const viewport: Viewport = {
  themeColor: "#1d63e0",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${roboto.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-background text-brand-ink md:bg-[linear-gradient(160deg,#eef3fb_0%,#e3e9f5_45%,#eef1f8_100%)]">
        <EnregistrementServiceWorker />
        <InviteInstallation nom="Ordi'Space Commercial" icone="/icons/icon-192.png" couleur="#1d63e0" />
        <SuiviNavigation />
        <AuthProvider>
          <NotificationsProvider>
            <AppelsProvider>{children}</AppelsProvider>
          </NotificationsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
