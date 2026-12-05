import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { playFromSpotify } from "../src/lib/teal";

const { items } = JSON.parse(
  readFileSync(new URL("./fixtures/spotify/recently-played.json", import.meta.url), "utf8"),
);

test("keys Spotify plays by when they ended, so a skipped track still sorts after the one before it", () => {
  const [skipped, full] = items.map(playFromSpotify);
  assert.deepEqual(full, {
    rkey: "3n3w2hgn6ck22",
    play: {
      $type: "fm.teal.feed.play",
      trackName: "Full Song",
      artists: [{ artistName: "First Artist" }, { artistName: "Featured Artist" }],
      releaseName: "First Album",
      duration: 210,
      playedTime: "2026-12-05T10:00:00.250Z",
      isrc: "CH0000000001",
      originUri: "https://open.spotify.com/track/first",
      musicServiceUri: "https://spotify.com",
      submissionClientAgent: "me.dominikhofer.scrobbler/1.0",
    },
  });
  assert.equal(skipped.rkey, "3n3w2icz32222");
  assert.ok(skipped.play.playedTime! < full.play.playedTime!);
});
