// Kinooza push-send: notifications мөр үүсэхэд (DB trigger) бүх төхөөрөмж рүү push илгээнэ.
// Android: Firebase Cloud Messaging (HTTP v1) — secret FCM_SERVICE_ACCOUNT (service account JSON).
// iOS: APNs — secrets APNS_KEY_P8, APNS_KEY_ID, APNS_TEAM_ID, APNS_TOPIC (mn.kinooza.app).
// Secret байхгүй бол тухайн платформыг алгасна. Нэг мэдэгдлийг зөвхөн нэг удаа илгээнэ (sent_at).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

const b64url = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
function pemToDer(pem: string) { const b = atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); }

async function fcmAccessToken(sa: { client_email: string; private_key: string; token_uri?: string }) {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: "RS256", typ: "JWT" });
  const claim = enc({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: sa.token_uri || "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch(sa.token_uri || "https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${b64url(sig)}` }) });
  const j = await r.json(); if (!j.access_token) throw new Error("FCM token: " + JSON.stringify(j)); return j.access_token as string;
}
async function apnsJwt(p8: string, kid: string, team: string) {
  const head = enc({ alg: "ES256", kid }), claim = enc({ iss: team, iat: Math.floor(Date.now() / 1000) });
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(p8), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${claim}`));
  return `${head}.${claim}.${b64url(sig)}`;
}
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let id = 0; try { id = Number((await req.json()).id); } catch { /* */ }
  if (!id) return json({ error: "id" }, 400);
  // Зөвхөн нэг удаа: sent_at хоосон мөрийг түгжиж авна
  const { data: n } = await sb.from("notifications").update({ sent_at: new Date().toISOString() }).eq("id", id).is("sent_at", null).select().maybeSingle();
  if (!n) return json({ ok: true, skipped: "already sent or missing" });
  const { data: toks } = await sb.from("push_tokens").select("token,platform").eq("enabled", true);
  const tokens = toks || [];
  const data: Record<string, string> = { nid: String(n.id), url: n.movie_id ? `https://kinooza.com/?m=${n.movie_id}` : "https://kinooza.com/" };
  if (n.movie_id) data.movie_id = String(n.movie_id);
  let sent = 0; const dead: string[] = [];

  const saRaw = Deno.env.get("FCM_SERVICE_ACCOUNT");
  const andr = tokens.filter((t) => t.platform === "android");
  if (saRaw && andr.length) {
    const sa = JSON.parse(saRaw); const at = await fcmAccessToken(sa);
    await pool(andr, 20, async (t) => {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, { method: "POST", headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: { token: t.token, notification: { title: n.title, body: n.body || "" }, data, android: { priority: "high", notification: { channel_id: "kinooza", color: "#ff2d55" } } } }) });
      if (r.ok) sent++; else { const e = await r.text(); if (/UNREGISTERED|INVALID_ARGUMENT|NOT_FOUND/.test(e)) dead.push(t.token); }
    });
  }
  const p8 = Deno.env.get("APNS_KEY_P8"), kid = Deno.env.get("APNS_KEY_ID"), team = Deno.env.get("APNS_TEAM_ID") || "A4V5B2H5M6", topic = Deno.env.get("APNS_TOPIC") || "mn.kinooza.app";
  const ios = tokens.filter((t) => t.platform === "ios");
  if (p8 && kid && ios.length) {
    const jwt = await apnsJwt(p8, kid, team);
    await pool(ios, 20, async (t) => {
      const r = await fetch(`https://api.push.apple.com/3/device/${t.token}`, { method: "POST", headers: { authorization: `bearer ${jwt}`, "apns-topic": topic, "apns-push-type": "alert", "apns-priority": "10" },
        body: JSON.stringify({ aps: { alert: { title: n.title, body: n.body || "" }, sound: "default" }, ...data }) });
      if (r.ok) sent++; else { const e = await r.text(); if (r.status === 410 || /BadDeviceToken|Unregistered/.test(e)) dead.push(t.token); }
    });
  }
  if (dead.length) await sb.from("push_tokens").delete().in("token", dead);
  await sb.from("notifications").update({ sent_count: sent }).eq("id", n.id);
  return json({ ok: true, sent, removed: dead.length, fcm: !!saRaw, apns: !!(p8 && kid) });
});
