# أكاديمية الجندي، متابعة التطبيق العملي

نظام لمتابعة طلبة التطبيق العملي على 8 أسابيع: حضور السبت والثلاثاء، ومراحل الهارد وير والسوفت وير، ولوحة متابعة، ومهام الموظفين، ومصاريف الأكاديمية.

- `docs`: الموقع اللي بيتعرض على GitHub Pages
- `docs/js/plan.js`: المنهج ومواعيد الحصص
- `docs/js/config.js`: بيانات الربط بقاعدة البيانات، ولو فاضية البرنامج بيشتغل نسخة تجريبية
- `supabase`: جداول القاعدة وصلاحياتها ودالة إدارة حسابات المدربين
- `tools`: الاختبارات والتشغيل المحلي والرفع

```
npm install
node tools/test-db.mjs
node tools/test-files.mjs
node tools/test-plan.mjs
node tools/serve.mjs
```

الصلاحيات كلها متطبقة في قاعدة البيانات. ما ترفعش هنا أي بيانات طلبة أو كلمات سر أو مفتاح `service_role`.

## تحديث برنامج ويندوز

زود رقم `Version` في `desktop/ElgendyAcademy.csproj`، وبعدها `node tools/release-exe.mjs` ثم `node tools/deploy.mjs "وصف"`. الأجهزة من نسخة 1.3.0 بتنزل الجديد لوحدها وتتأكد من توقيعه.
مفتاح التوقيع `tools/update-key.local.pem` ما بيترفعش. احتفظ بنسخة منه: لو ضاع الأجهزة هترفض أي تحديث، ولو اتسرب حد غيرك يقدر يوقع تحديثات.

## تشغيل تخزين الملفات على Cloudflare R2

الكود جاهز ومقفول: `FILES` في `docs/js/config.js` قيمتها `supabase`. الملفات القديمة بتفضل تفتح من مكانها بعد التحويل.

1. صاحب الأكاديمية يفتح حساب Cloudflare ويفعل R2 بنفسه.
2. يعمل مخزن باسم `elgendy-files` ويسيبه مقفول (من غير Public access).
3. في إعدادات المخزن، CORS Policy: يحط محتوى `tools/r2-cors.json`.
4. من Manage R2 API Tokens يعمل مفتاح بصلاحية Object Read & Write على المخزن ده بس.
5. `node tools/setup-r2.mjs check` بيعمل ملف `supabase/r2.local.env`. يتملي من Cloudflare، ويتشغل الأمر تاني لحد ما كله يبقى تمام.
6. تعديل قاعدة البيانات (ملفات `supabase/migrations` الجديدة)، وبعدها `npx supabase secrets set --env-file supabase/r2.local.env` و `npx supabase functions deploy files`.
7. `node tools/setup-r2.mjs on` وبعدها رفع الموقع.

الرجوع: `node tools/setup-r2.mjs off` ورفع الموقع. الرفع بيقف لوحده عند 9 جيجا، والحد بيتغير من `R2_CAP_BYTES`. أقصى حجم للملف 100 ميجا.
المفاتيح ما تتكتبش في الشات ولا في أي ملف غير `supabase/r2.local.env`، وده مش بيترفع على GitHub.
