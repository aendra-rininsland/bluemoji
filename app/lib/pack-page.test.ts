import assert from "node:assert/strict";
import { appendPage, getPackPage } from "./pack-page.ts";

const pack = "at://did:plc:test/blue.moji.packs.pack/pack";
const cursor = "+/=? &";
const row = (n: number) => ({
  uri: "membership-" + n,
  subject: { uri: "emoji-" + n, did: "did:plc:test", name: ":test:", formats: { png_128: "cid" } },
});
const request: typeof fetch = async (input) => {
  const params = new URL(String(input), "https://moji.blue").searchParams;
  assert.equal(params.get("pack"), pack);
  assert.equal(params.get("limit"), "100");
  if (!params.has("cursor")) {
    return Response.json({ pack, items: Array.from({ length: 100 }, (_, i) => row(i)), cursor });
  }
  assert.equal(params.get("cursor"), cursor);
  return Response.json({ pack, items: [{ ...row(99), uri: "duplicate" }, row(100)] });
};

const first = await getPackPage(request, pack);
assert.ok(first.ok);
assert.equal(first.items.length, 100);
const second = await getPackPage(request, pack, first.cursor);
assert.ok(second.ok);
assert.equal(second.cursor, undefined);
const items = appendPage(first.items, second.items);
assert.equal(items.length, 101);
assert.equal(items[100].imageUrl, "/img/did%3Aplc%3Atest/cid");

const filtered = await getPackPage(async () => Response.json({ pack, items: [], cursor }), pack);
assert.ok(filtered.ok);
assert.equal(filtered.cursor, cursor);
const failed = await getPackPage(async () => new Response(null, { status: 503 }), pack);
assert.deepEqual(failed, { ok: false, status: 503 });
console.log("pack pagination tests passed");
