import Image from "next/image";
import organization from "../../../organization.json";

export function FoundationName() {
  return <bdi className="official-name" lang="en" dir="ltr">{organization.name}</bdi>;
}

export function Brand() {
  return <span className="brand">
    <span className="brand-icon"><Image src="/brand/symbol.webp" width={144} height={159} unoptimized alt=""/></span>
    <span><strong>{organization.arabicName}</strong><small>نظام العمل الداخلي</small></span>
  </span>;
}

export function Wordmark({ eager = false }: { eager?: boolean }) {
  return <Image src="/brand/wordmark.webp" width={680} height={509} unoptimized
    loading={eager ? "eager" : undefined} alt={`شعار ${organization.arabicName}`}/>;
}
