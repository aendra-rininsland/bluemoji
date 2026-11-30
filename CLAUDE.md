# Bluemoji (moji.blue)

Custom emoji standard for ATProto: shareable emoji (inline via richtext
facets), stickers (full-size post embeds), packs (curated shareable groups),
and custom-emoji reactions. This repo is the whole project: lexicons, the
moji.blue AppView (hatk framework), and the `@aendra/bluemoji` client library.

**Read [ROADMAP.md](ROADMAP.md) before planning any feature work** — it holds
the prioritised backlog, the remaining lexicon-hygiene items, and the
ideation pipeline. Design rationale lives in `rfcs/` (0001 core, 0002 packs,
0003 stickers, 0004 reactions, 0005 internationalised aliases, 0006 license &
source, 0007 portable moderation — draft).
[RENDERING.md](RENDERING.md) is the third-party-facing "render a Bluemoji
facet in ~20 lines" adoption doc — link that, not this file, to external
developers. [IMPLEMENTATION_GUIDE.md](IMPLEMENTATION_GUIDE.md) is the
deeper companion for two specific adopter tracks: forking
`bluesky-social/social-app` for full native integration, and independent
non-microblogging apps (including building your own AppView indexer) —
link that instead of this file for adopters past the RENDERING.md stage.

## Repo map

- `lexicons/blue/moji/**` — the standard. Source of truth for everything.
  `lexicons/app/bsky/**` and `com/atproto/**` are vendored Bluesky/ATProto
  lexicons (do not edit except to re-vendor).
- `server/` — hatk XRPC handlers (`get-pack.ts`, `get-actor-packs.ts`,
  `get-packs.ts`, `get-reactions.ts`, `get-item.ts`, `list-collection.ts`,
  `put-item.ts`, `get-featured.ts`/`set-featured.ts`) and hooks
  (`on-login.ts`). `setup-featured.ts` is a hatk setup script (setup scripts
  must live in `server/` and use `defineSetup` from `$hatk`; a top-level
  `setup/` dir is ignored once `server/` exists) creating the
  admin-curated `featured_items` table; `set-featured.ts` is gated by
  `isAdmin()` (`server/_admin.ts`), which reads the same `ADMINS` env var as
  hatk's `/admin` routes. `/featured` is the public page. `get-item.ts`
  (`blue.moji.collection.getItem`) is the verification primitive everything
  else in this list uses to check self-attested claims — see the "Facet/
  sticker/reaction claims" design decision above before touching it. Files
  starting with `_` are scanner-ignored shared helpers (`_pack-views.ts`).
- `app/` — SvelteKit frontend. Routes: `/` (login), `/collection`, `/upload`,
  `/packs`, `/packs/[handle]/[rkey]`, `/profile/[handle]/post/[rkey]`
  (post renderer with facets, sticker embed, reaction bar), and
  `/img/[did]/[cid]` (+server.ts blob proxy).
  `/compose` writes a post: text with inline `:emoji:` (autocomplete + picker;
  `app/lib/compose.ts` builds the `blue.moji.richtext.facet` byte ranges) and an
  optional sticker embed.
  `/import/mastodon` imports a Mastodon server's custom emoji (OAuth login,
  SSRF-guarded fetches in `app/lib/server/mastodon.ts`; the image proxy takes
  a shortcode, never a URL).
  `/import/zip` imports emoji from a zip entirely in the browser (reader in
  `app/lib/zip.ts`, no dependencies; names default to file names and are
  editable before import). Both importers share `app/lib/emoji-import.ts`
  (the per-emoji pipeline), `import-runner.ts` (queue + pack handling) and
  `components/ImportSettings.svelte`.
  `/collection` lists (and searches) your emoji; its inline editor changes an
  emoji's description (`alt`) and deletes emoji. Edits `dev.hatk.putRecord` the
  _whole_ raw record (fetched fresh via `/collection/record`) with one field
  changed — never `putItem`, which rebuilds the record and would drop
  `labels`/`copyOf`/`fallbackText`. Deleting first removes the viewer's own
  `packitem` entries for the emoji (`/collection/references`).
