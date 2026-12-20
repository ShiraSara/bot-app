# Bot Studio

פלטפורמה לבניית בוטי וואטסאפ לקמפיינים: שאלוני התאמת מוצר, שאלות נפוצות, הגרלות והעברה לנציגה.
כל הבוטים יושבים על **מספר כללי אחד**. הקוד בהודעה הראשונה (`wa.me/972...?text=ZOMEE-NOA`) קובע לאיזה בוט נכנסים ומאיזו משפיענית הגיעו.

רץ כולו על Cloudflare: Worker (שרת + Webhook), D1 (מסד נתונים), Cron (הודעות המשך) ואתר סטטי לדשבורד.

## מה יש בדשבורד
- **בוטים** – יצירה מתבנית או מאפיון (✨ עם Gemini), שכפול, גיבוי וייבוא, עורך צמתים עם בדיקת מגבלות וואטסאפ בזמן אמת, מפה, קישורי קמפיין + QR, JSON, תצוגה מקדימה, טיוטה ופרסום.
- **שיחות** – שיחות שהועברו לנציגה, תשובה מתוך הדשבורד (בתוך חלון 24 השעות), לקיחת שיחה מהבוט והחזרה אליו.
- **נתונים** – לפי קוד כניסה: כניסות, אנשים, תוצאות שאלון, העברות לנציגה, ולאן הגיעו בבוט.
- **סימולטור** – כל הבוטים שבאוויר, בלי וואטסאפ.

## הגדרה ב-Cloudflare (פעם אחת)

הענף הראשי הוא `master`: Cloudflare (Workers Builds) בונה ומעלה לאוויר כל דחיפה אליו. דחיפה לענף אחר מפעילה בניית Preview בלבד.

1. **מסד נתונים:** Storage & Databases → D1 → Create, בשם `bot-app-db`. מעתיקים את ה-Database ID לתוך `wrangler.jsonc` (כבר מוגדר). הטבלאות נוצרות לבד בבקשה הראשונה, וגם zomee ובוט ההגרלה נטענים לבד.
2. **משתנים וסודות:** בפרויקט ה-Worker → Settings → Variables and Secrets:

| שם | סוג | מה זה |
|---|---|---|
| `ADMIN_PASSWORD` | Secret | הסיסמה לדשבורד. בלעדיה הדשבורד לא נפתח |
| `WHATSAPP_TOKEN` | Secret | טוקן קבוע של System User מ-Meta |
| `WHATSAPP_APP_SECRET` | Secret | App Secret של האפליקציה ב-Meta (App settings → Basic) |
| `WHATSAPP_VERIFY_TOKEN` | Secret | מחרוזת שאת ממציאה, ומדביקה את אותה מחרוזת ב-Meta |
| `WHATSAPP_PHONE_NUMBER_ID` | Text | ה-Phone number ID מעמוד WhatsApp → API Setup (לא מספר הטלפון) |
| `WHATSAPP_DISPLAY_NUMBER` | Text | המספר עצמו בפורמט `972501234567`, לקישורי wa.me |
| `GEMINI_API_KEY` | Secret | (רשות) מפתח Google Gemini, ל"בוט מאפיון" |
| `GEMINI_MODEL` | Text | (רשות) מודל ג'מיני, ברירת מחדל `gemini-3.5-flash-lite` |

**גיבוי:** הבוטים נשמרים במסד הנתונים, לא בגיט. בעמוד "בוטים" יש כפתור **⬇ גיבוי** שמוריד קובץ עם כל הבוטים, ו-**⬆ ייבוא** לשחזור (הבוטים חוזרים כטיוטה ומפרסמים אותם מחדש).

כל עוד `WHATSAPP_TOKEN` לא מוגדר, המערכת במצב בדיקה: הכל עובד ונשמר, אבל לא נשלח לוואטסאפ.

## חיבור ל-Meta

1. developers.facebook.com → Create App → סוג **Business** → מוסיפים **WhatsApp**.
2. בעמוד **API Setup** יש מספר בדיקה בחינם. מוסיפים את הטלפון שלך כנמען מורשה.
3. **Configuration → Webhook:**
   - Callback URL: `https://<הכתובת-שלך>.workers.dev/api/whatsapp/webhook`
   - Verify token: אותה מחרוזת כמו `WHATSAPP_VERIFY_TOKEN`
   - Webhook fields: מסמנים **messages**
4. שולחים מהטלפון `ZOMEE` למספר הבדיקה, והבוט עונה.
5. לייצור: מוסיפים מספר אמיתי, עוברים אימות עסק (Business Verification) ויוצרים System User עם הרשאה `whatsapp_business_messaging` לטוקן קבוע.

## פיתוח מקומי

```bash
npm install
cp .dev.vars.example .dev.vars
npm run dev          # בונה ומריץ את כל המערכת על http://localhost:8787
npm test             # בדיקות
npm run typecheck
npm run validate-bots
```

## מבנה

```
src/engine/   מנוע השיחה (פונקציות טהורות), ניתוב לפי קוד, ולידציה
src/worker/   Cloudflare Worker: Webhook, שליחה לוואטסאפ, D1, Cron, API לדשבורד
src/bots/     הבוטים שמגיעים עם הקוד ותבניות לבוט חדש
src/app/      הדשבורד (Next.js, מיוצא כאתר סטטי)
tests/        בדיקות
```

## Contact card and status viewers

- The **כרטיס איש קשר** step (`type: "contact"`) sends a contact card that can be saved with one tap, for example the number that posts WhatsApp statuses. You can send a message before the card, and the bot then continues to `next`.
- WhatsApp only shows a status to people who are saved on **both** phones. In **שיחות**, use **📇 ייצוא לקוחות לאנשי קשר** to download everyone who used a bot as a `.vcf` file (`GET /api/admin/contacts.vcf?bot=<id>`), then import that file in Google Contacts on the phone that posts statuses.
