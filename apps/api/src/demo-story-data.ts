import { createHash } from "node:crypto";
import type { ProjectState } from "@prisma/client";

type ProjectStory = {
  key: string; name: string; purpose: string; state: ProjectState; target: number; task: string; supplier: string;
};

export const projectStories: ProjectStory[] = [
  { key: "kitchen", name: "مطبخ الإطعام", purpose: "إعداد وجبات ساخنة للأسر وشراء الأرز والخضار وعبوات التعبئة.", state: "IN_PROGRESS", target: 100000, task: "توريد أرز للمطبخ", supplier: "مخازن السنابل للتوريدات" },
  { key: "well", name: "حفر بئر مياه في قرية ناليرا التجريبية", purpose: "تقييم الموقع وحفر البئر وتركيب المضخة في قرية إفريقية خيالية.", state: "IN_PROGRESS", target: 180000, task: "الدفعة الأولى لأعمال حفر البئر", supplier: "ورشة ينابيع الوادي" },
  { key: "school", name: "كفالة طلاب وسداد مصروفات دراسية", purpose: "دعم استمرار الطلاب في الدراسة بسداد رسومهم على دفعات.", state: "IN_PROGRESS", target: 24000, task: "سداد رسوم دراسية على دفعتين", supplier: "مدرسة جيل المعرفة التجريبية" },
  { key: "baskets", name: "سلال غذائية للأسر", purpose: "تجهيز سلال تحوي أساسيات الغذاء ونقلها إلى نقاط التسليم.", state: "IN_PROGRESS", target: 52000, task: "توريد سكر وزيت وبقوليات للسلال", supplier: "تعاونيات المائدة" },
  { key: "clinic", name: "عيادة وقوافل طبية", purpose: "تنظيم قوافل للكشف وتوفير الأدوية الأساسية.", state: "IN_PROGRESS", target: 65000, task: "توفير أدوية للعيادة المتنقلة", supplier: "مستودع عافية للتوريد" },
  { key: "winter", name: "كسوة الشتاء والبطاطين", purpose: "اختيار مقاسات مناسبة وتوزيع بطاطين للأسر.", state: "COMPLETED", target: 44000, task: "توريد دفعة بطاطين شتوية", supplier: "مشغل دفء القماش" },
  { key: "weddings", name: "تجهيز عرائس", purpose: "توفير احتياجات منزلية أساسية للحالات المعتمدة.", state: "IN_PROGRESS", target: 38000, task: "شراء مفروشات أساسية", supplier: "مشغل خيوط البيت" },
  { key: "homes", name: "صيانة منازل وتوصيل مياه", purpose: "إصلاح التسربات وتوصيل مياه آمنة للمنازل.", state: "IN_PROGRESS", target: 89000, task: "شراء مواسير ومحابس", supplier: "ورشة النبع للصيانة" },
  { key: "supplies", name: "توزيع مستلزمات مدرسية", purpose: "تجهيز حقائب وكراسات وتسليمها حسب قوائم المدارس.", state: "COMPLETED", target: 30000, task: "توريد حقائب وكراسات", supplier: "مكتبة بداية للتجهيزات" },
  { key: "emergency", name: "إغاثة الحالات الطارئة", purpose: "تغطية احتياجات عاجلة من الرصيد المشترك للصندوق العام.", state: "IN_PROGRESS", target: 32000, task: "نقل وتجهيز مساعدات طارئة", supplier: "شركة المسار للنقل" },
  { key: "glasses", name: "نظارات طبية للطلاب", purpose: "فحص النظر وتركيب النظارات حسب وصفة المختص.", state: "IN_PROGRESS", target: 25000, task: "تجهيز عدسات وإطارات طبية", supplier: "مركز رؤية الغد" },
  { key: "learning", name: "دروس دعم القراءة والحساب", purpose: "تجهيز مجموعات تعليمية وأدوات للمتطوعين.", state: "IN_PROGRESS", target: 22000, task: "طباعة دفاتر متابعة للطلاب", supplier: "مطبعة ورقة وقلم" },
  { key: "ramps", name: "تهيئة مداخل وممرات آمنة", purpose: "تسهيل حركة كبار السن والأشخاص ذوي الإعاقة.", state: "COMPLETED", target: 39000, task: "تركيب منحدرات ومساند للممرات", supplier: "ورشة خطوتين للمعادن" },
  { key: "transport", name: "مواصلات علاج الحالات المزمنة", purpose: "تنسيق رحلات منتظمة إلى مواعيد العلاج.", state: "IN_PROGRESS", target: 29000, task: "تغطية رحلات العلاج المتفق عليها", supplier: "خدمة الطريق للتنقل" },
  { key: "skills", name: "تدريب الخياطة والعمل المنزلي", purpose: "تهيئة قاعة تدريب وتأمين خامات ومعدات بسيطة.", state: "IN_PROGRESS", target: 46000, task: "شراء أدوات التدريب على الخياطة", supplier: "مخزن إبرة وخيط" },
  { key: "filters", name: "مرشحات مياه للأسر", purpose: "حصر الأسر وتركيب مرشحات مع شرح الصيانة.", state: "IN_PROGRESS", target: 47000, task: "شراء وتركيب مرشحات مياه", supplier: "ورشة صفاء المياه" },
  { key: "garden", name: "حدائق صغيرة للأسر", purpose: "إعداد دراسة للاحتياجات قبل التوريد وبدء التمويل.", state: "PLANNED", target: 20000, task: "زيارة موقع التهيئة", supplier: "مشتل الغرس الأول" },
  { key: "reading", name: "مكتبة متنقلة للأطفال", purpose: "حصر المدارس وتحديد مسار المكتبة قبل بدء التمويل.", state: "PLANNED", target: 57000, task: "مسح المواقع المشاركة", supplier: "دار صفحات للكتب" },
];

