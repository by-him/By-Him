export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. مثال لمعالجة طلبات API واستخدام المتغيرات أو الـ Bindings
    if (url.pathname.startsWith("/api/")) {
      return Response.json({
        message: "تم تشغيل كود الـ Worker بنجاح!",
        // يمكنك هنا قراءة المتغيرات التي ستضيفها لاحقاً من لوحة التحكم عبر env.MY_VAR
      });
    }

    // 2. تمرير أي طلب آخر لعرض الملفات الثابتة (الموقع)
    return env.ASSETS.fetch(request);
  },
};
