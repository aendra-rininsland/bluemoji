// A sticker-only item (empty `formats` plus `stickerFormats`, RFC 0003
// amendment) goes through the real indexer path and the AppView's read paths;
// the `kind` filter splits emoji from stickers on all three list queries.
import assert from "node:assert/strict";
import { startTestServer } from "@hatk/hatk/test";
import { insertRecord } from "../node_modules/@hatk/hatk/dist/database/db.js";

const did = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const blob = (cid: string) => ({
  $type: "blob",
  ref: { $link: cid },
  mimeType: "image/png",
  size: 10,
});
const cid = (n: number) => `bafkrei${"a".repeat(51)}${"abcdefg"[n]}`;
const ITEM = "blue.moji.collection.item";
const PACK = "blue.moji.packs.pack";
const PACKITEM = "blue.moji.packs.packitem";
const itemUri = (rkey: string) => `at://${did}/${ITEM}/${rkey}`;
const packUri = `at://${did}/${PACK}/p1`;

const server = await startTestServer();
try {
  await server.db.run(
    `INSERT OR IGNORE INTO _repos (did, status, handle, backfilled_at) VALUES ($1, 'active', 'a.test', 'x')`,
    [did],
  );
  const at = (n: number) => `2027-01-01T00:00:0${n}Z`;
  await insertRecord(ITEM, itemUri("emoji"), "c1", did, {
    name: ":emoji:",
    createdAt: at(1),
    formats: { $type: `${ITEM}#formats_v1`, png_128: blob(cid(0)) },
  });
  await insertRecord(ITEM, itemUri("both"), "c2", did, {
    name: ":both:",
    createdAt: at(2),
    formats: { $type: `${ITEM}#formats_v1`, png_128: blob(cid(1)) },
    stickerFormats: { $type: `${ITEM}#stickerFormats_v0`, png_512: blob(cid(2)) },
  });
  await insertRecord(ITEM, itemUri("sticker"), "c3", did, {
    name: ":sticker:",
    createdAt: at(3),
    formats: { $type: `${ITEM}#formats_v1` },
    stickerFormats: { $type: `${ITEM}#stickerFormats_v0`, png_512: blob(cid(3)) },
  });
  await insertRecord(PACK, packUri, "pc", did, { name: "Pack", createdAt: at(0) });
  for (const [i, rkey] of ["emoji", "both", "sticker"].entries()) {
    await insertRecord(PACKITEM, `at://${did}/${PACKITEM}/pi${i}`, `pic${i}`, did, {
      subject: itemUri(rkey),
      pack: packUri,
      createdAt: at(i),
    });
  }

  // searchItems returns newest first, the others oldest first: compare as sets
  const names = (items: { name?: string; subject?: { name: string } }[]) =>
    items.map((i) => i.name ?? i.subject?.name).sort();
  const get = async (path: string) => {
    const res = await server.fetch(`/xrpc/${path}`);
    return { status: res.status, body: (await res.json()) as any };
  };
  const endpoints = {
    listCollection: (kind = "") => `blue.moji.collection.listCollection?repo=${did}${kind}`,
    searchRepo: (kind = "") => `blue.moji.collection.searchItems?q=:&repo=${did}${kind}`,
    searchNetwork: (kind = "") => `blue.moji.collection.searchItems?q=sticker${kind}`,
    getPack: (kind = "") => `blue.moji.packs.getPack?pack=${encodeURIComponent(packUri)}${kind}`,
  };

  // The sticker-only item is stored and returned with an empty formats
  const one = await get(`blue.moji.collection.getItem?repo=${did}&name=sticker`);
  assert.equal(one.status, 200);
  assert.deepEqual(one.body.item.formats, { $type: `${ITEM}#formats_v1` });
  assert.ok(one.body.item.stickerFormats.png_512);
  console.log("ok - getItem returns a sticker-only item with empty formats");

  // No kind: everything, unchanged
  assert.deepEqual(names((await get(endpoints.listCollection())).body.items), [
    ":both:",
    ":emoji:",
    ":sticker:",
  ]);
  assert.deepEqual(names((await get(endpoints.getPack())).body.items), [
    ":both:",
    ":emoji:",
    ":sticker:",
  ]);
  console.log("ok - without kind every item is returned, as before");

  for (const [label, path] of [
    ["listCollection", endpoints.listCollection],
    ["searchItems (repo)", endpoints.searchRepo],
    ["getPack", endpoints.getPack],
  ] as const) {
    const emoji = await get(path("&kind=emoji"));
    assert.equal(emoji.status, 200, label);
    assert.deepEqual(names(emoji.body.items), [":both:", ":emoji:"], `${label}: kind=emoji`);
    const sticker = await get(path("&kind=sticker"));
    assert.deepEqual(names(sticker.body.items), [":both:", ":sticker:"], `${label}: kind=sticker`);
  }
  console.log("ok - kind splits emoji from stickers; an item with both is in both");

  // Network-wide full-text search filters the page it got back
  const network = await get(endpoints.searchNetwork("&kind=emoji"));
  assert.equal(network.status, 200);
  assert.deepEqual(names(network.body.items), []);
  const networkSticker = await get(endpoints.searchNetwork("&kind=sticker"));
  assert.deepEqual(names(networkSticker.body.items), [":sticker:"]);
  assert.deepEqual(names((await get(endpoints.searchNetwork())).body.items), [":sticker:"]);
  console.log("ok - network search honours kind");

  for (const path of [
    endpoints.listCollection("&kind=sticker"),
    endpoints.searchRepo("&kind=sticker"),
    endpoints.getPack("&kind=sticker"),
  ]) {
    assert.equal((await get(path)).status, 200);
  }
  for (const path of [
    endpoints.listCollection("&kind=stickers"),
    endpoints.searchRepo("&kind=stickers"),
    endpoints.getPack("&kind=stickers"),
  ]) {
    assert.equal((await get(path)).status, 400, path);
  }
  console.log("ok - an unknown kind is a 400, not everything");
} finally {
  await server.close();
}
process.exit(0);
