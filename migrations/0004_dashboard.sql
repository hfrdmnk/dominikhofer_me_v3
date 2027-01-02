-- Follower profiles for the private dashboard, NULL until the first refresh (see src/federation/followers.ts).
ALTER TABLE followers ADD COLUMN name TEXT;
ALTER TABLE followers ADD COLUMN url TEXT;
ALTER TABLE followers ADD COLUMN handle TEXT;
ALTER TABLE followers ADD COLUMN avatar TEXT;

-- When a reply arrived. Earlier ones only have the date that they state themselves.
ALTER TABLE comments ADD COLUMN received_at TEXT;
UPDATE comments SET received_at = published_at;

-- Likes and boosts of posts from fediverse accounts.
CREATE TABLE reactions (
  type       TEXT NOT NULL,
  post_slug  TEXT NOT NULL,
  actor_id   TEXT NOT NULL,
  name       TEXT NOT NULL,
  url        TEXT NOT NULL,
  handle     TEXT,
  avatar     TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (type, post_slug, actor_id)
);
