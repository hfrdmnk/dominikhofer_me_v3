import type { APIRoute } from "astro";
import { webUrl } from "../../federation/profile";
import { isSignedIn } from "../../lib/access";

export const prerender = false;

// SVGs are left out because they can contain scripts.
const IMAGE_TYPE = /^image\/(?:avif|gif|jpe?g|png|webp)\b/i;

/** Loads an account's avatar for the dashboard, so that its server never sees the browser. */
export const GET: APIRoute = async ({ request, url }) => {
  if (!(await isSignedIn(request))) return new Response("Forbidden", { status: 403 });
  const avatar = webUrl(URL.parse(url.searchParams.get("url") ?? ""));
  if (!avatar) return new Response("Bad request", { status: 400 });
  const response = await fetch(avatar);
  const type = response.headers.get("Content-Type") ?? "";
  if (!response.ok || !IMAGE_TYPE.test(type)) return new Response("Not found", { status: 404 });
  return new Response(response.body, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
};
