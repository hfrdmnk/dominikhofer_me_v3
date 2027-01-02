# Publishing and deployment

Cloudflare Workers Builds owns production publishing and deployment. It builds every push, and the Worker's cron calls a deploy hook for `main` every two hours. The build command, `scripts/workers-build.sh`, runs the tests, publishes to Standard Site with Sequoia on `main`, and builds the site with Astro. The deploy command, `scripts/workers-deploy.sh`, runs only for `main`: it deploys the Worker, applies database migrations, and announces new posts to fediverse followers and on Bluesky. It skips everything if `main` has a newer commit, because builds can overlap. Other branches upload a preview version instead.

Sequoia state lives in `node_modules/.astro/sequoia`, which Workers Builds caches between builds together with Astro's resized images. On the first run or after cache loss, Sequoia's `autoSync` rebuilds state from the Standard Site records in the PDS before scanning. Existing documents are therefore recognized instead of being published again.

Sequoia runs twice, so that no Bluesky post links a page that is not live yet. Before the build, `scripts/publish-sequoia.sh` only publishes Standard Site documents. After the deploy, `scripts/publish-sequoia.sh --bluesky` waits until the page of each new post loads, then posts it. A post is new if it is from the last seven days (`maxAgeDays` in `sequoia.json`) and its document in the PDS has no `bskyPostRef`. If a page does not load within about a minute, the deploy command fails and the next build tries again.

`scripts/publish-sequoia.sh` owns frontmatter eligibility and state injection. Posts marked `archived: true` or `draft: true` are excluded from Standard Site, and posts dated in the future wait until their date has passed, like on the site itself. The wrapper stops if an archived post still carries the `atUri` of a previously published Standard Site document. It writes each post's `atUri` into the checkout before the build, so pages link their Standard Site document.

## What runs where

Every page is prebuilt into `.cloudflare/output` and served as a static asset. The Worker (`src/worker.ts`) only runs for:

- the last played track in the top bar and navigation, a server island cached for 60 seconds that reads the newest teal.fm play from the PDS,
- the Spotify scrobbler, every 5 minutes,
- replies below posts, a server island that merges fediverse replies from D1 with live Bluesky replies,
- the fediverse endpoints: `/.well-known/webfinger`, `/users/blog`, `/inbox`, `/ap/posts/{slug}` and `/ap/sync`,
- the private dashboard at `/fediverse`.

Bookhive, Semble, the newsletter archive and the race art are fetched at build time. The two-hourly rebuild keeps them current.

## Fediverse

The blog is the fediverse account `@blog@dominikhofer.me`. Following it delivers each new post as an Article with title, description and link. Public replies to those posts, and answers to them that mention the blog, appear below the post right away as threads, sanitized to text formatting and links. Archived, feed-only and external posts are not published.

After each deploy, the deploy command calls `POST /ap/sync`. It compares `/ap/posts.json` with the posts already announced and sends `Create`, `Update` or `Delete` to followers. The first sync records the existing posts without sending anything, and so do later syncs for posts older than seven days.

Fedify keeps its state in Cloudflare: D1 (`DB`) for followers, keys, announced posts and replies, KV (`FEDIFY_KV`) for its cache, and a queue (`FEDIFY_QUEUE`) for outgoing deliveries, which the Worker's `queue()` handler sends.

## Dashboard

`https://fediverse.dominikhofer.me/fediverse` lists the blog's followers and the latest 100 follows, likes, boosts and replies. It is private: Cloudflare Access asks for a login, and `src/pages/fediverse.astro` checks the token that Access adds to each request, so the page stays closed on the Worker's other hostnames and until Access is set up. `pnpm dev` shows it at `/fediverse` without a login.

Avatars load through `/fediverse/avatar`, so that the servers of other accounts see Cloudflare instead of your browser. Likes and boosts are stored from the deploy that added the dashboard on. The two-hourly cron refreshes the names and avatars of ten random followers.

## Bluesky replies

Replies come from the first Bluesky post of `@dominikhofer.me` that linked the article: the post Sequoia recorded as `bskyPostRef` on the Standard Site document, or else the oldest post that a Bluesky search finds for the URL. Hidden replies and accounts that opt out of logged-out visibility are left out.

## Scrobbler

