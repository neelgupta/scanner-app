import type { Metadata } from "next";

export const metadata: Metadata = { title: "NoKard", robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // suppressHydrationWarning: the landing page adds a class to <html> before React loads.
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
