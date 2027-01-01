- Start Date: 2026-12-14
- RFC PR:
- Bluemoji Issue:

# Summary

Let the author of a post (or any other record that can be reacted to) decide who
may react to it, and with which emoji, by publishing a small **reaction gate**
record in their own repo, in the way Bluesky's `threadgate` lets them decide who
may reply.

**Status: draft for discussion.** Nothing here is implemented in this
repository. An experimental version of the lexicon exists in another AppView
(see "Prior art"); this RFC proposes making it a Bluemoji standard.

# Basic example

A post `at://did:plc:author/app.bsky.feed.post/3kabc` that only accepts
reactions from accounts the author follows, using emoji from people the author
follows, and refuses adult emoji and one specific emoji:

```json
{
  "$type": "blue.moji.feed.reactgate",
  "target": "at://did:plc:author/app.bsky.feed.post/3kabc",
  "acceptReactionsFrom": [{ "$type": "blue.moji.feed.reactgate#following" }],
  "acceptEmojiFrom": [{ "$type": "blue.moji.feed.reactgate#following" }],
  "acceptAdult": false,
  "hidden": ["at://did:plc:someone/blue.moji.collection.item/offensivecat"],
  "createdAt": "2026-12-14T00:00:00.000Z"
}
```

It is stored in the author's repo under the record key
`app.bsky.feed.post_3kabc` (the target's collection, an underscore, and its
record key).

# Motivation

RFC 0004 lets anyone react to anything with any emoji. That is the right default,
but it gives the author of a post no say. Three situations come up:

1. **Pile-ons.** A post by someone who is being targeted collects reactions from
   accounts they have never interacted with. Blocking each one (RFC 0008) is
   reactive and one at a time.
2. **Unwanted emoji.** A reaction can be made with an emoji the author finds
   offensive, or that is adult-flagged, and it appears on their post.
3. **Keeping it to their circle.** Some people want reactions only from the people
   they follow, or only from followers, the way they can already limit replies.

Blocks (RFC 0008) cover "I do not want this account's content". They do not cover
"here is the policy for this one post". Bluesky solved the same shape of problem
for replies with a record in the author's repo, so any client or AppView can
read the author's choice. Reactions deserve the same.

Constraints:

- **The author's repo is the authority.** The record is public and portable, so
  more than one AppView can honour it.
- **It cannot be enforced by the PDS.** A reaction is a record in the _reactor's_
  repo, which the reactor's PDS accepts. Only AppViews decide what is shown and
  counted. A gate is a request that AppViews honour, exactly as with
  `threadgate`.
- **We must not index the follow graph.** Evaluating "does the reactor follow the
  author" must be a lookup, for the same reason as in RFC 0008 (CLAUDE.md
  gotcha #1).
- **Reaction counts are precomputed**, so rules are applied once, at ingest.

# Detailed design

## The record

`blue.moji.feed.reactgate`, one record per gated target, in the repo of the
target's owner.

| Field                 | Type                        | Meaning                                                                                                             |
| --------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `target`              | `at-uri`, required          | The record the gate applies to.                                                                                     |
| `acceptReactionsFrom` | array of union, max 2       | Who may react. Unset means everyone. An empty array means nobody (including the author). Rules combine with **OR**. |
| `acceptEmojiFrom`     | array of union, max 2       | Whose emoji may be used. Same semantics.                                                                            |
| `acceptAdult`         | boolean, default `true`     | Whether emoji flagged adult-only may be used.                                                                       |
| `hidden`              | array of `at-uri`, 1 to 100 | `blue.moji.collection.item` URIs that are never accepted, and are hidden if already accepted.                       |
| `createdAt`           | `datetime`                  | When the gate was written.                                                                                          |

The rule objects are `#follower` (the reactor, or emoji owner, follows the
author) and `#following` (the author follows them). Both **include the author**.
The union is open, so later rules (mutual, a list, mentioned accounts, as
`threadgate` has) can be added without a new version.

## Record key and ownership

The record key is `{collection}_{rkey}` of the target, for example
`app.bsky.feed.post_3kabc`. NSIDs cannot contain an underscore, so splitting at
the first underscore is unambiguous even though record keys may contain one.
`target` MUST agree with the record key.

**The gate MUST be in the same repository as its target.** That is, the DID in
`target` must equal the DID of the repo holding the gate. An AppView MUST ignore
any gate that is not, or whose `target` does not match its record key.
Otherwise anyone could publish a gate for someone else's post. (Bluesky's
`threadgate` states this rule; the experimental version of this lexicon did not.)
An ignored gate means no gate: the reaction rules in RFC 0004 apply.

## Evaluating a reaction

When an AppView indexes a reaction to a gated target it drops the reaction from
all counts and lists unless **all** of the following hold:

1. **Blocks** (RFC 0008): no block relation rules it out. A gate never overrides a block.
2. **Who may react:** if `acceptReactionsFrom` is set, the reactor matches one of
   its rules, relative to the author.
3. **Whose emoji:** if `acceptEmojiFrom` is set, the emoji's **owner** (the DID in
   the emoji's AT-URI) matches one of its rules, relative to the author.
4. **Adult:** if `acceptAdult` is `false`, the emoji is not adult-only. The flag
   comes from the **verified item** (as RFC 0001's self-attestation amendment
   requires), never from the reaction, and includes an AppView-forced flag such as
   a moderation label (RFC 0007).
