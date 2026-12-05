import { listRecords } from "./atproto";
import { truncate } from "./text";
import { SITE } from "../site";

export const PLAY_COLLECTION = "fm.teal.feed.play";

/** The fields of an `fm.teal.feed.play` record that the site writes and reads. */
export interface Play {
  $type: typeof PLAY_COLLECTION;
  trackName: string;
  artists?: { artistName: string }[];
  releaseName?: string;
  duration?: number;
  playedTime?: string;
  isrc?: string;
  originUri?: string;
  musicServiceUri?: string;
  submissionClientAgent?: string;
}

/** An item of Spotify's `GET /me/player/recently-played`. */
export interface SpotifyPlay {
  played_at: string;
  track: {
    name: string;
    duration_ms: number;
    artists: { name: string }[];
    album?: { name?: string };
    external_ids?: { isrc?: string };
    external_urls?: { spotify?: string };
  };
}

const S32 = "234567abcdefghijklmnopqrstuvwxyz";

/** The ATProto TID for a time, with clock ID 0. TIDs sort by time as strings. */
export function tid(ms: number): string {
  let us = BigInt(ms) * 1000n;
  let timestamp = "";
  for (let i = 0; i < 11; i += 1) {
    timestamp = S32[Number(us % 32n)] + timestamp;
    us /= 32n;
  }
  return `${timestamp}22`;
}

/**
 * The play record for a Spotify play. Spotify reports when a play ended, which keys the
 * record, so that records sort in the order plays ended even when a track was skipped.
 */
export function playFromSpotify({ played_at, track }: SpotifyPlay): { rkey: string; play: Play } {
  const endedAt = Date.parse(played_at);
  return {
    rkey: tid(endedAt),
    play: {
      $type: PLAY_COLLECTION,
      trackName: track.name,
      artists: track.artists.map(({ name }) => ({ artistName: name })),
      releaseName: track.album?.name,
      duration: Math.round(track.duration_ms / 1000),
      playedTime: new Date(endedAt - track.duration_ms).toISOString(),
      isrc: track.external_ids?.isrc,
      originUri: track.external_urls?.spotify,
      musicServiceUri: "https://spotify.com",
      submissionClientAgent: "me.dominikhofer.scrobbler/1.0",
    },
  };
}

export interface Track {
  track: string;
  artist: string;
  url: string;
}

function trackFromPlay(play: Play | undefined): Track | undefined {
  const track = play?.trackName ?? "";
  const artist = play?.artists?.map(({ artistName }) => artistName).join(", ") ?? "";
  const url = play?.originUri?.startsWith("https://") ? play.originUri : SITE.teal.profile;
  return track && artist ? { track, artist, url } : undefined;
}

const CACHE_MS = 60_000;
let cached: { at: number; track: Promise<Track | undefined> } | undefined;

/** The last play in the site's repo, shared by all requests of this server instance for a minute. */
export function getLastTrack(): Promise<Track | undefined> {
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    cached = {
      at: Date.now(),
      track: listRecords<Play>(PLAY_COLLECTION, 1).then(({ records }) => trackFromPlay(records[0]?.value)),
    };
  }
  return cached.track;
}

export const trackLabel = ({ track, artist }: Track) => truncate(`${track}, ${artist}`, 60, "…");
