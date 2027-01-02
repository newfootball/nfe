# Blog and glossary (PushRank)

PushRank writes the articles; NFE receives, stores and displays them. `POST /api/pushrank`
implements PushRank's custom CMS webhook, contract `2026-07`. Setup steps and variables:
[production.md](production.md#blog-pushrank).

## Deliveries

Every request is checked before it is read: HMAC-SHA256 of `{timestamp}.{raw body}`, a
timestamp less than 5 minutes off, 2 MB at most.

| Event | Effect | Answer |
| --- | --- | --- |
| connection test | nothing | `200` |
| `create` | new article; the same idempotency key always names the same article | `201`, or `200` when it exists |
| `update` | replaces the content; the URL and the language never change | `200` |
| `unpublish`, `delete` | hides the article, its row is kept | `200` |
| unknown `remote_post_id` | nothing | `404` |

Other answers: `400` malformed or unsupported version, `401` signature, `413` too large,
`422` invalid payload, unsupported language, empty or oversized content, `500` storage
failure, `503` not configured.

## Content

- Languages: French and English. A delivery without a language is French.
- HTML is turned into typed blocks (headings, paragraphs, lists, quotes, tables, images):
  no PushRank markup, script or embed reaches a visitor.
- PushRank's own table of contents (`article-toc`) is dropped: the page builds a linked one.
- Images are copied to B2 as WebP and served from `/blog-image/`. An image that cannot be
  copied is left out; the article is still published. 20 images per article at most.
- Two translations link to each other (`hreflang`, language switch) while both are
  published.
- PushRank's `robots_config`, categories and tags are ignored.

## Glossary

PushRank has no glossary content type. The glossary stays in the repository
(`src/lib/legal/glossary.ts`) and is linked to the blog automatically: an article lists the
terms it mentions, and a term page lists the articles that mention it. Terms are detected
when the article is received, so a term added later appears on an older article after its
next update from PushRank. `src/lib/legal/glossary-mentions.ts` sets the wordings to look
for when the term itself is not enough; an empty list turns detection off for that term.
