import sanitizeHtml from "sanitize-html";

/** Keeps one reply from filling the memory of the pages that list it. The reply links its full text. */
const MAX_LENGTH = 10_000;

/** Reduces a reply's HTML to text formatting and links. */
export function sanitizeComment(html: string): string {
  return sanitizeHtml(html.slice(0, MAX_LENGTH), {
    allowedTags: ["p", "br", "a", "span", "strong", "b", "em", "i", "del", "s", "code", "pre", "blockquote", "ul", "ol", "li"],
    allowedAttributes: { a: ["href", "rel", "target"], span: ["class"] },
    // Mastodon shortens long links with these classes.
    allowedClasses: { span: ["invisible", "ellipsis"] },
    allowedSchemes: ["http", "https"],
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: { href: attribs.href ?? "", rel: "nofollow noopener noreferrer ugc", target: "_blank" },
      }),
    },
    allowedSchemesAppliedToAttributes: ["href"],
  });
}