const firstNames = ["سارة", "ليلى", "مي", "فاطمة", "رحاب", "آية", "بسمة", "منة", "داليا", "إيمان", "محمد", "أدهم", "مصطفى", "علي", "سامي", "زياد", "وليد"];
const familyNames = ["السنباطي", "البدري", "الشاذلي", "الغنام", "المهدي", "الرفاعي", "شهاب", "العطار", "حلمي", "عامر", "غالي"];
const supporterNames = ["السواقي", "الرواق", "الشموع", "النسيم", "الشروق", "الوفاق", "الغد", "الندى", "المرسى", "المروج", "الجسور", "الحياة", "الجذور", "الريحان", "الرمال", "المرجان", "الرواد", "الصفصاف"];

export function demoName(index: number) {
  return `${firstNames[index % firstNames.length]} ${familyNames[Math.floor(index / firstNames.length) % familyNames.length]}`;
}

export function donorName(index: number) {
  return index < supporterNames.length ? `مجموعة ${supporterNames[index]} للدعم المجتمعي` : demoName(index);
}

export function storyId(key: string) {
  const hash = createHash("sha256").update("ihsan/foundation-demo/v1/" + key).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export function demoInvoice(reference: string, amount: number) {
  const line = `BT /F1 20 Tf 42 750 Td (Ummah Al-Ihsan Foundation) Tj 0 -40 Td /F1 13 Tf (FICTIONAL DEMO INVOICE - NOT FOR PAYMENT) Tj 0 -35 Td (Reference: ${reference}) Tj 0 -27 Td (Amount: EGP ${amount.toFixed(2)}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(line)} >>\nstream\n${line}\nendstream`,
  ];
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(file);
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  return Buffer.from(file + `xref\n0 6\n0000000000 65535 f \n${offsets.map(offset => String(offset).padStart(10, "0") + " 00000 n ").join("\n")}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${Buffer.byteLength(file)}\n%%EOF\n`);
}
