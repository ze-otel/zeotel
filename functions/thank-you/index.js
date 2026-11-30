// Cloudflare Pages Function for the English forms (action="/thank-you/").
// POST only: GET /thank-you/ keeps serving the static thank-you page.
import { handleFormPost } from "../_lib/form.js";

export function onRequestPost(context) {
  return handleFormPost(context, "/thank-you/");
}
