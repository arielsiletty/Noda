import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/providers/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Noda",
  description: "Confidential USDC on BNB Smart Chain testnet.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#fafafa] text-[#16121f] antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
