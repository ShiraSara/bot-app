export const metadata = { title: "Privacy Policy · מדיניות פרטיות" };

export default function Privacy() {
  return (
    <div className="card" style={{ maxWidth: 760, margin: "0 auto" }}>
      <h1>מדיניות פרטיות</h1>
      <p>
        השירות מפעיל בוטים בוואטסאפ עבור עסקים וקמפיינים. כשאת/ה שולח/ת הודעה למספר שלנו, אנחנו שומרים את מספר הטלפון, השם שמופיע בפרופיל
        הוואטסאפ, תוכן ההודעות (כולל תמונות שנשלחו) ואת הבחירות בשיחה.
      </p>
      <p>
        המידע משמש רק כדי לענות לך, להעביר את הפנייה לנציג/ה כשצריך, ולמדוד את ביצועי הקמפיין. איננו מוכרים את המידע ואיננו משתפים אותו עם צד
        שלישי, מלבד ספקי התשתית שמפעילים את השירות (Meta / WhatsApp ו-Cloudflare).
      </p>
      <p>אפשר לבקש בכל עת למחוק את המידע שלך – שלח/י לנו בוואטסאפ את המילה &quot;מחיקה&quot; או בקשה לנציג/ה, והמידע יימחק.</p>

      <h1 className="ltr" style={{ marginTop: 32 }}>
        Privacy Policy
      </h1>
      <div className="ltr" dir="ltr">
        <p>
          This service runs WhatsApp bots for businesses and campaigns. When you message our number we store your phone number, WhatsApp
          profile name, the content of your messages (including images you send) and the choices you make in the conversation.
        </p>
        <p>
          This data is used only to reply to you, to hand your request to a human agent when needed, and to measure campaign performance. We
          do not sell your data or share it with third parties other than the infrastructure providers that run the service (Meta / WhatsApp
          and Cloudflare).
        </p>
        <p>You can ask us to delete your data at any time by messaging us on WhatsApp and asking for deletion.</p>
      </div>
    </div>
  );
}
