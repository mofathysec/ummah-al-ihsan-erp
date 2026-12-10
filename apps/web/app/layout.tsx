import type { Metadata } from "next";
import organization from "../../../organization.json";
import "./styles.css";
import { ApiProvider } from "./api";

export const metadata: Metadata = {
  title: organization.name,
  icons: { icon: "/brand/symbol.webp" },
  description: "إدارة التحصيل والتمويل والعمليات والموارد البشرية",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl"><body><ApiProvider>{children}</ApiProvider></body></html>;
}
