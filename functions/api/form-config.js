// GET /api/form-config: tells the page whether to show the Cloudflare Turnstile check.
// The site key is public. It comes from the TURNSTILE_SITE_KEY variable so Turnstile can be
// switched on in Cloudflare without a code change. It is only returned when both keys are set,
// because only then does the server (functions/_lib/spam.js) require a Turnstile token.
export function onRequestGet({ env }) {
  const on = Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);
  return new Response(JSON.stringify({ turnstileSiteKey: on ? env.TURNSTILE_SITE_KEY : null }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
