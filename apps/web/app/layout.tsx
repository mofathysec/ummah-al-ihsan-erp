import type { Metadata } from "next";
import "./styles.css";
import { ApiProvider } from "./api";

export const metadata: Metadata = {
  title: "أمة الإحسان | نظام العمل الداخلي",
  description: "إدارة التحصيل والتمويل والعمليات والموارد البشرية",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl"><body><ApiProvider>{children}</ApiProvider></body></html>;
}
