import type { Context } from "@fedify/fedify";
import type { Actor } from "@fedify/vocab";
import { truncate } from "../lib/text";
import type { Profile } from "./store";

// Other servers decide how long these are, and the dashboard loads hundreds of them at once.
export const MAX_URL_LENGTH = 2000;
const MAX_NAME_LENGTH = 200;

/** The address of a web link, or undefined for anything else, such as a `javascript:` URL. */
export const webUrl = (url: unknown): string | undefined =>
  url instanceof URL && /^https?:$/.test(url.protocol) && url.href.length <= MAX_URL_LENGTH ? url.href : undefined;

/** The name, link and avatar that an account shows. */
export async function getProfile(ctx: Context<unknown>, actor: Actor & { id: URL }): Promise<Profile> {
  // An icon that does not load must not cost the account its follow, like or reply.
  const { documentLoader, contextLoader } = ctx;
  const icon = await actor.getIcon({ documentLoader, contextLoader, suppressError: true });
  const username = actor.preferredUsername?.toString();
  return {
    name: truncate(actor.name?.toString() || username || actor.id.host, MAX_NAME_LENGTH, "…"),
    url: webUrl(actor.url) ?? actor.id.href,
    handle: username ? truncate(`@${username}@${actor.id.host}`, MAX_NAME_LENGTH, "…") : null,
    avatar: webUrl(icon?.url) ?? null,
  };
}
