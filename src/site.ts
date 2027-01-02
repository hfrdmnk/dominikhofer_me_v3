export const SITE = {
  url: "https://dominikhofer.me",
  title: "Dominik Hofer",
  locale: "en-US",
  timeZone: "Europe/Zurich",
  version: "3.3",
  location: "Bern, CH",
  description: "Dominik Hofer. Striving for Simplicity in a complex World.",
  replyEmail: "hi@dominikhofer.me",
  newsletter: {
    title: "Trust the Process",
    feed: "https://buttondown.com/dominikhofer/rss",
  },
  atproto: {
    did: "did:plc:fthx2gjakdj4ynxxu5vysjty",
    handle: "dominikhofer.me",
  },
  mastodon: {
    profile: "https://mastodon.social/@dominikhofer_me",
    /** The account's ActivityPub id, which only its own server can sign for. */
    actorId: "https://mastodon.social/ap/users/117535547222683470",
  },
  bookhive: {
    profile: "https://bookhive.buzz/profile/dominikhofer.me",
  },
  semble: {
    profile: "https://semble.so/profile/dominikhofer.me",
    findsCollection:
      "at://did:plc:fthx2gjakdj4ynxxu5vysjty/network.cosmik.collection/3mmg5d62hv62f",
  },
  teal: {
    profile: "https://teal.fm/profile/dominikhofer.me",
  },
} as const;
