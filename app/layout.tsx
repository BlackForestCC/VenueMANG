import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VenueFlow — Venue Management",
  description:
    "Manage rental inquiries, bookings, contracts, payments and reporting for one or many venues.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-full antialiased">{children}</body>
    </html>
  );
}
