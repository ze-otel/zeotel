/*
 * Spam checks for the website forms (quick-quote and rfq), run on the server
 * before any email is sent. A submission that fails any check is dropped
 * silently: the visitor still gets the normal thank-you page, so bots learn nothing.
 *
 * Cloudflare Turnstile is checked only when both variables are set in Cloudflare Pages:
 *   TURNSTILE_SITE_KEY    public site key (also served to the page by /api/form-config)
 *   TURNSTILE_SECRET_KEY  secret key, used here to verify the token
 */

const MIN_FILL_MS = 4000;
const HONEYPOT = "company_website";
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// The RFQ page asks visitors to send large files as a download link in the message,
// so links to these file-sharing services are allowed there (and only there).
const FILE_SHARE_HOSTS = [
  "wetransfer.com", "we.tl", "drive.google.com", "docs.google.com", "dropbox.com",
  "dropboxusercontent.com", "onedrive.live.com", "1drv.ms", "sharepoint.com", "icloud.com", "box.com",
];

// "http:", "https:", "www.", "<a ", "[url" or anything shaped like "domain.tld/".
const LINK_RE = /https?:|www\.|<a[\s>]|\[url|[a-z0-9-]\.[a-z]{2,}\//i;
// Finds whole links, to check each one against FILE_SHARE_HOSTS.
const URL_FIND_RE = /(?:https?:\/\/|www\.)[^\s<>"'()]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s<>"'()]*/gi;
const DIGIT_RE = /[0-9٠-٩۰-۹]/;

// Returns why the submission is spam, or null when it may be sent.
export async function spamReason(formData, env, request) {
  const value = (name) => {
    const v = formData.get(name);
    return typeof v === "string" ? v : "";
  };

  // 1. Honeypot: hidden with CSS, so only bots fill it.
  if (formData.get(HONEYPOT) !== null && (typeof formData.get(HONEYPOT) !== "string" || value(HONEYPOT).trim() !== "")) {
    return "honeypot filled";
  }

  // 2. Time: the page records when it loaded (form_ts) and when it was sent (form_sent),
  //    both from the visitor's own clock, so a wrong clock on the device does not matter.
  const loaded = Number(value("form_ts"));
  const sent = Number(value("form_sent"));
  if (!(loaded > 0) || !(sent > 0)) return "no timestamp";
  if (sent - loaded < MIN_FILL_MS) return "sent too fast";

  // 3. Links in the name, size or message (file-sharing links allowed in the RFQ message).
  const isRfq = value("form-name") === "rfq";
  if (hasLink(value("name"))) return "link in name";
  if (hasLink(value("size"))) return "link in size";
  if (hasLink(value("message"), isRfq)) return "link in message";

  // 4. Field checks.
  if (DIGIT_RE.test(value("name"))) return "digits in name";
  if (!phoneOk(value("phone"))) return "bad phone";

  // 5. Cloudflare Turnstile (last, so obvious spam never costs a verification call).
  return verifyTurnstile(env, value("cf-turnstile-response"), request);
}

export function hasLink(text, allowFileShare = false) {
  let t = String(text || "");
  if (allowFileShare) t = t.replace(URL_FIND_RE, (url) => (isFileShare(url) ? " " : url));
  return LINK_RE.test(t);
}

function isFileShare(url) {
  const host = url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#:\s]/)[0].toLowerCase();
  return FILE_SHARE_HOSTS.some((d) => host === d || host.endsWith("." + d));
}

// Optional field. When filled: digits only (spaces, dashes, dots, brackets and a leading + or 00 are ignored),
// 7 to 15 digits. The page sends it in international form, such as "+966 55 123 4567".
export function phoneOk(raw) {
  const v = asciiDigits(String(raw || "").trim());
  if (!v) return true;
  const digits = v.replace(/[\s\-.()/]/g, "").replace(/^\+/, "").replace(/^00/, "");
  return /^\d{7,15}$/.test(digits);
}

function asciiDigits(s) {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

async function verifyTurnstile(env, token, request) {
  if (!env.TURNSTILE_SECRET_KEY || !env.TURNSTILE_SITE_KEY) return null; // not switched on yet
  if (!token) return "turnstile: no token";
  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET_KEY);
  body.append("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) body.append("remoteip", ip);
  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, { method: "POST", body });
    const out = await res.json();
    if (out && out.success === true) return null;
    return "turnstile: " + ((out && out["error-codes"]) || []).join(",");
  } catch (err) {
    // If Cloudflare's check itself is unreachable, let the request through rather than lose a real client.
    console.error("Form: Turnstile verification unavailable, submission allowed", err);
    return null;
  }
}
