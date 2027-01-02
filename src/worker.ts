// Worker entry: Astro answers requests and Fedify delivers queued activities.
import { handle } from "@astrojs/cloudflare/handler";
import type { Message } from "@fedify/fedify";
import { getLogger } from "@logtape/logtape";
import { getContextData, getFederation } from "./federation";
import { refreshFollowers } from "./federation/followers";
import { getKvStore, getMessageQueue } from "./lib/platform";
import { scrobble, type ScrobblerEnv } from "./scrobbler";
import { SITE } from "./site";

const logger = getLogger(["dominikhofer", "federation"]);

// SocialSpec files are static and get their CORS headers from _headers. The Worker runs
// first for them (see cloudflare.config.ts) to answer browser preflights.
const SOCIALSPEC_FILES = new Set(["/.well-known/about.md", "/.well-known/contact.vcf", "/.well-known/following.opml"]);
const PREFLIGHT_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
};

const SCROBBLE_CRON = "*/5 * * * *";

export default {
  fetch(request, env, context) {
    if (SOCIALSPEC_FILES.has(new URL(request.url).pathname)) {
      return request.method === "OPTIONS"
        ? new Response(null, { status: 204, headers: PREFLIGHT_HEADERS })
        : env.ASSETS.fetch(request);
    }
    return handle(request, env, context);
  },
  async queue(batch: MessageBatch<unknown>): Promise<void> {
    const federation = await getFederation();
    const queue = getMessageQueue();
    for (const message of batch.messages) {
      try {
        // The queue wraps each task; processMessage unwraps it.
        const task = await queue.processMessage(message.body);
        await federation.processQueuedTask(getContextData(), task.message as Message);
        message.ack();
      } catch (error) {
        logger.error("Queued task failed: {error}", { error });
        message.retry();
      }
    }
  },
  // Scrobbles Spotify on one cron in cloudflare.config.ts. On the other, starts a Workers Builds
  // build of main, which rebuilds the site, and refreshes follower profiles.
  async scheduled(controller, env) {
    if (controller.cron === SCROBBLE_CRON) return scrobble(env as Env & ScrobblerEnv);
    await getKvStore().deleteExpired();
    const { DEPLOY_HOOK_URL } = env as Env & { DEPLOY_HOOK_URL?: string };
    if (!DEPLOY_HOOK_URL) throw new Error("DEPLOY_HOOK_URL is not set");
    const response = await fetch(DEPLOY_HOOK_URL, { method: "POST" });
    if (!response.ok) {
      throw new Error(`Deploy hook failed: ${response.status} ${await response.text()}`);
    }
    const federation = await getFederation();
    await refreshFollowers(federation.createContext(new URL(SITE.url), getContextData()));
  },
} satisfies ExportedHandler<Env>;