- `app/lib/provenance.ts` — RFC 0006 `license` (SPDX expression) and `source`
  (URL) on items and packs. Both are self-asserted, so **validate on write
  (`cleanProvenance`) and re-validate on every read** (`viewProvenance` in the
  AppView views, `safeHref`/`Provenance.svelte` in the UI): a stored `source`
  may be `javascript:`/`data:`, and only http(s) may ever become a link. Forms
  use `ProvenanceFields.svelte`; a copy (`copyItem`) carries the license over, and is only offered when `isCopyable(license)` — no license or `LicenseRef-All-Rights-Reserved` blocks it.
- `app/lib/alias.ts` — canonical RFC 0005 implementation (alias
  canonicalisation + Punycode rkey encoding). **Duplicated** in
  `lib/src/util/alias.ts` for the published package; keep the two in sync.
- `lib/` — `@aendra/bluemoji` npm workspace: generated lexicon client
  (`lib/src/client/`, via lex-cli codegen), `BluemojiRichText` + facet
  detection, renderers, React/RN/web components, and `verifyEmojiClaim()`
  (`lib/src/verify/`, subpath `@aendra/bluemoji/verify`): verifies a facet /
  sticker / reaction claim via a local index, listed AppViews, then the owner's
  PDS — **no default AppView**; an AppView's "not found" is final so a
  takedown isn't undone by the PDS.
- `server/_labeler.ts`, `query-labels.ts`, `setup-labeler.ts` — the moderation
  labeler (RFC 0007): signed `bluemoji-*` labels (not the `!` system values) from
  `com.atproto.label.queryLabels`, with account takedowns published
  automatically from `_repos.status`. Needs env `LABELER_DID` and
  `LABELER_SIGNING_KEY` (generate with `scripts/labeler-keygen.mjs`; never commit
  or log the key); without them it is disabled and `queryLabels` returns 404.
  Admins apply/lift emoji labels at `/moderation` (`apply-label.ts`,
  `blue.moji.moderation.applyLabel`; audit columns `applied_by`/`reason`). The
  AppView honours its own item-level labels via `_label-effects.ts`:
  `bluemoji-takedown` hides an emoji from getItem, lists, search, packs,
  featured, OG cards and `/img`; `bluemoji-adult` forces `adultOnly`. Any new
  read path that returns emoji must go through `withoutTakenDownItems` /
  `takendownItemUris` and `itemView`, or a taken-down emoji will leak.