5. **Hidden:** the emoji's item URI is not in `hidden`.

A taken-down emoji (RFC 0007) is never shown, whatever the gate says.

## Timing

- **`hidden` MUST apply retroactively:** if the author adds an emoji to it, existing
  reactions with that emoji are hidden, and removing it restores them.
- **Relationship rules (`acceptReactionsFrom`, `acceptEmojiFrom`) MAY apply only to
  reactions indexed after the gate was written.** Re-evaluating every reaction
  whenever a follow changes would be expensive, and RFC 0008 already treats
  relationship data as eventually consistent.
- **`acceptAdult`** SHOULD apply to existing reactions too, since the flag is
  already known from the item. This is an open question below.
- Deleting the gate removes all of its effects. Editing it applies the new rules
  by the same timing.
- Gated reactions produce no notifications.

## Relationship lookup

"Reactor follows author" and "author follows reactor" are answered by a lookup
against Bluesky's AppView with a bounded cache, not by indexing follows (the same
mechanism as RFC 0008). A failed lookup MUST NOT drop the reaction on the
strength of a relationship rule; the AppView records it and may re-check. The
author's own reactions always satisfy `#follower` and `#following`.

## Matching `hidden` entries

`hidden` lists item URIs. A copy of an emoji (`copyOf`) is a different item with
a different URI, so a URI list alone is easy to sidestep. An AppView SHOULD also
treat an emoji as hidden if any item in its verified `copyOf` chain is listed, or
if its inline rendition blobs have the same CIDs as a listed item's. This is best
effort: a copier can leave `copyOf` unset and re-encode the image. It reduces
casual evasion and does not stop a determined one.

## Namespace and migration

An experimental form of this lexicon exists as `work.on-t.bluntmoji.reactgate`.
This RFC proposes the name `blue.moji.feed.reactgate`, with the changes above (the
same-repo rule, `createdAt`, and the matching guidance for `hidden`). During a
transition an AppView MAY read both NSIDs and treat the experimental one as an
alias, with the Bluemoji one taking precedence if both exist for a target.

# Drawbacks

- **Advisory only.** Reactions remain in reactors' repos. A client that ignores
  gates will show them, and so will any AppView that does not implement this.
- **Cost.** A relationship lookup per new reaction on a gated post, plus a record
  to index per gate. Both are small, but the lookup needs caching and a failure
  path (see "Relationship lookup").
- **Inconsistency between AppViews** where they treat timing differently. The RFC
  allows prospective-only relationship rules, so counts can differ slightly.
- **Effort for authors.** Per-post gates are laborious. An account-wide default
  would help (see the questions below).
- **Copying sidesteps `hidden`**, partly mitigated as described.
- **The gate is public.** It shows which emoji an author dislikes.

# Alternatives

- **Do nothing and rely on blocks (RFC 0008).** Blocks are personal and reactive,
  and do not let someone say "only my follows may react to this".
- **Use `app.bsky.feed.threadgate`.** It is about replies, and not ours to extend
  or index.
- **Keep gates private to each AppView.** Easier, but the author's choice would
  not travel and could differ between apps.
- **Use moderation labels (RFC 0007).** Labels are global decisions by a labeler,
  not a post author's policy.
- **Per-emoji owner controls** (the emoji owner limits who may use it). A
  different axis, discussed as a possible follow-up in RFC 0008.

# Adoption strategy

1. **Agree the NSID and fields** with the author of the experimental lexicon,
   including the changes above, then publish the lexicon under `blue.moji` (see the
   publishing steps used for the other Bluemoji lexicons).
2. **moji.blue AppView:** add the collection to the indexed set (it is low
   volume), index gates, and add the evaluator described above, sharing the
   relationship lookup with RFC 0008.
3. **Composer UI:** a "who can react" control on posts, written as the gate record.
4. **Document it** in RENDERING.md and IMPLEMENTATION_GUIDE.md for other AppViews.

No existing record or API changes. Posts without a gate behave exactly as before.

# How we teach this

"Like reply controls, you can limit who reacts to a post and with which emoji.
Leave it open and anyone can. It only works in apps that honour it." The
reference text is the table above plus the evaluation list.

# Prior art

- **`app.bsky.feed.threadgate`** (vendored in this repo): a record in the author's
  repo whose key matches the post, with an `allow` list of rules (mentioned,
  followers, following, list) where unset means anyone and empty means no one, and
  a list of hidden replies. This design copies those conventions.
- **An experimental implementation** of a reaction gate in another Bluemoji AppView,
  under `work.on-t.bluntmoji.reactgate`, which this RFC builds on.

# Unresolved questions

- Should **`acceptAdult`** apply retroactively, since the flag is cheap to
  re-evaluate, or follow the other relationship rules?
- Which **other rules** do we want at the start: mutual follows, a list, only
  accounts mentioned in the post?
- An **account-wide default** gate (for example under a fixed record key) that a
  per-post gate overrides?
- Should a gate also be able to limit **stickers** and **inline emoji in replies**,
  or stay about reactions?
- How should the **notification** side behave for gated reactions: never emitted,
  or emitted and hidden on read?
- Is `blue.moji.feed.reactgate` the right namespace, and will the author of the
  experimental lexicon move to it?
