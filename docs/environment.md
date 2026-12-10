# الإعدادات

يولّد التشغيل المحلي `.local/dev.env` بصلاحيات المالك. يحافظ على الإعدادات الموجودة. المتغيرات `PG_LOCAL_PASSWORD` و`IHSAN_LOCAL_MARKER` و`APP_SECRET` تُولّد عشوائياً. يربط التشغيل المحلي المنفذ بعنوان `127.0.0.1` ويستخدم علامة محلية منفصلة للتحقق من وجهة تهيئة الحسابات وتدويرها.

| المتغير | الغرض | مثال غير سري |
| --- | --- | --- |
| `NODE_ENV` | الوضع التشغيلي | `production` |
| `DATABASE_URL` | اتصال Prisma بقاعدة PostgreSQL | `postgresql://ihsan_app:REPLACE@db.internal:5432/ihsan` |
| `APP_ORIGIN` | أصل الواجهة المستخدم في التحقق من طلبات الكتابة | `https://erp.example.org` |
| `DEMO_TUNNEL_ORIGIN` | أصل HTTPS الدقيق لـQuick Tunnel الحالي؛ يضبطه `scripts/start-demo.sh` لكل تشغيل محلي | يكتشف تلقائيًا |
| `APP_SECRET` | مفتاح سري لحماية مفاتيح محاولات تسجيل الدخول | قيمة عشوائية مستقلة بطول ٣٢ محرفاً على الأقل |
| `API_HOST` · `API_PORT` | ربط Express في الشبكة الداخلية | `127.0.0.1` · `4000` |
| `API_INTERNAL_ORIGIN` | هدف تمرير Next.js أثناء البناء والتشغيل | `http://127.0.0.1:4000` |
| `PORT` | منفذ خدمة Next.js | `3000` |
| `TRUST_PROXY` | عناوين وكلاء العكس الموثوق بها في Express | `loopback` في إعداد الوكيل المحلي |
| `UPLOAD_DIR` | مسار مطلق خاص لحفظ المستندات | `/var/lib/ihsan/private-attachments` |
| `DEMO_MODE` | السماح باستخدام حسابات الديمو بعد التحقق من علامة قاعدة البيانات المحلية | `false` في الإنتاج |
| `DEMO_QUICK_LOGIN` | إتاحة أزرار الديمو وجلسات الدخول السريع من `.local/dev.env` | `false` للتعطيل |
| `NEXT_TELEMETRY_DISABLED` | تعطيل قياسات Next.js | `1` |
| `PG_LOCAL_PORT` · `API_PORT` · `WEB_PORT` | منافذ التطوير في `.local/dev.env` | `55432` · `4000` · `3000` |
| `INITIAL_ADMIN_USERNAME` · `INITIAL_ADMIN_NAME` · `INITIAL_ADMIN_PASSWORD` | متغيرات تهيئة مدير النظام الأول لمرة واحدة | تُضبط عبر مدير الأسرار |
| `APPROVED_ACCOUNT_LABELS` | أسماء دليل الحسابات الأربعة بعد اعتمادها من المالية | `{"cash":"اسم النقدية","bank":"اسم البنك","donation":"اسم الإيراد","expense":"اسم المصروف"}` |

تستخدم واجهة API سلاسل عشرية للأموال، و`YYYY-MM-DD` للتواريخ المحاسبية المدخلة. تظهر التواريخ المحاسبية في الاستجابات بصيغة ISO 8601 عند منتصف الليل UTC. ترسل العمليات المالية القابلة لإعادة المحاولة رأس `Idempotency-Key`. ترسل عمليات الكتابة من جلسة قائمة `X-CSRF-Token` من استجابة الدخول أو `/auth/me`، بالإضافة إلى أصل الواجهة المطابق.

## تجربة محلية عبر Cloudflare Quick Tunnel

شغّل [الديمو عبر Quick Tunnel](../README.md#مشاركة-الديمو-عبر-cloudflare-quick-tunnel) بالأمر `./scripts/start-demo.sh`. يكتشف الأمر أصل HTTPS من عملية `cloudflared` التي بدأها، ويضبطه كقيمة دقيقة لـ`DEMO_TUNNEL_ORIGIN` أثناء تشغيل Express وNext.js. يتحقق Express من الأصل المحدد وعلامة قاعدة الديمو؛ ويضيف Next.js اسم مضيف النفق نفسه إلى `allowedDevOrigins`. تمرر Next.js طلبات `/api/v1/*` إلى Express داخليًا. لا تُستخدم wildcard أو قيمة `Origin`/`Host` الواردة لتكوين قائمة السماح. لا يتغير إعداد Production.
