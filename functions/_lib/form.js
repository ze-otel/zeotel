/*
 * ZE-OTEL website forms on Cloudflare Pages.
 *
 * Used by functions/thank-you/index.js and functions/ar/thank-you/index.js,
 * which only handle POST, so GET /thank-you/ and /ar/thank-you/ keep serving
 * the static thank-you pages. Netlify does not run this folder: on Netlify the
 * same forms keep going to Netlify Forms (data-netlify="true").
 *
 * Needs two environment variables in Cloudflare Pages:
 *   RESEND_API_KEY  the Resend API key
 *   FORM_TO         the address that receives the form emails
 * Spam checks (honeypot, timing, links, field checks, Turnstile) are in spam.js.
 */

import { spamReason } from "./spam.js";

const RESEND_URL = "https://api.resend.com/emails";
const FROM = "ZE-OTEL Website <onboarding@resend.dev>";
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
// Not listed in the email: the honeypot, the file itself and the spam-check fields.
const NOT_LISTED = new Set(["company_website", "attachment", "form_ts", "form_sent", "cf-turnstile-response"]);
// Order of the "Tracking" block; "utm_*" stands for every utm_ field, in form order.
const TRACKING_ORDER = ["form-name", "lang", "page", "ref", "utm_*", "landing_page", "referrer"];

export async function handleFormPost(context, thankYouPath) {
  const { request, env } = context;
  const redirect = () => Response.redirect(new URL(thankYouPath, request.url).toString(), 303);

  let formData;
  try {
    formData = await request.formData();
  } catch (err) {
    console.error("Form: could not read the request body", err);
    return redirect();
  }

  // Spam: drop silently and show the thank-you page anyway, so bots learn nothing.
  let reason = null;
  try {
    reason = await spamReason(formData, env, request);
  } catch (err) {
    console.error("Form: spam check failed", err);
  }
  if (reason) {
    console.warn(`Form dropped (${reason}): ${formData.get("form-name") || "form"}`);
    return redirect();
  }

  try {
    await sendSubmission(env, formData);
  } catch (err) {
    console.error("Form: sending failed", err);
  }
  return redirect();
}

async function sendSubmission(env, formData) {
  if (!env.RESEND_API_KEY || !env.FORM_TO) {
    console.error("Form: RESEND_API_KEY or FORM_TO is not set, the submission was not sent");
    return;
  }

  const fields = collectFields(formData);
  const first = (name) => (fields.get(name) || [])[0] || "";

  const lines = [];
  for (const [name, values] of fields) {
    if (!isTracking(name)) lines.push(fieldLine(name, values));
  }

  const attachments = [];
  const file = formData.get("attachment");
  if (isFile(file) && file.size > 0) {
    const fileName = file.name || "attachment";
    if (file.size <= MAX_ATTACHMENT_BYTES) {
      attachments.push({ filename: fileName, content: await toBase64(file) });
    } else {
      lines.push(`Attachment too large: ${fileName} (${formatSize(file.size)})`);
    }
  }

  const tracking = trackingNames(fields).map((name) => fieldLine(name, fields.get(name)));
  const text = lines.join("\n") + (tracking.length ? "\n\nTracking\n" + tracking.join("\n") : "") + "\n";

  const subject = oneLine(
    `New website request: ${first("form-name") || "form"} - ${first("name") || "no name"} - ${first("company") || first("country") || "-"}`
  ).slice(0, 200);

  const payload = { from: FROM, to: [env.FORM_TO], subject, text };
  const visitorEmail = first("email");
  if (isEmail(visitorEmail)) payload.reply_to = visitorEmail;
  if (attachments.length) payload.attachments = attachments;

  const res = await fetch(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    console.error("Form: Resend error", res.status, await res.text().catch(() => ""));
  }
}

// Every text field in form order; repeated names such as "scope[]" are grouped.
function collectFields(formData) {
  const fields = new Map();
  for (const [name, value] of formData.entries()) {
    if (NOT_LISTED.has(name) || typeof value !== "string") continue;
    if (!fields.has(name)) fields.set(name, []);
    const v = value.replace(/\r\n?/g, "\n").trim();
    if (v) fields.get(name).push(v);
  }
  return fields;
}

function isTracking(name) {
  return TRACKING_ORDER.includes(name) || name.startsWith("utm_");
}

function trackingNames(fields) {
  const rank = (name) => TRACKING_ORDER.indexOf(name.startsWith("utm_") ? "utm_*" : name);
  return [...fields.keys()].filter(isTracking).sort((a, b) => rank(a) - rank(b));
}

function fieldLine(name, values) {
  const label = name.endsWith("[]") ? name.slice(0, -2) : name;
  return `${label}: ${values.length ? values.join(", ") : "-"}`;
}

function oneLine(value) {
  return String(value).replace(/\s+/g, " ").trim();
}

function isEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]{2,}$/.test(value);
}

function isFile(value) {
  return value !== null && typeof value === "object" && typeof value.arrayBuffer === "function" && typeof value.size === "number";
}

// Base64 in chunks whose length is a multiple of 3, so each piece encodes on its own
// and the pieces join into one valid string, without huge argument lists.
async function toBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const CHUNK = 3 * 8190;
  const parts = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))));
  }
  return parts.join("");
}

function formatSize(bytes) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
