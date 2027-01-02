import type { Context } from "@fedify/fedify";
import { isActor, type Actor } from "@fedify/vocab";
import { getLogger } from "@logtape/logtape";
import { BLOG_IDENTIFIER } from "./constants";
import type { ContextData } from "./index";
import { getProfile } from "./profile";

const logger = getLogger(["dominikhofer", "federation"]);

/** Followers per run, which keeps a run within the Workers free plan's limits. */
const BATCH_SIZE = 10;

/**
 * Updates the names and avatars of some followers. Mastodon does not announce changes to
 * accounts it follows, and deletes replaced avatars. The followers are random, so that
 * none of them can hold up the others, whatever its server answers.
 */
export async function refreshFollowers(ctx: Context<ContextData>): Promise<void> {
  const { store } = ctx.data;
  const documentLoader = await ctx.getDocumentLoader({ identifier: BLOG_IDENTIFIER });
  for (const { actorId } of await store.getRandomFollowers(BATCH_SIZE)) {
    try {
      const actor = await ctx.lookupObject(actorId, { documentLoader });
      if (!isActor(actor) || actor.id?.href !== actorId) throw new Error("The account was not found");
      await store.saveFollowerProfile(actorId, await getProfile(ctx, actor as Actor & { id: URL }));
    } catch (error) {
      logger.warn("Refreshing follower {follower} failed: {error}", { follower: actorId, error });
    }
  }
}
