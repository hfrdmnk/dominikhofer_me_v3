import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
  worker: {
    name: "dominikhofer-me",
    entrypoint: "./src/worker.ts",
    compatibilityDate: "2026-10-12",
    compatibilityFlags: ["nodejs_compat"],
    // Deploys go to dominikhofer-me.<account>.workers.dev. dominikhofer.me is attached
    // as a custom domain in the dashboard during the switch from Dokploy.
    workersDev: true,
    assets: {
      // Static files are served before the Worker runs, except these, whose CORS preflights the Worker answers.
      runWorkerFirst: ["/.well-known/about.md", "/.well-known/contact.vcf", "/.well-known/following.opml"],
    },
    observability: { enabled: true },
    triggers: [
      // Rebuilds the site every 2 hours through the Worker's scheduled() handler, which
      // calls a Workers Builds deploy hook for main. Needs the DEPLOY_HOOK_URL secret.
      triggers.scheduled({ schedule: "0 */2 * * *" }),
      // Every 5 minutes, scrobbles Spotify to teal.fm (src/scrobbler.ts); see SEQUOIA.md for its secrets.
      triggers.scheduled({ schedule: "*/5 * * * *" }),
      triggers.queue({ name: "dominikhofer-me-fedify", maxRetries: 10 }),
    ],
    env: {
      ASSETS: bindings.assets(),
      // Fediverse state: followers, keys, announced posts, replies and Fedify's cache.
      // Apply migrations with `pnpm db:migrate`, which needs the same ID.
      DB: bindings.d1({ id: "1bed7a74-98bd-4d79-999f-34879ee6fd4a" }),
      // Outgoing activities, delivered by the Worker's queue() handler.
      FEDIFY_QUEUE: bindings.queue({ name: "dominikhofer-me-fedify" }),
    },
  },
});
