// blue.moji.feed.reaction#customEmoji is meant to be a member of another lexicon's open
// union of reaction values (community.lexicon.interaction.reaction). Check it validates
// there, rejects malformed references, and that the existing reaction record is unaffected.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { validateRecord } from "@bigmoves/lexicon";

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".json") ? [p] : [];
  });
const lexicons: any[] = walk("lexicons").map((f) => JSON.parse(readFileSync(f, "utf8")));

// A stand-in for a shared reaction record: an OPEN union of values, one known member
lexicons.push({
  lexicon: 1,
  id: "test.shared.reaction",
  defs: {
    main: {
      type: "record",
      key: "tid",
      record: {
        type: "object",
        required: ["createdAt", "subject", "value"],
        properties: {
          createdAt: { type: "string", format: "datetime" },
          subject: { type: "string", format: "at-uri" },
          value: { type: "union", refs: ["blue.moji.feed.reaction#customEmoji"] },
        },
      },
    },
  },
});

const ITEM = "at://did:plc:abcdefghijklmnopqrstuvwx/blue.moji.collection.item/blobcat";
const CID = "bafyreidq6wnal63g3fupex6enagy5k6d65sogygattfhrynwin53ylirsm";
const make = (value: Record<string, unknown>) => ({
  $type: "test.shared.reaction",
  createdAt: "2026-12-20T00:00:00.000Z",
  subject: "at://did:plc:zyxwvutsrqponmlkjihgfedc/app.bsky.feed.post/3kabc",
  value: { $type: "blue.moji.feed.reaction#customEmoji", ...value },
});
const check = (rec: unknown, nsid = "test.shared.reaction") => validateRecord(lexicons, nsid, rec);

assert.equal(
  check(make({ uri: ITEM, name: ":blobcat:" })),
  null,
  "a reference with just uri and name",
);
assert.equal(
  check(make({ uri: ITEM, cid: CID, name: ":blobcat:" })),
  null,
  "with the optional cid",
);
console.log("ok - a custom emoji reference validates as a member of an open union");

assert.ok(check(make({ name: ":blobcat:" })), "uri is required");
assert.ok(check(make({ uri: ITEM })), "name is required (it is the fallback text)");
assert.ok(
  check(make({ uri: "https://example.com/blobcat", name: ":blobcat:" })),
  "uri must be an at-uri",
);
assert.ok(check(make({ uri: ITEM, cid: "not-a-cid", name: ":blobcat:" })), "cid must be a cid");
assert.ok(check(make({ uri: ITEM, name: ":" + "a".repeat(400) + ":" })), "name is length-limited");
console.log("ok - malformed references are rejected");

// Rendering data is deliberately not part of the type: extra keys are not declared by it
const props = Object.keys(
  lexicons.find((l) => l.id === "blue.moji.feed.reaction").defs.customEmoji.properties,
);
assert.deepEqual(props.sort(), ["cid", "name", "uri"], "no formats, alt or adultOnly");
console.log("ok - the type carries no rendering data");

// The existing reaction record, with its emojiRef, is untouched
const existing = {
  $type: "blue.moji.feed.reaction",
  subject: "at://did:plc:zyxwvutsrqponmlkjihgfedc/app.bsky.feed.post/3kabc",
  emoji: {
    uri: ITEM,
    name: ":blobcat:",
    formats: {
      $type: "blue.moji.richtext.facet#formats_v1",
      png_128: "bafkreihczxqpp7mth45q4eg4gyzewb3epdfqrr3elhabrq4ujzsuyb4aqa",
    },
  },
  createdAt: "2026-12-20T00:00:00.000Z",
};
assert.equal(check(existing, "blue.moji.feed.reaction"), null);
console.log("ok - blue.moji.feed.reaction records are unaffected");
console.log("reaction lexicon tests passed");
