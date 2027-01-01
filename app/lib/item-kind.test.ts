import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  hasInlineRendition,
  hasStickerRendition,
  kindSql,
  matchesKind,
  parseKind,
} from "./item-kind.ts";

const blob = { $type: "blob", ref: { $link: "bafk" }, mimeType: "image/png", size: 1 };
const FMT = "blue.moji.collection.item#formats_v1";
const STK = "blue.moji.collection.item#stickerFormats_v0";
const emoji = { formats: { $type: FMT, png_128: blob } };
const both = {
  formats: { $type: FMT, png_128: blob },
  stickerFormats: { $type: STK, png_512: blob },
};
const stickerOnly = { formats: { $type: FMT }, stickerFormats: { $type: STK, png_512: blob } };
const originalOnly = { formats: { $type: FMT, original: blob } };
const nothing = { formats: { $type: FMT } };

// hatk returns absent union keys as null
const nulled = { formats: { png_128: null, webp_128: null }, stickerFormats: { png_512: blob } };

for (const [label, item, inline, sticker] of [
  ["emoji", emoji, true, false],
  ["both", both, true, true],
  ["sticker only", stickerOnly, false, true],
  ["original is not a rendition", originalOnly, false, false],
  ["empty", nothing, false, false],
  ["null slots", nulled, false, true],
] as const) {
  assert.equal(hasInlineRendition(item.formats), inline, `${label}: inline`);
  assert.equal(hasStickerRendition((item as any).stickerFormats), sticker, `${label}: sticker`);
  assert.equal(matchesKind(item, "emoji"), inline, `${label}: kind=emoji`);
  assert.equal(matchesKind(item, "sticker"), sticker, `${label}: kind=sticker`);
  assert.equal(matchesKind(item, undefined), true, `${label}: no kind keeps everything`);
}
console.log("ok - kinds follow the renditions");

assert.equal(parseKind(undefined), undefined);
assert.equal(parseKind(""), undefined);
assert.equal(parseKind("emoji"), "emoji");
assert.equal(parseKind("sticker"), "sticker");
assert.throws(() => parseKind("stickers"));
console.log("ok - kind parameter");

// The SQL filter must agree with the JS one on rows shaped like the indexer stores them
const db = new DatabaseSync(":memory:");
db.exec("CREATE TABLE item (name TEXT, formats TEXT NOT NULL, sticker_formats TEXT)");
const rows: [string, any][] = [
  ["emoji", emoji],
  ["both", both],
  ["stickerOnly", stickerOnly],
  ["originalOnly", originalOnly],
  ["nothing", nothing],
  [
    "nulled",
    { formats: { $type: FMT, png_128: null }, stickerFormats: { $type: STK, png_512: blob } },
  ],
];
for (const [name, item] of rows) {
  db.prepare("INSERT INTO item VALUES (?, ?, ?)").run(
    name,
    JSON.stringify(item.formats),
    item.stickerFormats ? JSON.stringify(item.stickerFormats) : null,
  );
}
for (const kind of ["emoji", "sticker"] as const) {
  const sql = db.prepare(`SELECT name FROM item WHERE 1=1 ${kindSql(kind)} ORDER BY rowid`).all();
  const expected = rows.filter(([, item]) => matchesKind(item, kind)).map(([name]) => name);
  assert.deepEqual(
    sql.map((r: any) => r.name),
    expected,
    `SQL kind=${kind}`,
  );
}
assert.equal(kindSql(undefined), "");
console.log("ok - SQL filter matches the JS filter");
