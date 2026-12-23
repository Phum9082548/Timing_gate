import type { Metadata, Viewport } from "next";
import { Noto_Sans_Thai } from "next/font/google";
import "./globals.css";

const notoSansThai = Noto_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-thai",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Timing Gate · ระบบจับเวลาวิ่งและจัดคิวสนาม",
  description: "แพลตฟอร์มจับเวลาผ่านลำแสง Phase 3 เชื่อมต่อ Master ผ่าน Web Serial พร้อมคิววิ่งและผลสดบนมือถือ",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={notoSansThai.variable}>
      <body className="min-h-screen bg-[var(--bg-grouped)] text-[var(--label)]">{children}</body>
    </html>
  );
}
