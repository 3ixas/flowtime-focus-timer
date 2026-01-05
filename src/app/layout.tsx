import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Flowtime Focus Timer",
  description: "Work until you lose focus. Break in proportion. Stay in flow.",
  keywords: ["flowtime", "flowmodoro", "focus", "timer", "productivity", "deep work", "pomodoro alternative"],
  authors: [{ name: "Flowtime" }],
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
        {children}
      </body>
    </html>
  );
}
