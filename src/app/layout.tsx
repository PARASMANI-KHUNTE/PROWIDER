import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Prowider Mini — Lead Distribution",
  description: "Lead generation and automatic round-robin distribution system.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <SiteNav />
        <main className="mx-auto w-full max-w-[1200px] px-4 py-8 sm:px-6">{children}</main>
      </body>
    </html>
  );
}