- `hatk.config.ts` — relay, DB, OAuth scopes, and the **collections
  allowlist** (see gotcha #1 below).
- `hatk.generated.ts` / `hatk.generated.client.ts` — regenerated artifacts;
  never hand-edit.

## Core design decisions (do not casually revisit)

- **Alias ↔ rkey (RFC 0005)**: rkey = canonical alias if it matches
  `^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$`, else `xn--` + RFC 3492 Punycode of
  the NFC+lowercase+NFC canonical form. `name` fields always hold the
  colon-wrapped _decoded_ alias. Every rkey derivation MUST go through
  `aliasToRkey()` — never `name.replace(/:/g, "")`.
- **Emoji vs sticker**: one record type; an item with `stickerFormats`
  (512px renditions) is sticker-capable, `formats` (128px) alone is
  inline-only. No `kind` enum.
- **Cross-repo blob references are impossible** in ATProto, so facets,
  sticker embeds, and reaction `emojiRef`s carry **CID strings + a did**
  (URL construction without round-trips), never `blob` refs. Blobs only
  appear in `blue.moji.collection.item` itself.
- **Copying is duplication by design** (`copyOf` records provenance): fetch
  blob bytes → re-upload to the copier's repo → write item. This is what
  makes packs fault-resistant to source-account deletion.
- **All image URLs go through `/img/{did}/{cid}`** (same-origin, immutable
  cache headers) — never link PDS `getBlob` URLs directly from the app.
  The proxy (`app/lib/server/blob-proxy.ts`, policy in `app/lib/blob-policy.ts`)
  refuses SVG/XML/HTML blobs and adds a sandboxing CSP: blobs are
  attacker-controlled and re-served from our origin, so an SVG there would be
  stored XSS. Never store SVGs — importers rasterise them to PNG first.
  The proxy is not a general blob CDN: it serves only blobs this AppView
  indexes as Bluemoji assets (an item's renditions or a pack icon, account not
  taken down), asked per request via `blue.moji.collection.checkBlob`
  (`server/check-blob.ts`, `_blob-lookup.ts`; `app/lib/server/blob-access.ts`
  remembers a yes for 60s, so a takedown bites within a minute). A blob that
  isn't indexed yet is served to its owner only, with `private, no-store`, so a
  fresh upload previews before the firehose catches up and no shared cache keeps
  it. Refusals are `no-store` 404s and "couldn't check" is a 503. Set
  `IMG_AUTHORIZE=off` to disable the check if it misbehaves in production.
  The proxy's logic lives in `lib/src/img-proxy/` (`@aendra/bluemoji/img-proxy`,
  Web APIs only, no Node builtins: other AppViews run it on Workers/Deno/Bun, with a
  Worker template in `lib/examples/cloudflare-worker`). `app/lib/server/blob-proxy.ts`
  is a thin adapter adding `resolvePds`/`safeFetch` (connect-time address pinning,
  which the core can't do). Change behaviour in the core, and keep it free of
  `node:` imports; the app's `blob-proxy.test.ts` is the regression oracle.
- **Facet/sticker/reaction claims are self-attested and must be verified**
  (RFC 0001 self-attestation amendment): `did`, `formats`, `alt`, `adultOnly`,
  `labels` on a `blue.moji.richtext.facet`, `blue.moji.embed.sticker#sticker`,
  or `blue.moji.feed.reaction#emojiRef` are written by the poster/reactor and
  never checked by the PDS. Only the indexed `blue.moji.collection.item`
  (verified via firehose repo-commit signatures) is trustworthy. Always
  re-derive rendering data from `blue.moji.collection.getItem` /
  `ctx.getRecords` — see `server/get-item.ts`, `server/get-reactions.ts`'s
  `verifiedEmojiRef`, and the post-page loader's `verifyEmoji`/`verifyClaims`.
  Never render an image or a content-warning decision from the claim itself.
- **NSID casing**: record types are lowercase-no-separator compound words
  (`pack`, `packitem`, `item`, `reaction` — matching Bluesky's own
  `postgate`/`threadgate`/`listitem`); queries and procedures are camelCase
  verb phrases (`getPack`, `putItem`, `listCollection`). Don't "fix" one to
  match the other's casing.

## hatk gotchas (each of these cost real debugging time)

1. **Set `collections:` in hatk.config.ts or hatk indexes every record
   lexicon in `lexicons/`** — including vendored postgate/threadgate — and
   auto-backfills the full repo of every DID on the network that writes one.
   This OOM'd production twice. The allowlist + `backfill.signalCollections`
   must both list exactly the `blue.moji.*` record types.
2. **`ctx.getRecords`/`ctx.lookup` rows return union sub-objects with blob
   refs serialized as JSON strings and absent keys as `null`.** Normalise
   before returning views — see `normalizeFormats()` in
   `server/_pack-views.ts`. Booleans come back as 0/1.
3. `ctx.filterTakendownDids(dids)` returns the set of **taken-down** DIDs
   (filter _out_ members), not the survivors.
4. The `server/` scanner skips `_`-prefixed files; that's the only way to
   have shared helpers there. Server files can import from `app/lib/` via
   relative path with explicit `.ts` extension (put-item.ts does).
5. After editing lexicons: `./node_modules/.bin/hatk generate types`, and
   hatk auto-migrates SQLite columns on next boot. For the npm lib:
   `cd lib && ../node_modules/.bin/lex gen-api ./src/client
../lexicons/app/bsky/*/* ../lexicons/com/atproto/*/*
../lexicons/blue/moji/*/* --yes`.
6. XRPC handler param/ctx surface: see `@hatk/hatk/dist/xrpc.d.ts`
   (`XrpcContext`) — includes `packCursor`/`unpackCursor` for keyset
   pagination, `blobUrl`, `search`, `exists`, PDS-proxied record writes.
7. SSR pages can call our own XRPC same-origin with SvelteKit's relative
   `fetch("/xrpc/...")` — cookies forward, viewer state works. **Locally**,
   this same-origin fetch fails outright (`TypeError: fetch failed`, raw
   undici error) unless `ORIGIN` and `PORT` env vars are set when starting
   hatk — SvelteKit's server-side `fetch` needs an explicit origin to
   self-resolve in this setup, and hatk doesn't infer one. `.claude/
launch.json`'s "hatk" config wraps the start command in `env ORIGIN=http://
localhost:3000 PORT=3000 ...` for this reason — any `hatk start` run
   outside that (bare terminal, a different script) needs the same env vars
   or every page using this pattern (packs, gallery) will silently 500 on
   its data load and render an empty/default state. Confirmed this is
   local-only: deployed `/gallery` (same fetch pattern) to Railway and it
   rendered correctly live with no ORIGIN/PORT set in Railway's env, so
   whatever Railway supplies resolves it fine there.
8. **`array`-typed query params on `query` (GET) endpoints are broken in
   hatk's XRPC dispatch**: `server.js`'s param builder does
   `for (const [k,v] of url.searchParams) params[k] = v`, which silently
   drops all but the _last_ value of a repeated key. The ATProto-standard
   `uris=a&uris=b` convention (what `@atproto/xrpc`-based clients — including
   our own `@aendra/bluemoji` — actually send for array params) therefore
   never reaches a handler as more than one value; `ctx.params.uris` is
   always a plain string, never a real array, regardless of how many query
   values were sent. Not fixable from application code (the raw request
   isn't exposed past dispatch) — confirmed against both `getPacks` (shipped
   before this was noticed; the packs UI happens to never call it with >1
   uri, so it was latent) and `getReactionCounts`. Worked around
   server-side via `parseUriListParam()` in `server/_pack-views.ts`, which
   also accepts a single comma-joined value (safe: AT-URI record keys
   exclude commas) — but this only helps callers who construct the query
   string by hand; standard ATProto client libraries will still only see
   the last URI's results until hatk's dispatch is patched upstream. POST
   procedures are unaffected (JSON bodies have real arrays, no repeated-key
   ambiguity)
   Still present in hatk alpha.85 (checked: the custom-handler param builder
   still does `params[key] = value`), so the comma workaround has to stay.
9. **Custom `/xrpc/{nsid}` procedures always get a JSON-parsed request
   body** (`server.js`: `input = JSON.parse(await request.text())`, falling
   back to `{}` on parse failure) — a lexicon's `input.encoding` field is
   purely documentation for custom handlers, it doesn't change how hatk
   actually parses the body. Only the **built-in** `dev.hatk.uploadBlob` XRPC
   route gets special-cased raw-body handling
   (`new Uint8Array(await request.arrayBuffer())`) before falling through to
   the generic dispatcher. So any custom procedure that needs to accept
   binary data (e.g. `blue.moji.collection.transcodeAnimation`, which
   ffmpeg-transcodes an uploaded image server-side) has to base64-encode it
   into a JSON field instead of declaring a binary `input.encoding` and
   expecting raw bytes in `ctx.input` — confirmed by reading `server.js`'s
   dispatch before assuming otherwise.
10. **OG (link-preview) cards render with hatk's bundled `Inter-Regular.woff`,
    a ~500-glyph subset** (Basic Latin, Latin-1, a few punctuation marks).
    Anything else — emoji, CJK, Greek, Cyrillic, most Latin Extended — is drawn
    as Satori's "NO GLYPH" box (this is what a literal `📦` placeholder did in
    Discord embeds). So never put user text or emoji characters straight into
    `server/og/*`: pass text through `cardText()` (`server/og/_card-text.ts`,
    which folds accents and drops the rest; `INTER_RANGES` is checked against
    the font by its test) and show the pack's own emoji as images instead.
    Satori can't draw WebP, so card images are `png_128` only, fetched via
    `fetchCardImage()` (PNG/JPEG by magic bytes, size-capped). The card is
    public: adult-only items/packs and taken-down accounts are never shown.

11. **Never fetch a host a DID document or user named with a plain `fetch`.**
    A DID document is writable by anyone who owns a DID, so a PDS endpoint (and
    a `did:web` host) is attacker-chosen: use `resolvePds()` (`app/lib/pds.ts`:
    public https endpoints only, bounded 1h cache) and fetch through
    `safeFetch()` (`app/lib/server/safe-fetch.ts`: https/443, public addresses
    checked up front and again at connect time via a pinned undici dispatcher,
    redirects re-validated per hop, body capped while streaming). The blob
    proxy, OG cards, the post page and the Mastodon importer all do. Tests that
    stub `globalThis.fetch` must also call `setGuardedFetchForTests` (see
    `mastodon.test.ts`), since the pinned fetch is undici's, not the global.
12. **Production runs `node --experimental-strip-types`, which is stricter than
    `hatk start` and `tsx`.** The Dockerfile `CMD` starts hatk with Node's
    strip-only TypeScript mode, which only deletes type annotations and rejects
    anything that needs transforming: **parameter properties**
    (`constructor(private x: T)`, `constructor(public status = 400)`), `enum`,
    `namespace`/`module` blocks, and `import x = require()`. `hatk start`, `tsx`
    and the Vite build all accept them, so tests, `vp check` and local boots pass
    and the crash only shows up on Railway: the process dies on import, the
    `/_health` check never passes, and the deploy fails. This has taken the app
    down twice (`CloudflarePurger` in `_cache-purge.ts`, then `SafeFetchError` in
    `safe-fetch.ts`). Everything under `server/`, and whatever it imports
    (including `app/lib/**` files it reaches), must use plain fields assigned in
    the constructor, string-literal unions or `as const` objects instead of
    enums, and ES modules instead of namespaces. `server/_strip-types.test.ts`
    checks this for every file hatk loads; run it. SvelteKit-only code under
    `app/` is compiled by Vite and is exempt, but if a `server/` file starts
    importing it, it is no longer exempt.

13. **Classify uploads by their bytes, and remember ffmpeg can't decode
    animated WebP.** A browser's MIME type and a file extension can't tell an
    animated file from a still: an APNG saved as `.png` is reported as
    `image/png`, and a GIF as `image/gif`. The upload page decides with
    `classifyUpload()` (`app/lib/upload-kind.ts`) and the importers with
    `sniffImage`/`isAnimated` (`app/lib/image.ts`), never `file.type`. Animation is converted server-side by
    `blue.moji.collection.transcodeAnimation`: GIF and APNG through ffmpeg,
    animated WebP through sharp (`server/_transcode-webp.ts`), because ffmpeg's
    WebP decoder rejects animated files ("image data not found"). Re-encoding an
    animated image through a canvas keeps only its first frame, so never do that
    for anything `classifyUpload` calls `animated`. sharp can't read APNG
    animation either, so keep each format on its own path.

14. **hatk is pinned to an exact version, and bumping it can collide with
    sharp.** `package.json` has `"@hatk/hatk": "0.0.1-alpha.85"` with no caret:
    a caret range on a prerelease floats to the newest alpha on any lockfile
    regeneration, and from alpha.100 hatk declares an optional peer
    `sharp@^0.35.4`, which conflicts with our direct `sharp@^0.34.5` (used for
    animated WebP, gotcha #13) and makes `npm install` fail with ERESOLVE. To
    move hatk past alpha.99, bump `sharp` to a matching version in the same
    change and re-run the animated WebP test (`server/_transcode-webp.test.ts`).

## Verification workflow

- `vp check` (0 errors expected; warnings in generated lib code are normal),
  `vp check --fix` to format. It also reformats vendored lexicon JSON —
  harmless churn.
- `npx svelte-check` — **the `Cannot find module '$hatk/client' / '$lib/…'`
  errors are false positives** (aliases exist only under hatk's vite plugin
  at runtime). Real errors are anything else.
- Alias spec tests: `npx tsx lib/src/util/alias.test.ts` (6 tests; known IDN
  vectors). `lib/src/facet/BluemojiRichText.test.ts` fails — its fixture does
  `agent.session = {...}` directly, but `AtpAgent.session` is a getter-only
  accessor as of the pinned `@atproto/api@0.19.11`; the test predates that API
  change. Pre-existing, not a regression, and unrelated to anything in
  `detect-facets.ts`/`BluemojiRichText.ts` (it fails before `detectFacets()`
  is ever called). Needs the fixture rewritten to use a mock session, not a
  direct assignment.
- `vp test` at root finds no tests (expected; tests live in `lib/`).
- Local smoke boot without the docker PDS:
  `timeout 12 ./node_modules/.bin/hatk start` — check the `XRPC:` line lists
  all five handlers; relay connection errors are expected locally.
- **Before merging anything that touches `server/` or what it imports, boot it
  the way production does** (this catches gotcha #12, which `hatk start` hides):
  `NODE_ENV=production RAILWAY_PUBLIC_DOMAIN=moji.blue timeout 25 node
--experimental-strip-types node_modules/@hatk/hatk/dist/main.js hatk.config.ts`
  (needs a writable `/data`), and expect `hatk running:`. Repeat with fake
  `CLOUDFLARE_ZONE_ID` / `CLOUDFLARE_API_TOKEN` set, since the cache purger only
  loads when they are. Run `npx tsx server/_strip-types.test.ts` too.
- Full local dev (`vp dev`) needs Docker for the local PDS/PLC on ports
  2582/2583; `hatk seed` creates alice.test/bob.test.
- Endpoint testing pattern: seed rows directly into `data/hatk.db` with
  sqlite3, boot, curl `localhost:3000/xrpc/...`, then delete the rows.

## Deployment (Railway + Cloudflare)

- Railway CLI is authed. Project **Bluemoji**, service **moji.blue**, volume
  `moji-blue-volume` at `/data` (SQLite lives there and survives deploys).
- Deploy: `railway up --detach` from repo root (Dockerfile build, ~2 min).
  Status: `railway status`; logs: `railway logs` / `railway logs --build`.
- Env: `RAILWAY_PUBLIC_DOMAIN=moji.blue` (overrides the injected var; OAuth
  issuer + client metadata derive from it), `NODE_OPTIONS=--max-old-space-
size=4096` (backfill CAR imports spike; V8's default 2GB cap crashed prod).
- moji.blue DNS is on Cloudflare, proxied, SSL mode **Full** (Flexible
  causes an infinite 301 loop with Railway). Cache Rules: `/img/*` (done, see
  ROADMAP Phase 2) and `blue.moji.collection.getItem` (Edge TTL override, since
  the origin sends no `Cache-Control`). Cache only `getItem`: it is the one read
  every rendered emoji makes, and its URL is predictable enough to purge. The
  pack and list endpoints take free-form `limit`/`cursor` params, so a purge
  could not find every cached variant of them.
- **Cache purging** (`server/_cache-purge.ts`, `setup-cache-purge.ts`,
  `on-item-purge.ts`): purges Cloudflare's cached `getItem` responses (and, on
  takedown or reinstatement, the `/img` URL of every blob the account
  references, in both DID spellings) when an
  account is taken down or reinstated (hatk's `/admin` routes only flip
  `_repos.status`, so `_takedown-watch.ts` polls for the change every 15s and
  survives restarts via the `cache_purge_state` table) and when an emoji record
  is created, replaced or deleted (on-commit hook). Needs env
  `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` (API token with Zone > Cache
  Purge > Purge on this zone only); without them it logs "disabled" and does
  nothing. Purge-by-URL is all the free plan offers (no tags or prefixes), so it
  enumerates the spellings clients send (DID or handle, `:alias:` or bare, both
  parameter orders, encoded or raw colons). A client spelling a lookup oddly is
  covered only by the Edge TTL, so keep that modest (an hour or less). Account
  labels do not affect `getItem`, so label changes are not watched.
- Prod health checks: `https://moji.blue/_health`,
  `/xrpc/blue.moji.packs.getPacks?uris=…`, `/oauth-client-metadata.json`
  (issuer must be moji.blue), `/img/{did}/{cid}` (expect `immutable` +
  etag; 304 on `If-None-Match`).
- After lexicon changes that affect OAuth scopes, update **both** the
  `scopes` array and every client's `scope` string in `hatk.config.ts`.

<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, but it invokes Vite through `vp dev` and `vp build`.

## Vite+ Workflow

`vp` is a global binary that handles the full development lifecycle. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

### Start

- create - Create a new project from a template
- migrate - Migrate an existing project to Vite+
- config - Configure hooks and agent integration
- staged - Run linters on staged files
- install (`i`) - Install dependencies
- env - Manage Node.js versions

### Develop

- dev - Run the development server
- check - Run format, lint, and TypeScript type checks
- lint - Lint code
- fmt - Format code
- test - Run tests

### Execute

- run - Run monorepo tasks
- exec - Execute a command from local `node_modules/.bin`
- dlx - Execute a package binary without installing it as a dependency
- cache - Manage the task cache

### Build

- build - Build for production
- pack - Build libraries
- preview - Preview production build

### Manage Dependencies

Vite+ automatically detects and wraps the underlying package manager such as pnpm, npm, or Yarn through the `packageManager` field in `package.json` or package manager-specific lockfiles.

- add - Add packages to dependencies
- remove (`rm`, `un`, `uninstall`) - Remove packages from dependencies
- update (`up`) - Update packages to latest versions
- dedupe - Deduplicate dependencies
- outdated - Check for outdated packages
- list (`ls`) - List installed packages
- why (`explain`) - Show why a package is installed
- info (`view`, `show`) - View package information from the registry
- link (`ln`) / unlink - Manage local package links
- pm - Forward a command to the package manager

### Maintain

- upgrade - Update `vp` itself to the latest version

These commands map to their corresponding tools. For example, `vp dev --port 3000` runs Vite's dev server and works the same as Vite. `vp test` runs JavaScript tests through the bundled Vitest. The version of all tools can be checked using `vp --version`. This is useful when researching documentation, features, and bugs.

## Common Pitfalls

- **Using the package manager directly:** Do not use pnpm, npm, or Yarn directly. Vite+ can handle all package manager operations.
- **Always use Vite commands to run tools:** Don't attempt to run `vp vitest` or `vp oxlint`. They do not exist. Use `vp test` and `vp lint` instead.
- **Running scripts:** Vite+ built-in commands (`vp dev`, `vp build`, `vp test`, etc.) always run the Vite+ built-in tool, not any `package.json` script of the same name. To run a custom script that shares a name with a built-in command, use `vp run <script>`. For example, if you have a custom `dev` script that runs multiple services concurrently, run it with `vp run dev`, not `vp dev` (which always starts Vite's dev server).
- **Do not install Vitest, Oxlint, Oxfmt, or tsdown directly:** Vite+ wraps these tools. They must not be installed directly. You cannot upgrade these tools by installing their latest versions. Always use Vite+ commands.
- **Use Vite+ wrappers for one-off binaries:** Use `vp dlx` instead of package-manager-specific `dlx`/`npx` commands.
- **Import JavaScript modules from `vite-plus`:** Instead of importing from `vite` or `vitest`, all modules should be imported from the project's `vite-plus` dependency. For example, `import { defineConfig } from 'vite-plus';` or `import { expect, test, vi } from 'vite-plus/test';`. You must not install `vitest` to import test utilities.
- **Type-Aware Linting:** There is no need to install `oxlint-tsgolint`, `vp lint --type-aware` works out of the box.

## CI Integration

For GitHub Actions, consider using [`voidzero-dev/setup-vp`](https://github.com/voidzero-dev/setup-vp) to replace separate `actions/setup-node`, package-manager setup, cache, and install steps with a single action.

```yaml
- uses: voidzero-dev/setup-vp@v1
  with:
    cache: true
- run: vp check
- run: vp test
```

## Review Checklist for Agents

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to validate changes.
<!--VITE PLUS END-->
