import type { Metadata, Viewport } from "next";
import { DM_Sans, Instrument_Serif } from "next/font/google";
import { PWAProvider } from "@/components/install";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm-sans",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-instrument-serif",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#C4835A",
  width: "device-width",
  initialScale: 1,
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
    <html lang="en" className={`dark ${dmSans.variable} ${instrumentSerif.variable}`}>
      <body className="font-sans">
        <PWAProvider>{children}</PWAProvider>
      </body>
    </html>
  );
}
