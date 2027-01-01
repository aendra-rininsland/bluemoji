import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { onLabelAppended, appendLabel, keypairFromHex } from "./_labeler.ts";
import { purgeLabelChange } from "./_purge-runtime.ts";

const DID = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const ITEM = `at://${DID}/blue.moji.collection.item/blobcat`;
const OTHER = `at://${DID}/blue.moji.collection.item/blobcat2`;
const CID = "bafkreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ORIGIN = "https://moji.blue";

function world() {
  const sql = new Database(":memory:");
  sql.exec(`CREATE TABLE "blue.moji.collection.item" (uri TEXT PRIMARY KEY, did TEXT, name TEXT, formats TEXT, sticker_formats TEXT);
    CREATE TABLE _repos (did TEXT PRIMARY KEY, handle TEXT);`);
  sql
    .prepare(`INSERT INTO "blue.moji.collection.item" VALUES (?,?,?,?,NULL)`)
    .run(ITEM, DID, ":blobcat:", JSON.stringify({ png_128: { ref: { $link: CID } } }));
  sql.prepare(`INSERT INTO _repos VALUES (?, 'alice.test')`).run(DID);
  const query = async (q: string, p: unknown[] = []) =>
    sql.prepare(q.replace(/\$\d+/g, "?")).all(...(p as never[]));
  const urls: string[] = [];
  const p = { enabled: true, enqueue: (u: Iterable<string>) => void urls.push(...u) };
  return { query, urls, p };
}

// purgeLabelChange takes no `neg`: applying and lifting purge the same URLs, because a
// cached "not found" after a lift is as wrong as a cached hit after a takedown.
test("a takedown or its lift purges getItem (DID and handle) and the emoji's image URLs", async () => {
  const w = world();
  await purgeLabelChange(w.query, { uri: ITEM, val: "bluemoji-takedown" }, w.p, ORIGIN);
  assert.ok(
    w.urls.some(
      (u) => u.includes("getItem") && u.includes("name=%3Ablobcat%3A") && u.includes("did%3Aplc"),
    ),
  );
  assert.ok(w.urls.some((u) => u.includes("getItem") && u.includes("repo=alice.test")));
  assert.ok(w.urls.some((u) => u.startsWith(`${ORIGIN}/img/`) && u.includes(CID)));
});

test("an adult label purges getItem but not images", async () => {
  const w = world();
  await purgeLabelChange(w.query, { uri: ITEM, val: "bluemoji-adult" }, w.p, ORIGIN);
  assert.ok(w.urls.some((u) => u.includes("getItem")));
  assert.ok(!w.urls.some((u) => u.includes("/img/")));
});

test("labels that change nothing cached, account labels and disabled purging do nothing", async () => {
  const w = world();
  await purgeLabelChange(w.query, { uri: ITEM, val: "bluemoji-abusive" }, w.p, ORIGIN);
  await purgeLabelChange(w.query, { uri: DID, val: "bluemoji-takedown" }, w.p, ORIGIN);
  await purgeLabelChange(
    w.query,
    { uri: ITEM, val: "bluemoji-takedown" },
    { ...w.p, enabled: false },
    ORIGIN,
  );
  assert.deepEqual(w.urls, []);
});

test("an emoji whose record is gone still has its getItem purged, with no image guesses", async () => {
  const w = world();
  await purgeLabelChange(w.query, { uri: OTHER, val: "bluemoji-takedown" }, w.p, ORIGIN);
  assert.ok(w.urls.some((u) => u.includes("name=%3Ablobcat2%3A")));
  assert.ok(!w.urls.some((u) => u.includes("/img/")));
});

test("appendLabel tells listeners for every label, and survives a failing one", async () => {
  const seen: string[] = [];
  onLabelAppended(() => {
    throw new Error("boom");
  });
  onLabelAppended((l) => void seen.push(`${l.neg ? "-" : "+"}${l.val}`));
  const writes: unknown[][] = [];
  const db = {
    run: async (_q: string, p?: unknown[]) => void writes.push(p ?? []),
    query: async () => [],
  };
  const kp = await keypairFromHex("a".repeat(64));
  const cfg = { did: "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb", signingKeyHex: "a".repeat(64) };
  const realError = console.error;
  console.error = () => {};
  try {
    await appendLabel(db, cfg, kp, { uri: ITEM, val: "bluemoji-takedown" });
    await appendLabel(db, cfg, kp, { uri: ITEM, val: "bluemoji-takedown", neg: true });
  } finally {
    console.error = realError;
  }
  assert.deepEqual(seen, ["+bluemoji-takedown", "-bluemoji-takedown"]);
  assert.equal(writes.length, 2);
});
