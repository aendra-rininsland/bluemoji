# Bluemoji 💙🦋

**Custom emoji, stickers, packs and reactions for the AT Protocol (Bluesky and friends).**

Bluemoji is an open standard, plus a reference server and a client library, for
putting your own images into posts and reactions. Everything you make lives in
**your own ATProto repository**, so it is yours: portable, copyable (when you say
so), and independent of any single app or server.

- **Live AppView and web app:** <https://moji.blue>
- **npm package:** [`@aendra/bluemoji`](https://www.npmjs.com/package/@aendra/bluemoji)
- **Lexicons:** `blue.moji.*`, published under the `moji.blue` account (see [Published lexicons](#published-lexicons))
- **Design documents:** [`rfcs/`](rfcs/)

> **Status.** The standard and the moji.blue AppView are live and in use, and at
> least one third-party client renders and creates Bluemoji. Bluesky's own app does
> not support Bluemoji. Some work (moderation labels, verified rendering, a stricter
> picker) is written and in review but not yet merged or released; see
> [Status and roadmap](#status-and-roadmap) for exactly what is where. This README
> describes what is on `main` and marks anything that is not.

## Contents

1. [What is Bluemoji?](#what-is-bluemoji)
2. [The pieces at a glance](#the-pieces-at-a-glance)
3. **[Part 1: For users](#part-1-for-users)**
   - [Getting started](#getting-started) · [Making emoji](#making-emoji) · [Importing](#importing-emoji-you-already-have) · [Packs](#packs) · [Posting](#using-emoji-in-posts) · [Stickers](#stickers) · [Reactions](#reactions) · [Licences and copying](#licences-copying-and-credit) · [Safety](#safety-adult-emoji-and-reporting) · [Your data](#your-data-and-what-happens-if-things-go-away) · [Where you can see them](#where-you-can-see-bluemoji)
4. **[Part 2: For implementers](#part-2-for-implementers)**
   - [How it fits together](#how-it-fits-together) · [The lexicons](#the-lexicons) · [Records in detail](#records-in-detail) · [Aliases and record keys](#aliases-and-record-keys) · [Limits](#limits-cheat-sheet) · [**The trust model**](#the-trust-model-verify-dont-trust) · [Building a client](#building-a-client) · [AppView API reference](#appview-api-reference) · [The image proxy](#the-image-proxy) · [The library](#the-library-aendrabluemoji) · [Running your own AppView](#running-your-own-appview) · [Moderation](#moderation) · [Security notes](#security-notes-for-implementers) · [Conformance checklists](#conformance-checklists) · [Known implementations](#known-implementations)
5. [Contributing and development](#contributing-and-development)
6. [RFCs](#rfcs) · [Status and roadmap](#status-and-roadmap) · [FAQ](#faq) · [License](#license)

---

## What is Bluemoji?

Bluesky has no custom emoji. Bluemoji adds them, using only ordinary ATProto
features, so that any app can support them:

| Thing         | What it is                                                                                                      | Where it is stored                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Emoji**     | A small image (or animation) with a name like `:blobcat:`. Typing `:blobcat:` in a post shows the image inline. | A `blue.moji.collection.item` record in the creator's repo                            |
| **Stickers**  | A larger (up to 512px) version of the same record, attached to a post as its picture.                           | The same record, in its `stickerFormats` field                                        |
| **Packs**     | A named, shareable group of emoji.                                                                              | A `blue.moji.packs.pack` record plus one `blue.moji.packs.packitem` record per member |
| **Reactions** | React to a post with a custom emoji, like a like with a picture.                                                | A `blue.moji.feed.reaction` record in the reactor's repo                              |

There is **no central database of emoji**. Your emoji are records in your account,
like your posts. The moji.blue server is an _index and convenience layer_ over
those records (search, counts, an image proxy, moderation), not the place they live.
That distinction matters most to implementers, and Part 2 is built around it.

## The pieces at a glance

| Piece                             | Where                                                                                | What it is                                                                                                                                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The standard**                  | [`lexicons/blue/moji/`](lexicons/blue/moji) and [`rfcs/`](rfcs/)                     | 24 lexicon files (records, queries, procedures, embeds) and the design documents behind them.                                                                                                            |
| **moji.blue (AppView + web app)** | [`server/`](server/) and [`app/`](app/)                                              | A [hatk](https://tangled.org/hatk.dev/hatk) AppView that indexes the firehose, verifies claims, serves search, reactions, packs and an image proxy, plus a SvelteKit site for making and browsing emoji. |
| **`@aendra/bluemoji`**            | [`lib/`](lib/)                                                                       | An npm workspace package: generated lexicon client, facet helpers, verification, renderers, a picker element, and a portable image proxy.                                                                |
| **Adoption guides**               | [`RENDERING.md`](RENDERING.md), [`IMPLEMENTATION_GUIDE.md`](IMPLEMENTATION_GUIDE.md) | The short "render a facet in ~20 lines" guide, and the long guides for forking `social-app` and for building your own AppView.                                                                           |
| **Roadmap**                       | [`ROADMAP.md`](ROADMAP.md)                                                           | Backlog and history. (Parts of it are older than this README; the [status section](#status-and-roadmap) below is current.)                                                                               |
| **Engineering notes**             | [`CLAUDE.md`](CLAUDE.md)                                                             | Hard-won gotchas for working on this repo (hatk quirks, production boot rules, security rules). Worth reading before changing `server/`.                                                                 |

---

# Part 1: For users

## Getting started

1. Go to <https://moji.blue> and sign in with your Bluesky (or any ATProto) account.
   Sign-in is OAuth: you approve specific permissions and moji.blue never sees
   your password. It asks for permission to write Bluemoji records, post, and
   upload images, and nothing else.
2. Upload or import some emoji (below).
3. Write a post on the **Compose** page using `:your-emoji:`, or share a pack.

You do not need a moji.blue account; your ATProto account is the account.

## Making emoji

**Upload** page: choose an image, give it a name and (optionally) a description,
a licence, and a source.

- **File types:** PNG, APNG, GIF, animated WebP and WebP, and Lottie animations
  (`.lottie` or Lottie JSON). Files can be up to **1 MB**. SVG is not accepted:
  images must be raster (SVG can carry scripts).
- **Animated images** are detected from the file itself, not its name or type, so an
  APNG saved as `.png` still animates. They are converted on the server to properly
  sized animated WebP renditions.
- **Names** (the `:name:` part): letters, digits, `.`, `_` and `-`, starting and
  ending with a letter or digit, up to 64 characters. They are not case sensitive:
  `:BlobCat:` is `:blobcat:`. **Non-English names work** (for example `:café:` or
  `:猫:`); they cannot contain spaces or colons.
- **Description (alt text):** shown to people using screen readers and when the image
  cannot load. Please write one.
- **Also a sticker:** tick this to also keep a larger (512px) version.
- **Adult content:** mark an emoji as adult-only and apps that honour the flag will
  hide it or put it behind a warning.
- You can later **edit** an emoji's description, adult flag, licence and source from
  **Collection**, and **delete** emoji. The name (and so the record) and the pictures
  cannot be changed; make a new emoji instead.

## Importing emoji you already have

**Import** page. Only import emoji you have the right to reuse.

- **From a Mastodon server.** Log in to your Mastodon server and pick from its
  custom emoji. This is for server administrators and people with emoji-management
  permission. Shortcodes become names, and you can add the imported emoji to a new or an existing pack.
- **From a zip file.** Upload a zip of images. File names become emoji names, and you
  can rename them and add descriptions before importing. The zip is read in your
  browser; it is not uploaded as a zip.

Animated files are converted as they are imported, and SVG files are turned into
PNG first.

## Packs

A **pack** is a named, described, shareable group of emoji (with an optional icon).

- Create and edit packs from **Packs**. Anyone can open a pack's page
  (`moji.blue/packs/{handle}/{id}`) without signing in; the link unfurls with a
  preview image when shared.
- **Save** an emoji or a whole pack to your own collection to use it yourself. Saving
  makes **your own copy** (new records and new image uploads in your account), so
  it keeps working even if the original creator leaves. Copies remember where they
  came from, and the original creator is credited.
- **Export to Signal.** A pack page can export its stickers as a Signal sticker pack
  (up to Signal's limit of 200 stickers).

## Using emoji in posts

On **Compose**, type `:` and start a name to get suggestions, or use the picker.
When you post, each `:name:` becomes a rich-text annotation (a "facet") pointing at
your emoji, and the plain text stays readable: apps that do not know Bluemoji show
`:blobcat:` as ordinary text.

- You can use emoji **from your own collection**. To use someone else's, save a copy
  first (see [Packs](#packs)). That is by design.
- Posts also have a web page at `moji.blue/profile/{handle}/post/{id}` that shows the
  post with its emoji, stickers and reactions, useful as a link for apps that do not
  render Bluemoji themselves.

## Stickers

A sticker is an emoji shown large as the picture of a post. On **Compose**, pick a
sticker-capable emoji (one you made with "also a sticker" on) and it is attached to
your post. A post has **one** sticker and it cannot be combined with other images.
Apps that do not support stickers just show the post's text.

## Reactions

Open a post on moji.blue and react with any emoji in your collection. Counts are
grouped per emoji, and you can remove your reaction. Reactions are records in your
account, like likes. Trending emoji (most different reactors over the last day, week or month) are
available from the public `blue.moji.feed.getTrending` API; moji.blue's own
`/gallery` page is currently visible to its admins only. A reaction bar
with your emoji can only be _seen_ in apps that implement it; the post page on
moji.blue always does.

## Licences, copying and credit

Each emoji and pack can carry an optional **licence** (an
[SPDX](https://spdx.org/licenses/) identifier such as `CC0-1.0`, `CC-BY-4.0`, or an
expression such as `MIT OR Apache-2.0`) and a **source** link (where it came from, if
you did not make it). This is [RFC 0006](rfcs/0006-license-and-source.md).

- **Copying needs a grant.** The "save" button only appears when the licence allows
  copying. **No licence means no copying**, and so does `LicenseRef-All-Rights-Reserved`.
  The rule understands combinations: `All-Rights-Reserved AND (MIT OR Apache-2.0)` is
  not copyable, `All-Rights-Reserved OR MIT` is.
- A copy keeps the licence and source it was shared under.
- This is a courtesy and a convention, **not enforcement**: ATProto cannot stop a
  client writing a record. It is how respectful apps behave.
- Licences and source links are claims by the person who published the emoji. They
  are checked for format but never verified. Links are only shown if they are
  `http(s)`.

## Safety, adult emoji and reporting

- **Adult-only emoji** are flagged by their creator. The moji.blue site shows a small
  "18+" badge. Other apps may hide them unless you opt in.
- **Reports.** Pack pages, stickers and reactions have a report control. A report
  goes to the moji.blue administrator.
- **Takedowns.** The administrator can take an account's emoji off moji.blue. Their
  records are not deleted (they are in that person's repo), but moji.blue stops
  serving them and apps that ask moji.blue stop showing them.
- **Not everyone is protected by that.** An app that only looks at your account's
  records does not know about takedowns. Work to make moderation decisions portable
  (RFC 0007) is in review.
- **Blocks.** Bluemoji does not yet honour your Bluesky blocks (an emoji from an
  account you blocked can still be shown). A design for fixing that is in draft.

## Your data, and what happens if things go away

- **Everything you make is in your account.** You can see the records with any
  ATProto record browser, for example [pdsls](https://pdsls.dev/).
- **If you delete an emoji or your account,** that emoji is gone. Posts and reactions
  that used it then show the plain `:name:` text. Copies other people made of it
  are separate emoji in their accounts and keep working.
- **If moji.blue disappeared,** your records would be untouched. Apps that verify
  emoji directly against your account would keep showing them. You would lose
  moji.blue's search, trending page, image proxy and moderation, not your emoji.
- **Who can see what you post?** Everything above is public, like all ATProto
  records.

## Where you can see Bluemoji

- **moji.blue**: everything, including reactions, packs and stickers.
- **Northsky**: a Bluesky client that renders inline emoji and stickers, and lets you
  create emoji and manage packs ([source](https://github.com/NorthskySocial/northsky-social-app)).
  Reactions are not there yet.
- **Bluesky's official app** does not show Bluemoji. Posts still read fine there
  (`:blobcat:` as text).

Developers: see [Known implementations](#known-implementations) to add yours.

---

# Part 2: For implementers

This part is for people building **clients** (render or create Bluemoji),
**AppViews/indexers**, **bots**, or **image services** on the standard. It is long
on purpose. If you only want to draw an emoji, skip to
[RENDERING.md](RENDERING.md) (about 20 lines of code), then come back for the
[trust model](#the-trust-model-verify-dont-trust) before shipping.

## How it fits together

```
                      ┌────────────────────────────────────────────────────────┐
  creator's PDS       │  blue.moji.collection.item   (the emoji + its blobs)   │  ← the AUTHORITY
  (their repo)        │  blue.moji.packs.pack / packitem                        │
                      └──────────────────────────┬─────────────────────────────┘
                                                 │ firehose (commits are signed)
  poster's/reactor's PDS                         ▼
  app.bsky.feed.post + facets ─────────►  AppView (index + verify + moderate + CDN)
  blue.moji.feed.reaction     ─────────►  moji.blue is the reference one; there can be many
                                                 │  XRPC + /img/{did}/{cid}
                                                 ▼
                                       clients: render, compose, react
```

Three layers, and the separation is the whole design:

1. **Records in users' repos are the authority.** An emoji is a
   `blue.moji.collection.item` record; its images are **blobs in that repo**. Only the
   owner can write it, and the firehose carries signed commits, so an index that
   ingests them can trust them.
2. **Posts, embeds and reactions only _point_ at emoji.** A facet in a post, a sticker
   embed, or a reaction is written by **someone else** (the poster or reactor) and
   carries a _copy_ of the emoji's details (`did`, image CIDs, alt text, flags). The
   PDS does not check that copy. It is **self-attested**: treat it as a hint, never as
   truth. ([Trust model](#the-trust-model-verify-dont-trust).)
3. **An AppView is an optional convenience**: it indexes emoji records, verifies
   claims, answers search and reaction-count queries, serves images through a
   hardened proxy, and applies moderation. moji.blue is the reference AppView. **It
   is not required**, and **there is deliberately no default AppView** in the
   library: relying on someone's server should be a choice you made.

Why blobs are never referenced across repos: ATProto cannot do it (a PDS only accepts
a blob ref in a record if that repo uploaded the blob). So a facet or reaction carries
the emoji owner's **DID plus CID strings** instead of blob refs; together they make an
image URL with no extra lookup.

## The lexicons

24 lexicon files under [`lexicons/blue/moji/`](lexicons/blue/moji). (The
[`lexicons/app/bsky`](lexicons/app/bsky) and [`lexicons/com/atproto`](lexicons/com/atproto)
folders are vendored copies of Bluesky's; do not edit them.)

### Records (stored in users' repos)

| NSID                        | Key                                                                   | Purpose                                                                                     |
| --------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `blue.moji.collection.item` | `any` (derived from the alias, see [below](#aliases-and-record-keys)) | An emoji: name, description, image renditions, optional sticker renditions, flags, licence. |
| `blue.moji.packs.pack`      | `tid`                                                                 | A shareable pack: name, description, icon.                                                  |
| `blue.moji.packs.packitem`  | `tid`                                                                 | "This emoji is in that pack", stored in the **pack owner's** repo.                          |
| `blue.moji.feed.reaction`   | `tid`                                                                 | A reaction to a post with an emoji.                                                         |

### Objects embedded in other records

| NSID                       | Purpose                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `blue.moji.richtext.facet` | A facet _feature_ (next to `mention` and `link`) that marks a `:name:` in post text as a Bluemoji.                        |
| `blue.moji.embed.sticker`  | A post embed (like `app.bsky.embed.external`) carrying one sticker. Also defines the AppView `view`/`viewSticker` shapes. |

### Queries and procedures (an AppView's API)

| NSID                                                     | Kind              | Purpose                                                                         |
| -------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------- |
| `blue.moji.collection.getItem`                           | query             | One emoji, looked up by repo and alias. **The verification primitive.**         |
| `blue.moji.collection.listCollection`                    | query             | A repo's emoji, paged.                                                          |
| `blue.moji.collection.searchItems`                       | query             | Search by alias or description.                                                 |
| `blue.moji.collection.checkBlob`                         | query             | Does this AppView index this blob as a Bluemoji asset? (Used by image proxies.) |
| `blue.moji.collection.putItem`                           | procedure         | Write an emoji record through the AppView (needs a moji.blue session).          |
| `blue.moji.collection.saveToCollection`                  | procedure         | Copy another repo's emoji into yours (needs a moji.blue session).               |
| `blue.moji.collection.transcodeAnimation`                | procedure         | Convert an animated image to sized animated WebP (needs a moji.blue session).   |
| `blue.moji.packs.getPack` / `getPacks` / `getActorPacks` | query             | Pack views, with hydrated emoji.                                                |
| `blue.moji.feed.getReactions`                            | query             | Reactions to one post: grouped counts plus a page of individual reactions.      |
| `blue.moji.feed.getReactionCounts`                       | query             | Grouped counts for many posts in one call (for timelines).                      |
| `blue.moji.feed.getTrending`                             | query             | Most-reacted emoji over a day, week or month.                                   |
| `blue.moji.featured.getFeatured` / `setFeatured`         | query / procedure | An AppView's administrator-curated highlights.                                  |

Shared view types live in `blue.moji.collection.defs`, `blue.moji.packs.defs` and
`blue.moji.feed.defs`.

### Published lexicons

The lexicons are published on the network as `com.atproto.lexicon.schema` records in
the **`moji.blue`** account (`did:plc:kmzpsik7s5y5fwu7nnkngfx4`), one per NSID, and
resolve through DNS in the standard way
([the guide](https://atproto.com/guides/publishing-lexicons)). Each namespace has a
`_lexicon` TXT record pointing at that DID:

```
_lexicon.collection.moji.blue   TXT  "did=did:plc:kmzpsik7s5y5fwu7nnkngfx4"
_lexicon.packs.moji.blue        TXT  "did=did:plc:kmzpsik7s5y5fwu7nnkngfx4"
_lexicon.feed.moji.blue         TXT  "did=did:plc:kmzpsik7s5y5fwu7nnkngfx4"
_lexicon.featured.moji.blue     TXT  "did=did:plc:kmzpsik7s5y5fwu7nnkngfx4"
_lexicon.embed.moji.blue        TXT  "did=did:plc:kmzpsik7s5y5fwu7nnkngfx4"
_lexicon.richtext.moji.blue     TXT  "did=did:plc:kmzpsik7s5y5fwu7nnkngfx4"
```

The files in this repo are the source of truth; publishing is done with `goat lex
publish lexicons/blue/moji` or [`scripts/publish-lexicons.mjs`](scripts/publish-lexicons.mjs)
(`BLUEMOJI_APP_PASSWORD=… node scripts/publish-lexicons.mjs [--dry-run]`; it only
publishes `lexicons/blue/moji/**`). A published lexicon is costly to change, so
additions are made as new definitions, not edits.

A few description strings in the published lexicons have drifted from behaviour
(for example `getItem` still says "Requires auth" although it is a public read, and
the facet's `did` description says "the user posting" although it is the emoji
owner's DID). **Where this README and a lexicon description disagree, this README and
the RFCs are right.**

## Records in detail

### `blue.moji.collection.item`: an emoji

```json
{
  "$type": "blue.moji.collection.item",
  "name": ":blobcat:",
  "alt": "A round cat, vibrating",
  "createdAt": "2026-12-01T12:00:00.000Z",
  "formats": {
    "$type": "blue.moji.collection.item#formats_v1",
    "original": {
      "$type": "blob",
      "ref": { "$link": "bafkrei…" },
      "mimeType": "image/png",
      "size": 307612
    },
    "png_128": {
      "$type": "blob",
      "ref": { "$link": "bafkrei…" },
      "mimeType": "image/png",
      "size": 8200
    },
    "webp_128": {
      "$type": "blob",
      "ref": { "$link": "bafkrei…" },
      "mimeType": "image/webp",
      "size": 58622
    }
  },
  "stickerFormats": {
    "$type": "blue.moji.collection.item#stickerFormats_v0",
    "png_512": {
      "$type": "blob",
      "ref": { "$link": "bafkrei…" },
      "mimeType": "image/png",
      "size": 63716
    }
  },
  "adultOnly": false,
  "license": "CC0-1.0",
  "source": "https://example.com/original-art"
}
```

Stored at `at://{did}/blue.moji.collection.item/blobcat` (the record key is derived
from the name, see [Aliases](#aliases-and-record-keys)).

| Field            | Type                                      | Notes                                                                                                                                                         |
| ---------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`           | string, required                          | The **decoded** alias wrapped in colons: `:blobcat:`, `:café:`.                                                                                               |
| `alt`            | string                                    | Description.                                                                                                                                                  |
| `createdAt`      | datetime, required                        |                                                                                                                                                               |
| `formats`        | union, required                           | `#formats_v1` (write this). `#formats_v0` is **deprecated**: read it for old records, never write it. The key is required, but every slot inside is optional. |
| `stickerFormats` | union                                     | `#stickerFormats_v0`. **Its presence marks the item as sticker-capable.**                                                                                     |
| `adultOnly`      | boolean, default `false`                  | Content-warning flag.                                                                                                                                         |
| `labels`         | self-labels                               | Optional self-applied labels.                                                                                                                                 |
| `copyOf`         | at-uri                                    | Set on copies: the item this was copied from.                                                                                                                 |
| `fallbackText`   | string, schema `maxLength` 1, default `◌` | What to show where an image cannot be.                                                                                                                        |
| `source`         | URI, max 2048                             | Where it came from. **Self-asserted.**                                                                                                                        |
| `license`        | string, max 128                           | SPDX expression. **Self-asserted.**                                                                                                                           |

**`formats_v1` slots** (each a blob of at most **128 kB**, except `original`):
`png_128`, `webp_128`, `gif_128`, `apng_128`, `lottie`, and `original` (any image or
`application/lottie+zip`, at most **1 MB**). A renderer should prefer an animated
rendition (`apng_128`, `gif_128`, `webp_128`) and fall back to `png_128`. It should
show the still when the user asked for reduced motion, and the `:name:` text when it
has nothing it can draw.

**`stickerFormats_v0` slots** (each at most **512 kB**): `png_512`, `webp_512`,
`gif_512`, `apng_512`, `lottie`. Raster formats should be 512px on the long edge.

**One record type, no "kind".** Whether an item is an inline emoji, a sticker, or both
is decided by which renditions it has, by design
([RFC 0003](rfcs/0003-stickers.md)). Keep the `formats` key present even when you
have nothing to put in it.

### `blue.moji.richtext.facet`: an emoji in a post

A feature on an `app.bsky.richtext.facet`, next to `#mention` and `#link`:

```json
{
  "$type": "app.bsky.feed.post",
  "text": "look at this :blobcat:",
  "facets": [
    {
      "$type": "app.bsky.richtext.facet",
      "index": { "byteStart": 13, "byteEnd": 22 },
      "features": [
        {
          "$type": "blue.moji.richtext.facet",
          "did": "did:plc:…emoji-owner…",
          "name": ":blobcat:",
          "alt": "A round cat, vibrating",
          "formats": { "$type": "blue.moji.richtext.facet#formats_v1", "png_128": "bafkrei…" }
        }
      ]
    }
  ],
  "createdAt": "2026-12-01T12:05:00.000Z"
}
```

- `index` is **UTF-8 byte offsets** into `text`, covering the whole `:blobcat:`
  including both colons (exactly like mentions and links).
- `did` is the **emoji owner's** DID (whose repo holds the blobs). In practice it is
  the poster's own DID, because apps let you post your own emoji, but renderers must
  not assume so.
- `formats_v1` holds **CID strings**, not blob refs. `formats_v0` is deprecated; in it
  `apng_128` and `lottie` are just booleans, so an image cannot be built from them.
- Every field other than the structure is **self-attested** ([trust model](#the-trust-model-verify-dont-trust)).

### `blue.moji.embed.sticker`: a sticker on a post

```json
{
  "$type": "app.bsky.feed.post",
  "text": "look at this cat",
  "embed": {
    "$type": "blue.moji.embed.sticker",
    "sticker": {
      "$type": "blue.moji.embed.sticker#sticker",
      "record": {
        "$type": "com.atproto.repo.strongRef",
        "uri": "at://did:plc:…/blue.moji.collection.item/blobcat",
        "cid": "bafyrei…"
      },
      "did": "did:plc:…",
      "name": ":blobcat:",
      "alt": "A round cat, vibrating",
      "formats": { "$type": "blue.moji.embed.sticker#formats_v0", "png_512": "bafkrei…" }
    }
  },
  "createdAt": "2026-12-01T12:05:00.000Z"
}
```

One sticker per post; not combined with other embeds. Clients that do not understand
the embed show the post text only. The `record` strong ref is the verification anchor.
Note that **editing an emoji changes its record CID**, so a strong ref's CID alone is
not a reliable check on old posts; a robust verifier also accepts the embed if the
sticker's image CIDs are still among the emoji's current renditions.

### `blue.moji.feed.reaction`: a reaction

```json
{
  "$type": "blue.moji.feed.reaction",
  "subject": "at://did:plc:…/app.bsky.feed.post/3kabc",
  "subjectCid": "bafyrei…",
  "emoji": {
    "uri": "at://did:plc:…/blue.moji.collection.item/blobcat",
    "name": ":blobcat:",
    "alt": "A round cat, vibrating",
    "formats": { "$type": "blue.moji.richtext.facet#formats_v1", "png_128": "bafkrei…" }
  },
  "createdAt": "2026-12-01T12:06:00.000Z"
}
```

- `subject` is a flat AT-URI of the post (any AT-URI is allowed, by design).
- `emoji` is an `emojiRef`. The owner's DID is **derived from `emoji.uri`**. Reacting
  with **someone else's emoji is allowed**: the reference just points where it lives.
- **Duplicate** reactions (same actor, same subject, same emoji URI) are ignored by
  AppViews. Groups are keyed by the emoji's item URI: a _copy_ of an emoji is a
  different item and counts separately.
- AppViews **do not trust the `formats`/`alt`/`adultOnly` a reactor wrote.** They
  rebuild the emoji from the indexed item and **drop reactions whose emoji they
  cannot verify**. In responses, `emojiRef.formats` is the CID-only
  `blue.moji.richtext.facet#formats_v1` shape (never the item's blob objects).
- An AppView may cap how many distinct emoji it shows per post (moji.blue: 20).

### `blue.moji.packs.pack` and `blue.moji.packs.packitem`

```json
{ "$type": "blue.moji.packs.pack", "name": "Blob Cats", "description": "Round cats for every mood.",
  "icon": { "$type": "blob", "ref": { "$link": "bafkrei…" }, "mimeType": "image/png", "size": 20000 },
  "createdAt": "2026-12-01T12:00:00.000Z" }

{ "$type": "blue.moji.packs.packitem",
  "subject": "at://did:plc:…/blue.moji.collection.item/blobcat",
  "pack":    "at://did:plc:…/blue.moji.packs.pack/3kpackrkey",
  "createdAt": "2026-12-01T12:01:00.000Z" }
```

- Pack: `name` 1 to 64 characters, `description` up to 300 graphemes (3000 bytes) with
  `descriptionFacets`, `icon` PNG or JPEG up to 1 MB, `adultOnly`, `labels`, `source`,
  `license`.
- Membership is **one `packitem` record per emoji, in the pack owner's repo**, each
  pointing at an emoji (which may belong to anyone) and at the pack. AppViews ignore
  duplicates. Deleting a pack should delete its `packitem` records first, so none
  point at a missing pack. Use `applyWrites` for batches and keep each call modest
  (Northsky uses 100 writes at a time).
- **Installing** an emoji from a pack means _copying_ it into your own repo (next).

### Copying

Copying is **duplication, by design** (so packs survive their source leaving):

1. Fetch the source emoji's blob bytes (through a PDS or an image proxy).
2. Re-upload them to **your** repo.
3. Write a new item in **your** repo with the same renditions, `copyOf` set to the
   source item's AT-URI, and the source's `license` and `source` carried over.

Only offer a copy when the licence allows it (`isCopyable`, in
[`app/lib/provenance.ts`](app/lib/provenance.ts)): an SPDX expression is **evaluated**:
`AND` needs every side to allow copying, `OR` needs one, `WITH` is judged by the
licence it modifies, no licence or an unparseable expression is **not** copyable, and
`LicenseRef-All-Rights-Reserved` withholds it. moji.blue's `saveToCollection` does all
this server-side for signed-in moji.blue users; a third-party client does it
client-side with its own OAuth session (as Northsky does). **This is advisory:** ATProto
cannot stop a client writing a record, so it is a convention apps choose to follow.

**Validate provenance on write and on every read.** `license` and `source` come from
the emoji's owner. Only ever link `http:` and `https:` sources (a stored `source` can
be `javascript:` or `data:`); see `cleanProvenance` and `safeHref`.

## Aliases and record keys

([RFC 0005](rfcs/0005-internationalised-aliases.md).) An emoji's **record key is
derived from its name**, so looking one up by name needs no index: one `getRecord`.

**Canonicalise** the alias: strip surrounding colons, trim, Unicode-normalise
(NFC), lowercase (locale-independent), normalise again. Then **validate**: not empty,
at most **64 code points**, no `:`, no whitespace, no control characters, no
bidirectional controls, no format characters other than the zero-width joiner, and it
must not have `--` in the third and fourth positions.

**Derive the record key:**

- If the canonical alias matches `^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$` the key **is**
  the alias.
- Otherwise (it contains non-ASCII) the key is `xn--` + the **Punycode** (RFC 3492)
  encoding of the canonical alias.
- An ASCII-only alias that fails that pattern is rejected.

| You type       | Canonical alias | Record key                                 |
| -------------- | --------------- | ------------------------------------------ |
| `:BlobCat:`    | `blobcat`       | `blobcat`                                  |
| `:blob-cat_2:` | `blob-cat_2`    | `blob-cat_2`                               |
| `:café:`       | `café`          | `xn--caf-dma`                              |
| `:猫:`         | `猫`            | `xn--z7x`                                  |
| `:🙂face:`     | `🙂face`        | `xn--face-9j83c`                           |
| `:ab--cd:`     | rejected        | `--` in positions 3 and 4                  |
| `:-lead:`      | rejected        | ASCII keys must start and end alphanumeric |

The `name` field always holds the **decoded, colon-wrapped** alias (`:café:`), never
the Punycode. **Every** derivation of a record key must go through the canonical
function, never `name.replace(/:/g, "")`, which breaks every non-ASCII alias. The
reference implementation is [`app/lib/alias.ts`](app/lib/alias.ts), duplicated in
[`lib/src/util/alias.ts`](lib/src/util/alias.ts) and exported as `normalizeAlias`,
`aliasToRkey` and `rkeyToAlias`. Copy it rather than re-deriving Punycode, and keep
copies in sync.

When detecting emoji in text, a reasonable pattern is `:(?!\d+:)([^\s:]{2,64}):` (the
library's `BLUEMOJI_REGEX`): it skips all-digit spans such as the `3:30:45` in a time.

## Limits cheat sheet

| What                                                         | Limit                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------- |
| Inline rendition blob (`formats_v1` slots except `original`) | 128 kB                                                                |
| `original`                                                   | 1 MB                                                                  |
| Sticker rendition blob (`stickerFormats_v0`)                 | 512 kB                                                                |
| Pack icon                                                    | 1 MB, PNG or JPEG                                                     |
| Alias                                                        | 64 code points                                                        |
| Pack name                                                    | 1 to 64 characters                                                    |
| Pack description                                             | 300 graphemes (3000 bytes)                                            |
| `source`                                                     | 2048 bytes (checked after URL normalisation)                          |
| `license`                                                    | 128 bytes                                                             |
| `fallbackText`                                               | `maxLength` 1 (as declared in the schema)                             |
| moji.blue upload page                                        | 1 MB per file                                                         |
| `transcodeAnimation` input                                   | 3 MB (base64 in a JSON body); animated WebP also capped at 300 frames |
| `getReactionCounts` subjects per call                        | 50                                                                    |
| `getPacks` URIs per call                                     | 25                                                                    |
| `searchItems` query                                          | 1 to 100 characters                                                   |
| Paging                                                       | `limit` default 50 (25 for search and trending), maximum 100          |
| Distinct emoji shown per post (moji.blue)                    | 20                                                                    |
| Emoji per exported Signal pack                               | 200                                                                   |

## The trust model: verify, don't trust

**This is the most important section for anyone rendering.**

The following are written by _whoever wrote the post or reaction_, are **never checked
by the PDS**, and must be treated as untrusted hints:

- on a `blue.moji.richtext.facet`: `did`, `name`, `formats`, `alt`, `adultOnly`, `labels`
- on a `blue.moji.embed.sticker#sticker`: `did`, `name`, `formats`, `alt`
- on a reaction's `emojiRef`: `formats`, `alt`, `adultOnly`, `name`

A malicious client can attach someone else's `did` to a CID that is not an emoji,
point an image at an unrelated blob, or **omit `adultOnly`** to dodge a content
warning the real emoji carries. So:

> **Never draw an image, or make a content-warning or moderation decision, from the
> claim itself.** Resolve the real `blue.moji.collection.item` and use _its_
> renditions, flags and description.

The real record is at `at://{did}/blue.moji.collection.item/{rkey}`, where `rkey` is
derived from the claimed `name` ([aliases](#aliases-and-record-keys)). Find it in
this order of preference:

1. **Your own index.** If you already ingest the firehose, add
   `blue.moji.collection.item` to what you keep (Jetstream:
   `wantedCollections=blue.moji.collection.item`). Verification is a local read.
2. **The owner's PDS.** One `com.atproto.repo.getRecord` against the PDS you already
   resolve for blobs. Nothing to run or depend on.
3. **An AppView** that implements `blue.moji.collection.getItem`. moji.blue is the
   reference one, not a requirement. It is useful because it also applies moderation.

**Moderation is the catch.** An AppView can take an account's emoji down; the owner's
PDS **cannot tell you that**. So if an AppView you trust answers "not found", treat
that as **final**: do not fall through to the PDS and undo the takedown. If it is
merely down, slow or erroring, skip it and try the next source. Going PDS-only is a
choice to do your own moderation or accept the owner's word. Trusting an AppView means
accepting its takedown decisions.

`verifyEmojiClaim()` in `@aendra/bluemoji/verify` does exactly this, in that order,
with no default AppView:

```ts
import { verifyEmojiClaim } from "@aendra/bluemoji/verify";

const verified = await verifyEmojiClaim(
  { did: moji.did, name: moji.name },
  {
    appviews: ["https://moji.blue"], // optional; the ones YOU choose to trust
    // index: (did, name) => myDb.findItem(did, name),
    // fetch: guardedFetch,          // on a server: refuses private addresses
  },
);
if (!verified) return renderAsText(moji.name); // missing, taken down, or unreachable
// verified.item.formats / .adultOnly / .alt are the real ones
// verified.via is "index" | "appview" | "pds"; verified.moderated is false for "pds"
```

Rules that follow:

- A facet, sticker or reaction that **cannot be verified** is rendered as its `:name:`
  text (or dropped, for reactions), not as an image.
- Take `adultOnly` and labels **from the verified item**, never the claim.
- **Cache** verification results (by `(did, rkey)`, with a sensible TTL). A post with
  many emoji should not cause one network round trip each.
- Keep `getItem` responses **viewer-independent**: AppViews cache them at the edge.
  Anything that depends on who is asking belongs in a different, uncached endpoint.
- For stickers, prefer the `record` strong ref and the sticker's image CIDs over the
  embed's own fields; remember that editing an emoji changes its record CID.

## Building a client

Pick the tier that matches your ambition. Each builds on the last.

### Tier 1: render inline emoji (about 20 lines, read-only)

You are already walking `post.facets` for mentions and links; this is one more
feature type. The full snippet, and what it does not do, is in
[RENDERING.md](RENDERING.md). In outline:

1. Find `features` with `$type === "blue.moji.richtext.facet"`.
2. **Verify** ([trust model](#the-trust-model-verify-dont-trust)).
3. Choose a rendition from the **verified** item: an animated one unless the user
   prefers reduced motion, else `png_128`.
4. Build the image URL from the owner's DID and the rendition's CID: either
   `{pds}/xrpc/com.atproto.sync.getBlob?did={did}&cid={cid}` against the owner's PDS,
   or `https://{appview}/img/{did}/{cid}` through an image proxy ([below](#the-image-proxy)).
   Proxies are strongly preferable: they cache and PDSes are not CDNs.
5. Use the item's `alt` (HTML-escaped: it is user text) as alt text and `:name:` as
   the fallback.
6. Anything you cannot draw (unverified, taken down, an unsupported format such as
   Lottie without a player, or adult-only without an opt-in) becomes the plain `:name:`
   text. That failure mode is identical to an unsupported link card.

### Tier 2: reactions and stickers (read-only)

- **Reactions:** call `blue.moji.feed.getReactions?uri={postUri}` (one post) or
  `getReactionCounts` (a screenful of posts) on an AppView. The AppView has already
  verified the emoji, so you only draw images from the CIDs it returns (build URLs as
  above). If you call an AppView you do not run, confirm that it does the
  verification rather than passing claims through.
- **Stickers:** an embed of type `blue.moji.embed.sticker` on `post.embed`. Verify it
  like a facet, then draw the largest rendition full size.
- Remember that Bluesky's own AppView does not hydrate embeds it does not know, so
  there is no `view` for a sticker; read the post **record** and build the view
  yourself.

### Tier 3: compose (write facets and stickers)

1. Detect `:alias:` in the text. **Only offer emoji you can resolve**, which in
   practice means the author's own collection: look each alias up (its record key is
   `aliasToRkey(alias)`) and leave unknown aliases as plain text.
2. For each match, compute **UTF-8 byte offsets** of the whole `:alias:` span.
   (`new TextEncoder().encode(text.slice(0, start)).length`; JavaScript string indices
   are UTF-16, so do not use them directly.)
3. Write the facet with the **verified** item's details: `did`, `name`, `alt`, and
   `formats` as `blue.moji.richtext.facet#formats_v1` with **CID strings** taken from
   the item's `formats_v1` blobs (`blob.ref.$link`).
4. Post with the user's own OAuth session. You need the scope `repo:app.bsky.feed.post`
   in addition to your usual ones.

A worked implementation is
[`app/lib/compose.ts`](app/lib/compose.ts) (`findEmoji`, `buildEmojiFacets`).

> **Library facet helper.** From **5.2.0**, `BluemojiRichText.detectFacets()` in
> `@aendra/bluemoji/facet` writes `formats_v1` facets (CID strings) and leaves an alias
> that isn't one of the author's emoji as plain text. Versions before 5.2.0 write the
> deprecated `formats_v0` shape, which carries no image CIDs for any emoji made today:
> on those, build facets yourself as above (or copy `buildEmojiFacets`). Either way, do
> not rely on the facet's formats: verify instead.

To attach a sticker, write a post whose `embed` is a `blue.moji.embed.sticker` as
shown [above](#bluemojiembedsticker-a-sticker-on-a-post): `record` is a strong ref to
the item (fetch its CID fresh), `formats` are CIDs from `stickerFormats`. Only items
with `stickerFormats` can be stickers.

### Tier 4: create and manage emoji (write records)

Use the user's **own PDS** with **their own OAuth session** (this is what a third-party
client does; moji.blue's `putItem` needs a moji.blue login, so it is only for
moji.blue's own pages).

**OAuth scopes** (granular scopes; see the
[permission spec](https://atproto.com/specs/permission)):

```
atproto
repo:blue.moji.collection.item
repo:blue.moji.packs.pack
repo:blue.moji.packs.packitem
repo:blue.moji.feed.reaction
repo:app.bsky.feed.post       (only if you post)
blob:*/*                      (uploading images)
```

`blob` on its own is **not** a valid scope token: it needs a MIME pattern, so
`blob:*/*`. An invalid scope was the cause of a production incident when PDSes began
enforcing it strictly.

**Creating an emoji:**

1. **Prepare the images** from the source file: square, **128px** inline renditions
   (`png_128` always, plus an animated `webp_128`/`gif_128`/`apng_128` if it
   animates), each **at most 128 kB**. Optionally a 512px sticker rendition (at most
   512 kB) and keep the `original` (at most 1 MB).
   - **Decide what a file is from its bytes, not its name or MIME type** (an APNG
     saved as `.png` reports as `image/png`). Use magic bytes plus a frame check
     ([`app/lib/image.ts`](app/lib/image.ts): `sniffImage`, `isAnimated`).
   - **Never re-encode an animated image through a canvas**: it keeps only the first
     frame. Resize animations with a tool that keeps frames. moji.blue's
     `transcodeAnimation` does this (ffmpeg for GIF and APNG, sharp for animated
     WebP, because ffmpeg cannot decode animated WebP) but needs a moji.blue login.
   - **Never store SVG.** It can carry scripts. Rasterise to PNG first.
2. **Upload each blob** to the user's PDS (`com.atproto.repo.uploadBlob`); keep the
   returned blob refs.
3. **Write the item** with `com.atproto.repo.putRecord`: `collection`
   `blue.moji.collection.item`, `rkey` = `aliasToRkey(name)`, and a record as in the
   [example](#bluemojicollectionitem-an-emoji), using `formats_v1`. **Refuse to overwrite
   an existing alias** unless the user asked to.
4. **To edit**, fetch the raw record, change one field, and write the **whole** record
   back pinned to the CID you read (`swapRecord`), so a concurrent edit is refused and
   fields you do not know about (`labels`, `copyOf`, `fallbackText`) survive.
5. **To delete**, remove the user's own `packitem` records that point at it first.

**A sticker-only emoji** (no inline version) is a valid item with an empty
`formats_v1` (just its `$type`) plus `stickerFormats`. Keep the empty `formats` key.

**Reacting:** write a `blue.moji.feed.reaction` with `createRecord` (see
[above](#bluemojifeedreaction-a-reaction)); delete the record to un-react. Fill `emoji`
from the verified item, with CID-string formats.

**Packs:** write a `pack`, then a `packitem` per emoji, batching with `applyWrites`
(modest batches; Northsky uses 100), and delete members first and the pack last.

### Tier 5: be an independent AppView

See [Running your own AppView](#running-your-own-appview).

## AppView API reference

Base URL for moji.blue: `https://moji.blue`. Endpoints are XRPC:
`GET https://moji.blue/xrpc/{nsid}?{params}`. **All reads below are public; no
sign-in is needed.** Fields like a reaction group's `viewer` are filled in only for a
signed-in caller of moji.blue's own pages.

**Array parameters.** The ATProto convention for an array parameter is a repeated key
(`uris=a&uris=b`). **moji.blue is built on hatk, which currently keeps only the last
value of a repeated key**, so until hatk is fixed, when calling **moji.blue** send a
**single comma-joined value** instead: `uris=at://a,at://b`. (AT-URIs cannot contain
commas, so this is unambiguous.) This is a workaround for a framework bug, not part of
the standard. **An AppView you build should accept repeated keys**, and a client meant
to work with many AppViews should not depend on the comma form.

**Paging.** Endpoints that page return an opaque `cursor`; pass it back unchanged.

| Endpoint                                                       | Purpose and notes                                                                                                                                                                                                                           |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `collection.getItem?repo={handle\|did}&name={alias}`           | **The verification primitive.** Returns `{ uri, item }`. `name` may be `:blobcat:` or `blobcat`, and non-ASCII aliases are handled. `404` if unknown, **or taken down**. Viewer-independent and cached at the edge.                         |
| `collection.listCollection?repo=…&limit&cursor&reverse`        | A repo's emoji. Oldest first by default (`reverse=true` for newest). Without `repo` it needs a signed-in caller.                                                                                                                            |
| `collection.searchItems?q=…&repo=…&limit&cursor`               | Search alias and description. With `repo`: substring match within that repo's collection (for live autocomplete). Without: network-wide full-text search that matches **whole words**, not arbitrary substrings. Hides taken-down accounts. |
| `collection.checkBlob?did=…&cid=…`                             | `{ "available": true\|false }`: does this AppView index that blob as an emoji/sticker rendition or pack icon for a non-taken-down account? `false` is a definitive no (or "not indexed yet"). Used by image proxies.                        |
| `packs.getPack?pack={at-uri}&limit&cursor`                     | A pack and its hydrated emoji (`packItemView.subject` is an item view).                                                                                                                                                                     |
| `packs.getPacks?uris=…`                                        | Up to 25 pack views.                                                                                                                                                                                                                        |
| `packs.getActorPacks?actor=…&limit&cursor`                     | An account's packs.                                                                                                                                                                                                                         |
| `feed.getReactions?uri={postUri}&limit&cursor`                 | `{ uri, groups[], reactions[] }`: per-emoji groups with counts, plus a page of individual reactions with actor profiles. Capped at 20 distinct emoji.                                                                                       |
| `feed.getReactionCounts?uris=…`                                | Up to 50 posts: `{ counts: [{ uri, groups[] }] }`. Posts with no reactions are omitted.                                                                                                                                                     |
| `feed.getTrending?period=day\|week\|month&limit`               | Most-reacted emoji by distinct reactor. Default week; any other period is rejected.                                                                                                                                                         |
| `featured.getFeatured`                                         | Administrator-curated emoji, stickers and packs.                                                                                                                                                                                            |
| `collection.putItem`, `saveToCollection`, `transcodeAnimation` | **Need a moji.blue session.** Third-party clients should write to the user's PDS instead.                                                                                                                                                   |
| `featured.setFeatured`                                         | Administrator only.                                                                                                                                                                                                                         |

**An item view** (what `getItem` and lists return) looks like this (real response
shape):

```json
{
  "$type": "blue.moji.collection.item#itemView",
  "uri": "at://did:plc:…/blue.moji.collection.item/blobcat",
  "cid": "bafyrei…",
  "did": "did:plc:…",
  "name": ":blobcat:",
  "alt": "A round cat, vibrating",
  "createdAt": "2026-11-18T06:58:41.547Z",
  "formats": {
    "$type": "blue.moji.collection.item#formats_v1",
    "png_128": {
      "$type": "blob",
      "ref": { "$link": "bafkrei…" },
      "mimeType": "image/png",
      "size": 7230
    }
  },
  "stickerFormats": {
    "$type": "blue.moji.collection.item#stickerFormats_v0",
    "webp_512": {
      "$type": "blob",
      "ref": { "$link": "bafkrei…" },
      "mimeType": "image/webp",
      "size": 194098
    }
  },
  "adultOnly": false,
  "license": "CC0-1.0"
}
```

Item views carry **full blob objects** (so `formats.png_128.ref.$link` is the CID).
Reaction views (`emojiRef`) carry **CID strings** instead. A robust client accepts
both a bare CID string and a blob object wherever it reads a rendition.

**Other endpoints** on moji.blue: `GET /_health`, `GET /oauth-client-metadata.json`,
`GET /og/packs/{handle-or-did}/{rkey}` (a 1200×630 preview image for a pack), and
hatk's own `dev.hatk.*` record and blob helpers (`createRecord`, `putRecord`,
`deleteRecord`, `uploadBlob`, `getRecord(s)`, `searchRecords`, `createReport`, …) used
by moji.blue's pages with a moji.blue session.

**Example:**

```sh
curl 'https://moji.blue/xrpc/blue.moji.collection.getItem?repo=alice.example&name=:blobcat:'
curl 'https://moji.blue/xrpc/blue.moji.feed.getReactionCounts?uris=at://did:plc:a/app.bsky.feed.post/1,at://did:plc:b/app.bsky.feed.post/2'
```

## The image proxy

All Bluemoji images should be loaded through a same-origin, cacheable proxy, never by
linking to a PDS's `getBlob` directly. PDSes are not CDNs, and the proxy is where
blobs are made safe to re-serve.

`GET /img/{did}/{cid}` on moji.blue. What it guarantees:

- **Only Bluemoji assets.** It serves a blob only if the AppView indexes it as an
  emoji or sticker rendition or a pack icon of a non-taken-down account (it asks
  `checkBlob`, remembering a "yes" for 60 seconds, so a takedown bites within about a
  minute). It is **not** a general blob CDN. A blob that is not indexed yet is served
  to its **owner only**, with `private, no-store`, so a fresh upload previews before
  the index catches up and no shared cache keeps it.
- **Never active content.** SVG, XML and HTML blobs are refused (`415`): blobs are
  attacker-controlled and this would otherwise be stored XSS on your origin. Every
  response carries `X-Content-Type-Options: nosniff` and
  `Content-Security-Policy: default-src 'none'; sandbox`.
- **Bytes must match the CID.** The body is hashed and compared to the CID it was
  asked for, so a PDS cannot serve something else under it. Only real blob CIDs
  (`bafkrei…`: CIDv1, raw, sha2-256) are accepted.
- **Size-capped while streaming** (1.5 MB).
- **Immutable caching.** A CID names its content, so successes send
  `Cache-Control: public, max-age=31536000, immutable` and an `ETag` of the CID, and
  revalidation is a `304`. Refusals are `no-store`.
- **SSRF-safe.** The PDS comes from a DID document anyone can write, so the proxy only
  fetches public `https` hosts on port 443, re-checks every redirect, and (on the Node
  deployment) pins the connection to a vetted address.

Status codes: `400` bad DID or CID, `404` not available here (including refusals),
`413` too large, `415` unsupported type, `502` upstream failure or hash mismatch,
`503` "could not check", retry shortly.

**Run your own.** [`@aendra/bluemoji/img-proxy`](#the-library-aendrabluemoji) is this
logic as a framework-agnostic core on Web APIs only, so you can serve emoji pixels
from your own domain on Cloudflare Workers, Deno, Bun or Node. A ready Worker is in
[`lib/examples/cloudflare-worker`](lib/examples/cloudflare-worker):

```ts
import { createBlobProxy, checkBlobAuthorizer } from "@aendra/bluemoji/img-proxy";

const proxy = createBlobProxy({
  // Serve only blobs an AppView indexes as Bluemoji assets. Without `authorize`
  // the proxy serves ANY blob from ANY repo, i.e. it is a free image CDN.
  authorize: checkBlobAuthorizer("https://moji.blue"),
});
export default { fetch: (request: Request) => proxy.fetch(request) };
```

**Limits to know.** The core checks hostnames by **name**; it cannot see what a
public-looking name resolves to. On Workers that is the platform's job. On Node, pass
`resolvePds` and `fetchBlob` hooks that pin addresses at connect time, as moji.blue's
adapter ([`app/lib/server/blob-proxy.ts`](app/lib/server/blob-proxy.ts)) does. A cache
hit skips `authorize`, so a takedown reaches a cached blob when the entry expires or
is purged.

## The library: `@aendra/bluemoji`

```sh
npm install @aendra/bluemoji     # Node 24 or newer
```

> **Release note.** These notes describe **5.2.0**, which adds `./verify`,
> `./img-proxy`, the React Native picker, the `detectFacets` fix and the MIT licence.
> 5.1.0 and earlier lack all of those, so check your installed version.

| Import                                                  | What it gives you                                                                                                                                                     | Since               |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `@aendra/bluemoji`                                      | Re-exports facet, render, alias helpers and verify.                                                                                                                   | 5.0 (verify: 5.2.0) |
| `@aendra/bluemoji/facet`                                | `BluemojiRichText` (extends `@atproto/api`'s `RichText`) and `detectFacets`. `detectFacets` writes `formats_v1` facets from 5.2.0.                                    | 5.0 (fix: 5.2.0)    |
| `@aendra/bluemoji/render`                               | `render()`: draws a facet as `<img>` or `<canvas>`. **It draws what the facet claims (it does not verify).** A version that renders the verified record is in review. | 5.0                 |
| `@aendra/bluemoji/verify`                               | `verifyEmojiClaim()`, see the [trust model](#the-trust-model-verify-dont-trust).                                                                                      | 5.2.0               |
| `@aendra/bluemoji/img-proxy`                            | `createBlobProxy`, `checkBlobAuthorizer`, and the policy helpers. Web APIs only.                                                                                      | 5.2.0               |
| `@aendra/bluemoji/components/webcomponent/picker`       | `<blue-moji-picker>`: search-as-you-type over `searchItems`, fires `moji-pick`.                                                                                       | 5.0                 |
| `@aendra/bluemoji/components/webcomponent/webcomponent` | `<blue-moji>`: single emoji display element.                                                                                                                          | 5.0                 |

- **`verifyEmojiClaim(claim, options)`** options: `index` (your own lookup),
  `appviews` (base URLs, tried in order; none by default), `direct` (fall back to the
  owner's PDS; default true), `fetch` (pass a guarded one on a server), `resolvePds`,
  `plcUrl`, `timeoutMs` (default 8000), `allowInsecure` (local development only).
  Returns `{ item, via, appview?, moderated } | null`.
- **Picker.** `<blue-moji-picker api-base="https://moji.blue" repo="did:plc:…">`. Omit
  `repo` for network-wide search. `api-base` still defaults to moji.blue; a change that
  makes it required (no default AppView) is in review and is a breaking change.
- **Generated client.** All `blue.moji.*` types are generated from the lexicons into
  `lib/src/client/`; regenerate with `npm run codegen` in `lib/`.
- **Components.** A web component (`<blue-moji>`), a web picker
  (`<blue-moji-picker>`) and, from 5.2.0, a React Native picker
  (`@aendra/bluemoji/components/react-native/picker`, shipped as TypeScript source, so
  your bundler compiles it). `react-native` is an **optional** peer dependency. No
  published entry point needs `lottie-react-native`. React renderers are work in progress.

Repo layout: `facet/` (composition), `render/`, `verify/`, `img-proxy/`, `util/`
(alias, PNG resize, an upload helper), `components/`, `client/` (generated), and
`examples/cloudflare-worker/`.

## Running your own AppView

You have four options, from least to most effort.

|                              | What you run                                            | You get                                            | You depend on                           |
| ---------------------------- | ------------------------------------------------------- | -------------------------------------------------- | --------------------------------------- |
| **A. Use moji.blue**         | nothing                                                 | verified lookups, search, reactions, packs, images | moji.blue's availability and moderation |
| **B. Own image proxy**       | a Worker or small service                               | your domain, your caching                          | an AppView for `checkBlob`              |
| **C. Own verification only** | a firehose subscription for `blue.moji.collection.item` | no third party for lookups                         | your own moderation                     |
| **D. A full AppView**        | an indexer and the XRPC API                             | everything                                         | yourself                                |

Options B and C are described above. For **D**, here is what a conforming AppView
does.

### What an AppView must do

1. **Index the Bluemoji record collections and nothing else:**
   `blue.moji.collection.item`, `blue.moji.packs.pack`, `blue.moji.packs.packitem`,
   `blue.moji.feed.reaction`. **Do not index every collection lexicon you know about.**
   Some indexers index every lexicon they load and backfill the full repo of every
   account on the network that writes one; that has exhausted memory on moji.blue
   twice. Allow-list exactly these four for both indexing and backfill triggers.
2. **Trust only indexed records.** They arrive on firehose commits whose signatures
   you verified, so they are the trust anchor. Everything in a post or reaction is a
   claim.
3. **Serve `getItem`** as the verification primitive, and make it answer from the
   index only (404 when unknown or taken down).
4. **Re-derive rather than pass through.** `getReactions`, `getReactionCounts`,
   `getTrending` and any view containing emoji must rebuild each emoji from the
   indexed item, return CID-only `formats` in `emojiRef`, **take `adultOnly` from the
   item**, and **drop reactions whose emoji you cannot verify**.
5. **Ignore duplicates:** duplicate `packitem` records, and duplicate reactions
   (same actor, subject and emoji URI).
6. **Apply moderation** to every read path that returns emoji (takedowns, adult
   flags), including search, lists, packs, featured, previews and the image allow-list.
   A new read path that skips this leaks taken-down emoji.
7. **Serve images through a proxy** that meets [the guarantees above](#the-image-proxy)
   and answers `checkBlob`.
8. **Store nothing you cannot re-derive.** Everything is recomputable from the network,
   so a reset is safe (and the only state worth backing up is your moderation and
   admin data).

Lookups that need other people's relationships or profiles (blocks, follows) must be
**lookups, not indexing**: do not index the whole graph.

### The reference stack (moji.blue)

- **Framework:** [hatk](https://tangled.org/hatk.dev/hatk) (an ATProto AppView
  framework), pinned to an exact version in `package.json`. Upgrading hatk can
  conflict with `sharp`; see [`CLAUDE.md`](CLAUDE.md) gotcha 14.
- **Frontend:** SvelteKit (`app/`), built with Vite+ (`vp`).
- **Database:** SQLite (`/data/hatk.db` in production, `data/hatk.db` locally).
- **Media:** `ffmpeg` (animated GIF and APNG transcoding) and `sharp` (animated WebP).
- **Runtime:** Node 24+ (the Docker image uses Node 25). Production runs
  `node --experimental-strip-types`, which rejects TypeScript that needs
  transforming (parameter properties, enums, namespaces). Everything under `server/`
  must use plain fields and string-literal unions. `server/_strip-types.test.ts`
  enforces it; run it, because `hatk start`, `tsx` and the build all accept what
  production rejects.

`hatk.config.ts` is the place to look first: the relay (`wss://bsky.network` in
production), PLC directory, the **collections allow-list**, backfill settings,
and the OAuth client metadata and scopes.

### Configuration

| Variable                                                                                                | Purpose                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV=production`                                                                                   | Production mode (real relay and PLC, `/data` database, strict SSRF checks).                                                                |
| `RAILWAY_PUBLIC_DOMAIN`                                                                                 | Your public hostname (for example `moji.blue`). OAuth issuer and client metadata derive from it.                                           |
| `PUBLIC_ORIGIN`                                                                                         | Overrides the public origin used for cache-purge URLs.                                                                                     |
| `ADMINS`                                                                                                | Comma-separated **DIDs** who administer the AppView (`/admin`, `setFeatured`).                                                             |
| `IMG_AUTHORIZE=off`                                                                                     | Turns off the `checkBlob` allow-list on `/img` (an emergency switch if it misbehaves).                                                     |
| `PLC_DIRECTORY_URL`                                                                                     | Override the PLC directory used to resolve `did:plc`.                                                                                      |
| `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN`                                                            | Enable cache purging (token needs Zone, Cache Purge, Purge, on that one zone only). Without them purging logs "disabled" and does nothing. |
| `CLOUDFLARE_PURGE_BATCH` (30), `CLOUDFLARE_PURGE_INTERVAL_MS` (250), `CLOUDFLARE_PURGE_POLL_MS` (15000) | Purge tuning.                                                                                                                              |
| `NODE_OPTIONS=--max-old-space-size=4096`                                                                | Recommended: backfill can spike memory.                                                                                                    |

### Deploying

The repository ships a [`Dockerfile`](Dockerfile) and
[`railway.toml`](railway.toml): build the image, mount a persistent volume at `/data`
(the SQLite file survives deploys), expose port 3000, and point a health check at
`/_health`. On Railway the deploy is `railway up --detach`. Before deploying any change
that touches `server/`, boot it **the way production does**:

```sh
NODE_ENV=production RAILWAY_PUBLIC_DOMAIN=example.com timeout 25 \
  node --experimental-strip-types node_modules/@hatk/hatk/dist/main.js hatk.config.ts
# expect "hatk running:"
```

### CDN and caching

- `/img/*` is immutable and safe to cache aggressively.
- `getItem` is the one read every rendered emoji makes. moji.blue caches it at the edge
  for a short time (about ten minutes) and **purges by URL** when an emoji
  record changes or an account is taken down or reinstated. Purge-by-URL is all a free
  plan offers, so the purger enumerates the spellings clients send. Cache only
  `getItem`; list and pack endpoints take free-form paging parameters that a purge
  could not enumerate.
- If you put a CDN in front, a takedown is not instant: the edge keeps a cached entry
  until it expires or is purged.

## Moderation

- **Takedowns.** An administrator takes an account down through hatk's `/admin`
  tools. The AppView stops returning the account's emoji, packs and reactions, and its
  image allow-list stops serving their blobs. Records are not deleted.
- **Adult flag and labels.** Read them from the verified item.
- **Reports.** `dev.hatk.createReport`, with reasons registered as labels in
  [`server/labels/`](server/labels) (`spam`, `rude`, `sexual`, `misleading`,
  `violation`, `other`). Intake works; a review workflow for moderators is not built.
- **Portable moderation (in review).** A client that verifies against the owner's PDS
  cannot learn of a takedown. [RFC 0007](rfcs/0007-portable-moderation.md) proposes
  publishing decisions as signed ATProto labels from a labeler, so any client can
  check them: a producer (`queryLabels`), admin tooling and a consumer side
  (`verifyEmojiClaim({ labelers })`) are written and in review, not on `main`.

## Security notes for implementers

These are rules this project learned the hard way.

- **Verify everything in a post or reaction** ([above](#the-trust-model-verify-dont-trust)).
- **Never fetch a host a DID document or a user named with a plain `fetch`.** A DID
  document is writable by its owner, so a PDS endpoint or a `did:web` host is
  attacker-chosen. Fetch only public `https` hosts on 443, check the resolved address
  and check it again at connect time (DNS rebinding), re-validate every redirect, and
  cap the body **while streaming**.
- **Never serve SVG, XML or HTML blobs from your origin**; send a sandboxing CSP and
  `nosniff`; hash bytes against their CID.
- **Escape `name` and `alt`** wherever you put them in HTML: they are user text.
- **Validate `source` and `license` on write and on read**; only `http(s)` links.
- **Do not index collections you do not need** (memory, and backfill of the whole
  network).
- **Decide a file's type from its bytes**, never its name or MIME type; never pass
  untrusted bytes to a tool that will demux arbitrary container formats. moji.blue's
  transcoder accepts only sniffed raster images.
- **Do not let viewer-specific behaviour into cached endpoints** (`getItem`).

## Conformance checklists

**A renderer** (shows Bluemoji from posts):

- [ ] Verifies each facet, sticker and reaction claim against the real item, and
      never draws an image from the claim.
- [ ] Takes `adultOnly` and labels from the verified item.
- [ ] Treats an AppView's "not found" as final; skips one that is down.
- [ ] Renders the `:name:` text when it cannot verify or draw.
- [ ] Derives record keys with the canonical alias function.
- [ ] Loads images through a proxy, not PDS `getBlob` URLs.
- [ ] Escapes `name` and `alt`; only links `http(s)` sources.
- [ ] Caches verification results.
- [ ] Honours reduced-motion and a user's adult-content preference.
- [ ] On a server, uses a fetch that refuses private addresses.

**A composer** (creates emoji, facets or reactions):

- [ ] Writes `formats_v1` (never `formats_v0`), with every blob within its size limit.
- [ ] Computes facet offsets in UTF-8 bytes over the whole `:alias:`.
- [ ] Writes facets, stickers and reactions from the **verified** item.
- [ ] Decides file kind from bytes; does not flatten animations; never stores SVG.
- [ ] Refuses to overwrite an existing alias silently; pins edits to the record's CID.
- [ ] Carries `license` and `source` over on copy; only offers copying where the
      licence allows it.
- [ ] Requests only the scopes it needs, with `blob:*/*` (not `blob`).

**An AppView**:

- [ ] Indexes only the four collections; allow-lists them for backfill too.
- [ ] Serves `getItem` from verified, indexed records, viewer-independent.
- [ ] Re-derives emoji in every view; CID-only `formats` in `emojiRef`; drops
      unverifiable reactions; ignores duplicates.
- [ ] Applies takedowns and adult flags on every read path and in the image allow-list.
- [ ] Runs the image proxy with every guarantee above, and answers `checkBlob`.
- [ ] Accepts repeated array parameters, even if the framework drops them.
- [ ] Caps distinct emoji per post.
- [ ] Boots under `node --experimental-strip-types` if it runs TypeScript that way.

## Known implementations

- **moji.blue**: the reference AppView and web app (this repository).
- **Northsky**: a Bluesky client fork with inline rendering, a composer with emoji
  autocomplete, stickers, packs, and licence-aware copying. It verifies through
  `getItem`, loads images through moji.blue's proxy, and its README records its
  design choices ([source](https://github.com/NorthskySocial/northsky-social-app/tree/main/src/features/bluemoji)).
- Other independent AppViews and clients are in development. **Open a pull request to
  list yours.**

### How to treat moji.blue

moji.blue is the reference AppView and a public instance, **not the authority**: the
authority is each user's own repository and the published lexicons. Use it if it
helps, and plan to be able to leave.

- There is **no default AppView** in the library. List the ones you choose to trust;
  trusting an AppView means accepting its takedown decisions.
- An AppView's "not found" is final; one that is merely down is not.
- moji.blue is run by an individual maintainer, and **no uptime or capacity guarantees are made.**
  If you expect real traffic, run your own image proxy (option B) or AppView, and
  cache what you read.
- If moji.blue disappeared, emoji records would stay in users' repositories and
  clients that verify against the PDS would keep rendering. They would lose
  moderation, search, trending and the image proxy.

---

# Contributing and development

## Layout

```
lexicons/blue/moji/   the standard (source of truth); app/bsky, com/atproto are vendored
rfcs/                 design documents (0001 to 0007; template in 0000)
server/               hatk handlers, hooks and setup scripts (files starting "_" are helpers)
app/                  SvelteKit frontend (routes in app/routes, shared code in app/lib)
lib/                  @aendra/bluemoji (npm workspace): client, facet, render, verify, img-proxy, components
scripts/              publish-lexicons.mjs
seeds/                local fixture data for hatk seed
hatk.config.ts        relay, database, collections allow-list, OAuth
hatk.generated*.ts    generated; never edit by hand
```

## Running it locally

You need **Node 24 or newer** and the pinned package manager (`npm@11.13.0`; the
toolchain is Vite+, the `vp` command).

```sh
vp install                 # install dependencies
vp dev                     # full local dev: needs Docker (local PLC + PDS on 2582/2583)
# or, without Docker, just the AppView against the real network config:
ORIGIN=http://localhost:3000 PORT=3000 ./node_modules/.bin/hatk start
```

- `hatk seed` creates two test accounts (`alice.test`, `bob.test`) on the local PDS.
- **`ORIGIN` and `PORT` are required locally** when you run `hatk start` yourself:
  SvelteKit's server-side `fetch` of this app's own `/xrpc/...` needs an explicit
  origin, or pages that load data that way render empty. (Production does not need them.)
- The local PDS and PLC come from [`docker-compose.yml`](docker-compose.yml).

## Checks

```sh
vp check                   # format, lint and type-check (0 errors expected)
npx svelte-check           # the "Cannot find module '$hatk/client' / '$lib/…'" errors are false positives
npx tsx server/_strip-types.test.ts   # production-boot compatibility of everything hatk loads
npx tsx path/to/file.test.ts          # tests are plain scripts, run one file at a time
```

Tests live next to the code (`*.test.ts`) and run one file at a time with `npx tsx`.
(The `test` script in `lib/` does not work: `tsx` is not a workspace dependency and
only takes one file.) `lib/src/facet/BluemojiRichText.test.ts` uses a stub agent and
needs no network.

Before merging anything that touches `server/`, **boot it the way production does**
(command [above](#deploying)), and repeat with fake `CLOUDFLARE_ZONE_ID` and
`CLOUDFLARE_API_TOKEN` set, since the cache purger only loads when they are.

After **editing a lexicon**, regenerate: `./node_modules/.bin/hatk generate types`, and
the library client with `npm run codegen` in `lib/`. Lexicon changes should be
**additive** (new definitions, new optional fields); a published lexicon is expensive to
change. **Changing OAuth scopes** means updating both the `scopes` array and every
client's `scope` string in `hatk.config.ts`.

## Conventions worth knowing

- **Record type NSIDs are lowercase compound words** (`pack`, `packitem`, `item`,
  `reaction`, matching Bluesky's `postgate`/`threadgate`); **queries and procedures
  are camelCase verb phrases** (`getPack`, `putItem`). Do not "fix" one to match the
  other.
- Every alias-to-key derivation goes through `aliasToRkey()`.
- The **self-attestation** rule ([above](#the-trust-model-verify-dont-trust)) applies to
  new code too: re-derive emoji data from the verified item.
- More of this, with the reasons, is in [`CLAUDE.md`](CLAUDE.md).

## Releasing the library

`@aendra/bluemoji` is published to npm by a GitHub Actions workflow
([`publish-lib.yml`](.github/workflows/publish-lib.yml)) using npm trusted publishing
(OIDC), so no npm token is stored. Every npm version has a matching GitHub release.
To release:

1. Bump `version` in `lib/package.json` and merge.
2. Publish a GitHub release whose tag is `lib-v<version>` (for example `lib-v5.2.0`,
   targeting `main`), with the release notes. Tick **pre-release** exactly when the
   version has a suffix such as `5.3.0-rc.0`. Drafts do nothing, and releases whose tag
   doesn't start with `lib-v` are ignored.
3. The workflow checks the tag and pre-release box against `lib/package.json`, builds the
   package and only **stages** it. It goes live when a maintainer approves it with 2FA on
   npmjs.com or with `npm stage approve`. A pre-release version is staged under the
   `next` tag and never becomes `latest`.

To rehearse, run the workflow manually from the Actions tab with `dry_run` on.

## Proposing changes

Small fixes: open a pull request. Changes to the standard (a lexicon, a rule that
implementers must follow): write an **RFC** from [`rfcs/0000-template.md`](rfcs/0000-template.md)
and open it as a pull request for discussion before implementing. Issues are welcome at
<https://github.com/aendra-rininsland/bluemoji/issues>.

---

## RFCs

Design rationale lives in [`rfcs/`](rfcs/).

| RFC                                            | Topic                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| [0001](rfcs/0001-bluemoji.md)                  | The core: emoji records, facets, formats, the self-attestation amendment |
| [0002](rfcs/0002-sharing.md)                   | Packs and sharing                                                        |
| [0003](rfcs/0003-stickers.md)                  | Stickers and the `blue.moji.embed.sticker` embed                         |
| [0004](rfcs/0004-reactions.md)                 | Reactions                                                                |
| [0005](rfcs/0005-internationalised-aliases.md) | Non-ASCII names and record keys (Punycode)                               |
| [0006](rfcs/0006-license-and-source.md)        | Licence and source fields, and copying                                   |
| [0007](rfcs/0007-portable-moderation.md)       | Portable moderation through signed labels (**draft**)                    |

## Status and roadmap

**On `main` and live at moji.blue:** emoji upload (including animated GIF, APNG and
WebP, and Lottie), Mastodon and zip import, packs (with Signal export), the composer
with stickers, reactions and trending, licence and source with copy gating, the
image proxy with a per-request allow-list, SSRF-hardened fetching, cache purging on
takedowns and edits, `verifyEmojiClaim`, and a portable image-proxy core with a
Cloudflare Worker template. The lexicons are published on the network, and the
repository has an MIT `LICENSE`.

**Written and in review (open pull requests, not yet merged or released):**

- Verified `render()` (draw the verified record, not the facet's claims).
- Picker with no default AppView (`api-base` becomes required: a breaking change).
- A moderation **labeler** (signed `bluemoji-*` labels through `queryLabels`), admin
  tooling, and label-aware verification in the library: RFC 0007. The labeler needs a
  signing key and a published DID-document entry before it does anything.
- A `blue.moji.feed.reaction#customEmoji` reference type, so a Bluemoji can be used as a
  value in other lexicons' reaction records (for example
  `community.lexicon.interaction.reaction`).
- Draft RFCs on **blocks and mutes** (0008) and **reaction gating** (0009).

**Known gaps:**

- Blocks and mutes are not honoured anywhere yet.
- Emoji disappear when their owner's account or record does, and posts that used them
  fall back to text. Copies are the only defence.
- A moderator review workflow for reports is not built.
- Some published lexicon descriptions have drifted from behaviour (see
  [Published lexicons](#published-lexicons)).
- React renderers are unfinished (the web components and the React Native picker exist).

See [`ROADMAP.md`](ROADMAP.md) for the longer backlog (parts of it predate this
summary).

## FAQ

**Is this official Bluesky?** No. It is an independent standard built on ATProto's
public extension points. Bluesky's own app does not show Bluemoji today.

**Do I need moji.blue?** To _make_ emoji, no: any client can write the records with a
user's own session. To _render_, no: you can verify against the owner's PDS. moji.blue
adds search, counts, an image proxy and moderation.

**Why not reference the emoji image directly in the post?** ATProto cannot reference a
blob across repositories. The post carries the owner's DID and image CIDs instead, and
those are only a hint until verified.

**Why are names Punycode-encoded in the record key?** Record keys must be ASCII, and
looking an emoji up by name then needs no index. The decoded name is in the record.

**Why can't I use someone else's emoji directly?** You can react with them. In posts,
the reference client uses your own emoji, so you save a copy first, which also keeps
your posts working if the original is removed.

**What happens to old posts if an emoji is edited?** The record key stays the same, so
they keep rendering, with the current images and description. Replacing the art under
an old post changes what old posts show.

**Can an emoji be an SVG?** No, and the importers rasterise SVG first. An SVG can
carry script, and this project re-serves blobs from its own origin.

**How do stickers differ from emoji?** The same record. Stickers are its larger
renditions, used as a post's picture. An item can be an emoji, a sticker or both.

**Who moderates?** Whoever runs an AppView decides what it shows. Nothing here removes
a record from its owner's repo.

## License

Bluemoji is released under the [MIT License](LICENSE): the lexicons, the
moji.blue AppView and the `@aendra/bluemoji` client library alike.

Some lexicons are vendored from other projects and used under their own MIT
terms:

- `lexicons/app/bsky` and `lexicons/com/atproto`, from
  [bluesky-social/atproto](https://github.com/bluesky-social/atproto):
  Copyright (c) 2022-2026 Bluesky Social PBC, and Contributors (dual-licensed
  MIT / Apache-2.0).
- `lexicons/dev/hatk`, from [hatk](https://tangled.org/hatk.dev/hatk) (MIT).

This covers the code in this repository, not the emoji people publish with it.
Those belong to their creators, who can state terms in each record's `license`
field ([RFC 0006](rfcs/0006-license-and-source.md)).

The npm package is MIT licensed from 5.2.0; earlier releases declared ISC.
