import type { Metadata } from "next";
import "./globals.css";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "Bot Studio",
  description: "פלטפורמה לבניית בוטים לקמפיינים",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
