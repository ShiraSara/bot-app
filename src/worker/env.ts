export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;

  /** Password for the dashboard / admin API. Required. */
  ADMIN_PASSWORD?: string;

  /** Permanent System User token with whatsapp_business_messaging. */
  WHATSAPP_TOKEN?: string;
  /** "Phone number ID" from the WhatsApp section of the Meta app (not the phone number itself). */
  WHATSAPP_PHONE_NUMBER_ID?: string;
  /** Meta app secret, used to verify that webhooks really come from Meta. */
  WHATSAPP_APP_SECRET?: string;
  /** Any string you choose; paste the same one into the webhook settings in Meta. */
  WHATSAPP_VERIFY_TOKEN?: string;
  /** The shared number in international format without "+", for wa.me links (e.g. 972501234567). */
  WHATSAPP_DISPLAY_NUMBER?: string;

  /** Overrides for local testing. */
  WHATSAPP_API_BASE?: string;
  WHATSAPP_API_VERSION?: string;
  /** Local development only: accept webhooks without a signature. */
  ALLOW_UNSIGNED_WEBHOOKS?: string;
  /** Google Gemini key for "build a bot from a spec". Optional. */
  GEMINI_API_KEY?: string;
  /** Gemini model, default gemini-3.5-flash-lite. */
  GEMINI_MODEL?: string;
  GEMINI_API_BASE?: string;
  /** Reply to people who write without an entry code and aren't in any bot. */
  DEFAULT_REPLY?: string;
}
