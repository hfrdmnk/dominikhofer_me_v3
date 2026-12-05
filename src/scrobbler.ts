// Scrobbles Spotify to teal.fm: the Worker's cron copies new plays from Spotify's recently
// played tracks into fm.teal.feed.play records in the site's ATProto repo.
import { getPds, listRecords } from "./lib/atproto";
import { getKvStore } from "./lib/platform";
import { PLAY_COLLECTION, playFromSpotify, type Play, type SpotifyPlay } from "./lib/teal";
import { SITE } from "./site";

export interface ScrobblerEnv {
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
  /** From `node scripts/spotify-login.mjs`. */
  SPOTIFY_REFRESH_TOKEN?: string;
  /** An app password of the site's ATProto account. */
  ATP_APP_PASSWORD?: string;
}

const SPOTIFY_TOKEN_KEY = ["scrobbler", "spotifyRefreshToken"] as const;
const PDS_SESSION_KEY = ["scrobbler", "pdsSession"] as const;

async function spotifyAccessToken(clientId: string, clientSecret: string, secretToken: string): Promise<string> {
  const kv = getKvStore();
  // Spotify may replace the refresh token. The stored one stays in use until the secret changes.
  const stored = await kv.get<{ from: string; token: string }>(SPOTIFY_TOKEN_KEY);
  const refreshToken = stored?.from === secretToken ? stored.token : secretToken;
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
  });
  if (!response.ok) throw new Error(`Spotify token refresh failed: ${response.status} ${await response.text()}`);
  const data: { access_token: string; refresh_token?: string } = await response.json();
  if (data.refresh_token && data.refresh_token !== refreshToken) {
    await kv.set(SPOTIFY_TOKEN_KEY, { from: secretToken, token: data.refresh_token });
  }
  return data.access_token;
}

const jwtExpiry = (jwt: string): number =>
  JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp * 1000;

/** An access token for the PDS, kept until it expires so that sessions stay well below its rate limit. */
async function pdsAccessToken(pds: string, password: string): Promise<string> {
  const kv = getKvStore();
  const stored = await kv.get<string>(PDS_SESSION_KEY);
  if (stored && jwtExpiry(stored) > Date.now() + 60_000) return stored;
  const response = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: SITE.atproto.did, password }),
  });
  if (!response.ok) throw new Error(`PDS sign-in failed: ${response.status} ${await response.text()}`);
  const { accessJwt }: { accessJwt: string } = await response.json();
  await kv.set(PDS_SESSION_KEY, accessJwt);
  return accessJwt;
}

export async function scrobble(env: ScrobblerEnv): Promise<void> {
  const { SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN, ATP_APP_PASSWORD } = env;
  if (!SPOTIFY_CLIENT_ID || !SPOTIFY_CLIENT_SECRET || !SPOTIFY_REFRESH_TOKEN || !ATP_APP_PASSWORD) {
    throw new Error("SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN and ATP_APP_PASSWORD must be set");
  }

  const accessToken = await spotifyAccessToken(SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN);
  const response = await fetch("https://api.spotify.com/v1/me/player/recently-played?limit=50", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error(`Spotify recently played failed: ${response.status} ${await response.text()}`);
  const { items }: { items: SpotifyPlay[] } = await response.json();

  // The repo is the record of what was scrobbled: only plays that ended after its newest record are new.
  const newest = await listRecords<Play>(PLAY_COLLECTION, 1);
  if (!newest.ok) throw new Error(`Reading the newest ${PLAY_COLLECTION} record failed`);
  const newestRkey = newest.records[0]?.uri.split("/").pop() ?? "";
  const writes = items
    .map(playFromSpotify)
    .filter(({ rkey }) => rkey > newestRkey)
    .map(({ rkey, play }) => ({ $type: "com.atproto.repo.applyWrites#create", collection: PLAY_COLLECTION, rkey, value: play }));
  if (writes.length === 0) return;

  const pds = await getPds();
  if (!pds) throw new Error("Resolving the PDS failed");
  const write = await fetch(`${pds}/xrpc/com.atproto.repo.applyWrites`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await pdsAccessToken(pds, ATP_APP_PASSWORD)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ repo: SITE.atproto.did, writes }),
  });
  if (!write.ok) throw new Error(`Writing ${writes.length} plays failed: ${write.status} ${await write.text()}`);
}
