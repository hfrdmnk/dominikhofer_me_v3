// Authorizes the scrobbler to read your Spotify listening history once, and stores its
// refresh token as the Worker secret SPOTIFY_REFRESH_TOKEN. See SEQUOIA.md.
// Usage: SPOTIFY_CLIENT_ID=… SPOTIFY_CLIENT_SECRET=… node scripts/spotify-login.mjs
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";

const { SPOTIFY_CLIENT_ID: clientId, SPOTIFY_CLIENT_SECRET: clientSecret } = process.env;
if (!clientId || !clientSecret) {
  console.error("Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.");
  process.exit(1);
}

const redirectUri = "http://127.0.0.1:8888/callback";
const state = crypto.randomUUID();
const authorizeUrl = `https://accounts.spotify.com/authorize?${new URLSearchParams({
  client_id: clientId,
  response_type: "code",
  redirect_uri: redirectUri,
  scope: "user-read-recently-played",
  state,
})}`;

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", redirectUri);
  if (url.pathname !== "/callback") return response.writeHead(404).end();
  server.close();
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("state") !== state) {
    response.writeHead(400).end("Spotify did not authorize the scrobbler.");
    console.error(`Authorization failed: ${url.searchParams.get("error") ?? "state mismatch"}`);
    process.exitCode = 1;
    return;
  }
  const tokenResponse = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri }),
  });
  const data = await tokenResponse.json();
  if (!tokenResponse.ok) {
    response.writeHead(500).end("The token exchange failed. See the terminal.");
    console.error(data);
    process.exitCode = 1;
    return;
  }
  response.end("Done. You can close this tab.");
  execFileSync("pnpm", ["exec", "wrangler", "secret", "put", "SPOTIFY_REFRESH_TOKEN"], {
    input: data.refresh_token,
    stdio: ["pipe", "inherit", "inherit"],
  });
});

server.listen(8888, "127.0.0.1", () => console.log(`Open this URL and allow access:\n\n${authorizeUrl}\n`));