`src/scrobbler.ts` copies Spotify plays to [teal.fm](https://teal.fm). Every 5 minutes, the Worker's cron reads the last 50 plays from Spotify's recently played tracks and writes the ones newer than the newest `fm.teal.feed.play` record into the repo of `@dominikhofer.me`. Each record is keyed by the time its play ended, so the repo itself records what was already scrobbled. Spotify only lists plays of 30 seconds or more. The scrobbler has no HTTP endpoint: it reads only the Spotify account that signed in with `scripts/spotify-login.mjs` and writes only to the site's repo.

The Spotify refresh token and the PDS session are stored in D1, in the same key–value table as Fedify's cache.

## Setup

1. In the Worker's *Settings* > *Build*, connect this repository with production branch `main`, then set:

   ```text
   Build command:      ./scripts/workers-build.sh
   Deploy command:     ./scripts/workers-deploy.sh
   Preview command:    pnpm exec cf workers versions create --prebuilt
   Build cache:        enabled
   Build secrets:      ATP_APP_PASSWORD, FEDIFY_SYNC_TOKEN
   ```

   `FEDIFY_SYNC_TOKEN` is any long random string, such as `openssl rand -hex 32`.

   After a change to the Worker in the Cloudflare dashboard, the preview command fails until the next production deploy, because it has no `--force` option like `cf deploy`.
2. Check in *My Profile* > *API Tokens* that the build's API token has *D1: Edit* and *Queues: Edit*.
3. Create a deploy hook for `main` in *Settings* > *Build* > *Deploy Hooks*.
4. Add the Worker's secrets once:

   ```sh
   pnpm exec cf workers secrets update FEDIFY_SYNC_TOKEN --worker dominikhofer-me --type secret_text   # the same value as the build secret
   pnpm exec cf workers secrets update DEPLOY_HOOK_URL --worker dominikhofer-me --type secret_text     # the deploy hook's URL
   pnpm exec cf workers secrets update ATP_APP_PASSWORD --worker dominikhofer-me --type secret_text    # an app password for the scrobbler
   ```

   For the scrobbler, create an app in the [Spotify developer dashboard](https://developer.spotify.com/dashboard) with the Web API and the redirect URI `http://127.0.0.1:8888/callback`. Spotify requires the app's owner to have Premium. Store its credentials, then sign in once; the script prints the refresh token to store as the secret `SPOTIFY_REFRESH_TOKEN`, with `cf` or in the Worker's settings in the Cloudflare dashboard:

   ```sh
   pnpm exec cf workers secrets update SPOTIFY_CLIENT_ID --worker dominikhofer-me --type secret_text
   pnpm exec cf workers secrets update SPOTIFY_CLIENT_SECRET --worker dominikhofer-me --type secret_text
   SPOTIFY_CLIENT_ID=… SPOTIFY_CLIENT_SECRET=… node scripts/spotify-login.mjs
   ```

5. In a new Cloudflare account, create the database with `pnpm exec cf d1 create --name dominikhofer-me`, then put its ID in `cloudflare.config.ts` and the `db:migrate` script.
6. Push to `main`. The first deploy creates the KV namespace and the queue, and serves the site on `dominikhofer-me.<account>.workers.dev`. Attach `dominikhofer.me` as a custom domain in the Worker's settings (*Domains & Routes*); the domain must not have other DNS records for the same name. Publishing to Sequoia and the fediverse only runs on `main`.
7. For the dashboard, go to *Zero Trust* > *Access controls* > *Applications* and create a *Self-hosted and private* application with the public hostname `fediverse.dominikhofer.me`, no path, and a policy that allows only your email address. Store its *Application Audience (AUD) Tag* and your team domain as Worker secrets:

   ```sh
   pnpm exec cf workers secrets update ACCESS_AUD --worker dominikhofer-me --type secret_text
   pnpm exec cf workers secrets update ACCESS_TEAM_DOMAIN --worker dominikhofer-me --type secret_text   # https://<team>.cloudflareaccess.com, without a trailing slash
   ```

   Then attach `fediverse.dominikhofer.me` as a custom domain like in step 6, and add a redirect rule from `https://fediverse.dominikhofer.me/` to `https://fediverse.dominikhofer.me/fediverse`. The rule lives in Cloudflare because running the Worker for `/` would count every visit to the public home page against its request limit.

Cloudflare's Bot Fight Mode and managed challenges can block fediverse servers, which cannot solve challenges. If they are on, add a WAF skip rule for requests whose `Accept` or `Content-Type` header contains `application/activity+json` or `application/ld+json`.

The Workers free plan allows 10 ms of CPU time per request. Signing deliveries and verifying incoming signatures can exceed that; if the Worker logs show CPU limit errors, the Workers Paid plan ($5/month) raises the limit.

## Local development

```sh
pnpm dev             # Astro dev server, with local D1, KV and queue
pnpm test            # Markdown, blogroll and scrobbler tests
pnpm check           # type check
pnpm build && pnpm preview   # the built Worker in workerd
```

Put `FEDIFY_SYNC_TOKEN` in `.env` to use it locally. Apply the database schema locally with `pnpm db:migrate --local`.

## Self-hosting

The site is not tied to Cloudflare beyond `src/lib/platform.ts`, which hands out the database, key–value store, queue and built files, and `src/worker.ts`. To run it on Node.js:

1. Replace `@astrojs/cloudflare` with `@astrojs/node` in `astro.config.mjs` (`adapter: node({ mode: "standalone" })`).
2. Reimplement `src/lib/platform.ts`: wrap `node:sqlite` in the small `Sql` interface from `src/federation/sql.ts`, use `@fedify/sqlite` for the key–value store and message queue, and read `/ap/posts.json` from `dist/client`.
3. Apply `migrations/*.sql` to the SQLite database and start the server with `node dist/server/entry.mjs`. Start Fedify's queue with `federation.startQueue()`.
4. Serve the redirects in `static/_redirects` and the headers in `static/_headers` from the reverse proxy.
