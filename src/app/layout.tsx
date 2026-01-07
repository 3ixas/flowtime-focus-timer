import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { PWAProvider } from "@/components/install";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#5E6AD2",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export const metadata: Metadata = {
  title: "Flowtime Focus Timer",
  description: "Work until you lose focus. Break in proportion. Stay in flow.",
  keywords: ["flowtime", "flowmodoro", "focus", "timer", "productivity", "deep work", "pomodoro alternative"],
  authors: [{ name: "Flowtime" }],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Flowtime",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    title: "Flowtime Focus Timer",
    description: "Work until you lose focus. Break in proportion. Stay in flow.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.variable} font-sans`}>
        <PWAProvider>{children}</PWAProvider>
      </body>
    </html>
  );
}
