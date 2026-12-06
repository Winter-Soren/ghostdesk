import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Theme } from "@/components/gd";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jbm" });

export const metadata: Metadata = {
  title: "ghost-desk · Watch command",
  description: "The CEO's oversight console for *.ghostdesk.eth: what every agent is doing, why, and whether it is doing its job.",
};

export const viewport: Viewport = { themeColor: "#1c2127", colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="night" className={`${inter.variable} ${mono.variable}`}
      style={{ ["--font-sans" as string]: "var(--font-inter), system-ui, sans-serif", ["--font-mono" as string]: "var(--font-jbm), ui-monospace, monospace" }}>
      <body><Theme>{children}</Theme></body>
    </html>
  );
}
