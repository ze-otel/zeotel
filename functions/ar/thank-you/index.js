// Cloudflare Pages Function for the Arabic forms (action="/ar/thank-you/").
// POST only: GET /ar/thank-you/ keeps serving the static thank-you page.
import { handleFormPost } from "../../_lib/form.js";

export function onRequestPost(context) {
  return handleFormPost(context, "/ar/thank-you/");
}
