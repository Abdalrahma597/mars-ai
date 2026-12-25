---
title: MARS AI
emoji: 🚀
colorFrom: red
colorTo: blue
sdk: docker
app_port: 8080
short_description: Bilingual Arabic/English AI assistant & PWA
---

# MARS AI — مساعد الذكاء الاصطناعي (Backend + PWA)

تطبيق ذكاء اصطناعي تفاعلي متكامل بهوية **MARS AI**، بواجهة عربية RTL (مع دعم الإنجليزية LTR)، وخادم **Node.js** بدون أي مكتبات خارجية، ودعم **PWA** كامل للتثبيت على الهاتف والكمبيوتر والعمل دون اتصال.

## هيكل المشروع
```
mars-ai/
├── server.js               # خادم Node.js خلفي (بدون dependencies)
├── package.json            # أوامر التشغيل
├── .env.example            # قالب متغيرات البيئة ومفاتيح API
├── .gitignore              # حماية .env وبيانات المحادثات
├── index.html              # واجهة MARS AI + ربط الخادم + تثبيت PWA
├── manifest.webmanifest    # ملف تعريف PWA والأيقونات والاختصارات
├── sw.js                   # Service Worker للعمل دون اتصال
├── Dockerfile              # صورة Docker خفيفة وجاهزة للنشر السحابي
├── .dockerignore           # استبعاد الملفات الحساسة والمؤقتة من الصورة
├── docker-compose.yml      # تشغيل بضغطة واحدة مع Volume لحفظ المحادثات
└── assets/
    ├── logo.png
    ├── icon-192.png
    ├── icon-512.png
    ├── icon-maskable-512.png
    └── apple-touch-icon.png
```

## التشغيل مع الخادم الخلفي (Node.js)
يتطلب Node.js 18 أو أحدث (بدون `npm install`):

```bash
cd mars-ai
cp .env.example .env
# أضف GEMINI_API_KEY أو OPENAI_API_KEY داخل ملف .env (اختياري)
npm start
```

ثم افتح التطبيق في المتصفح على المنفذ الافتراضي (`8080`).  
إذا تركت `.env` بدون مفتاح API سيعمل الخادم تلقائياً مع **المحرك المحلي الذكي** وحفظ المحادثات في `data/chats.json`.

## نقاط النهاية (API Endpoints)
- `GET /api/health` — حالة الخادم والمزوّد النشط (لا يُظهر أي مفاتيح API)
- `POST /api/chat` — وسيط آمن لإرسال الرسائل إلى Gemini أو OpenAI
- `GET /api/chats` — جلب المحادثات المحفوظة على الخادم
- `PUT /api/chats` — حفظ ومزامنة المحادثات في `data/chats.json`
- `POST /api/chats/reset` — مسح المحادثات المحفوظة على الخادم

## تثبيت التطبيق (PWA)
عند استضافة المشروع عبر **HTTPS** (أو تشغيله محلياً عبر `localhost`):
- **Android / Chrome / Edge:** اضغط زر **تثبيت التطبيق** في القائمة الجانبية أو من قائمة المتصفح.
- **iPhone / iPad (Safari):** اضغط زر المشاركة ثم **إضافة إلى الشاشة الرئيسية (Add to Home Screen)**.

## النشر باستخدام Docker / الاستضافة السحابية
يعمل الملف [Dockerfile](Dockerfile) مباشرة على أي منصة تدعم الحاويات (**Railway**، **Render**، **Fly.io**، **DigitalOcean App Platform**، أو أي خادم **VPS**):

```bash
cd mars-ai
cp .env.example .env
# أضف GEMINI_API_KEY أو OPENAI_API_KEY داخل .env (اختياري)
docker compose up -d --build
```

أو باستخدام `docker` مباشرة بدون Compose:

```bash
docker build -t mars-ai .
docker run -d --name mars-ai -p 8080:8080 \
  --env-file .env \
  -v mars_ai_data:/app/data \
  --restart unless-stopped \
  mars-ai
```

> *ملاحظة:* يقرأ الخادم متغير `PORT` تلقائياً من بيئة الاستضافة السحابية، ويحتوي `Dockerfile` على `HEALTHCHECK` مدمج على `/api/health`.

## النشر على منصات الاستضافة السحابية
- **Render** ([render.yaml](render.yaml)): اربط المستودع كـ Blueprint ثم أدخل `GEMINI_API_KEY` أو `OPENAI_API_KEY` في لوحة البيئة. (للاستخدام على الخطة المجانية `free` احذف قسم `disk` وسيعمل الحفظ المحلي بالمتصفح تلقائياً.)
- **Fly.io** ([fly.toml](fly.toml)): يفعّل `HTTPS` إجبارياً (مطلوب لتثبيت PWA) وVolume دائم لـ `/app/data`:
  ```bash
  fly launch --copy-config --no-deploy
  fly secrets set GEMINI_API_KEY=your_key_here
  fly deploy
  ```
- **Railway** ([railway.json](railway.json)): اربط المستودع وسيبني تلقائياً من `Dockerfile` مع فحص صحة على `/api/health`، وأضف المتغيرات المطلوبة من تبويب **Variables**. (لحفظ `/app/data` بشكل دائم أضف Volume في لوحة Railway.)
- **Vercel** ([vercel.json](vercel.json) + `api/`): استورد المستودع مباشرة إلى Vercel (بدون أوامر بناء) وأضف `GEMINI_API_KEY` أو `OPENAI_API_KEY` في Environment Variables. *(على الاستضافات serverless تُحفظ المحادثات في `localStorage` داخل المتصفح.)*
- **Netlify** ([netlify.toml](netlify.toml) + `netlify/functions/`): اربط المستودع بـ Netlify مع إعداد المتغيرات في **Site configuration → Environment variables**.
- **Hugging Face Spaces**: يدعم المستودع النشر المباشر كـ **Docker Space** عبر ترويسة YAML أعلى هذا الملف (`sdk: docker` و`app_port: 8080`). أضف `GEMINI_API_KEY` أو `OPENAI_API_KEY` من تبويب **Secrets**.
- **Heroku** ([Procfile](Procfile)، [heroku.yml](heroku.yml)، [app.json](app.json)): يعمل مباشرة سواء عبر Node.js Buildpack (`web: node server.js`) أو Container Stack (`Dockerfile`).
