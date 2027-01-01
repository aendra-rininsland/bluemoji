import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { performAction } from "./_report-actions.ts";
import {
  composeGroup,
  ensureOutbox,
  notifyConfigFromEnv,
  sanitizeReason,
  tick,
  type Db,
  type NotifyConfig,
} from "./_report-notify.ts";
import { signToken, verifyToken } from "./_report-tokens.ts";

const SECRET = "s".repeat(40);
const env = {
  REPORT_NTFY_TOPIC: "mojiblue-reports-x8f2",
  REPORT_ACTION_SECRET: SECRET,
  RAILWAY_PUBLIC_DOMAIN: "moji.blue",
};

function mkDb() {
  const sql = new Database(":memory:");
  sql.exec(`CREATE TABLE _reports (id INTEGER PRIMARY KEY AUTOINCREMENT, subject_uri TEXT, subject_did TEXT, label TEXT, reason TEXT, reported_by TEXT, status TEXT DEFAULT 'open', resolved_by TEXT, resolved_at TEXT, created_at TEXT);
    CREATE TABLE _labels (id INTEGER PRIMARY KEY AUTOINCREMENT, src TEXT, uri TEXT, val TEXT, neg INTEGER DEFAULT 0, cts TEXT, exp TEXT);
    CREATE TABLE _repos (did TEXT PRIMARY KEY, status TEXT)`);
  const db: Db = {
    query: async (q, p = []) => sql.prepare(q.replace(/\$\d+/g, "?")).all(...(p as never[])),
    run: async (q, p = []) => void sql.prepare(q.replace(/\$\d+/g, "?")).run(...(p as never[])),
  };
  const report = (uri: string, by = "did:plc:a", label = "rude", reason = "r") =>
    sql
      .prepare(`INSERT INTO _reports (subject_uri, subject_did, label, reason, reported_by, created_at) VALUES (?,?,?,?,?,'t')`)
      .run(uri, "did:plc:x", label, reason, by).lastInsertRowid as number;
  return { sql, db, report };
}

const ITEM = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/blue.moji.collection.item/smile";
const cfg = (over: Partial<NotifyConfig> = {}): NotifyConfig => ({ ...notifyConfigFromEnv(env)!, ...over });

function fakeNtfy(status = 200) {
  const sent: any[] = [];
  const f = (async (_u: string, init: any) => {
    if (status === 200) sent.push(JSON.parse(init.body));
    return new Response("{}", { status });
  }) as typeof fetch;
  return { sent, f };
}

test("stays off without a topic, a long secret or an https URL", () => {
  assert.ok(notifyConfigFromEnv(env));
  assert.equal(notifyConfigFromEnv({ ...env, REPORT_NTFY_TOPIC: undefined }), null);
  assert.equal(notifyConfigFromEnv({ ...env, REPORT_ACTION_SECRET: "short" }), null);
  assert.equal(notifyConfigFromEnv({ ...env, REPORT_ACTION_BASE_URL: "http://evil.example" }), null);
  assert.equal(notifyConfigFromEnv({ ...env, REPORT_NTFY_SERVER: "http://ntfy.example" }), null);
  assert.equal(notifyConfigFromEnv({ ...env, REPORT_NTFY_SERVER: "https://ntfy.example.com" })!.server, "https://ntfy.example.com");
});

test("tokens: signed, expiring, tamper-proof", () => {
  const { token } = signToken(SECRET, { s: ITEM, a: "dismiss", m: 3, ttlSeconds: 60 }, 0);
  assert.equal(verifyToken(SECRET, token, 1000).ok, true);
  assert.deepEqual(verifyToken(SECRET, token, 61_000), { ok: false, reason: "expired" });
  assert.deepEqual(verifyToken("x".repeat(40), token, 1000), { ok: false, reason: "bad-signature" });
  const [body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), a: "takedown" })).toString("base64url");
  assert.equal(verifyToken(SECRET, `${forged}.${sig}`, 1000).ok, false);
  assert.equal(verifyToken(SECRET, "junk", 1000).ok, false);
});

test("reason text is flattened and defanged", () => {
  const out = sanitizeReason("see https://evil.example/x\u202e now\n\n\tplease " + "a".repeat(300));
  assert.ok(!out.includes("evil"));
  assert.ok(!/[\u202e\n\t]/.test(out));
  assert.ok(out.length <= 140);
});

test("first run skips the backlog; a new report is announced once, with no image or reason by default", async () => {
  const { db, report } = mkDb();
  await ensureOutbox(db);
  report(ITEM);
  const n = fakeNtfy();
  let r = await tick(db, cfg({ labelerOn: true }), n.f, 1_000_000);
  assert.equal(r.sent, 0);
  assert.equal(n.sent.length, 1); // the one-line digest
  report(ITEM, "did:plc:b", "sexual", "SECRET REASON");
  r = await tick(db, cfg({ labelerOn: true }), n.f, 1_001_000);
  assert.equal(r.sent, 1);
  const msg = n.sent[1];
  assert.ok(!JSON.stringify(msg).includes("SECRET REASON"));
  assert.ok(!JSON.stringify(msg).includes("http://") && !msg.attach);
  assert.equal(msg.actions.length, 3);
  r = await tick(db, cfg(), n.f, 1_002_000);
  assert.equal(r.sent, 0);
});

test("a failed send keeps the report and retries with backoff", async () => {
  const { db, report } = mkDb();
  await ensureOutbox(db);
  await tick(db, cfg(), fakeNtfy().f, 0);
  report(ITEM);
  const bad = fakeNtfy(500);
  assert.equal((await tick(db, cfg(), bad.f, 10_000)).failed, 1);
  assert.equal((await tick(db, cfg(), bad.f, 11_000)).failed, 0); // still backing off
  const good = fakeNtfy();
  assert.equal((await tick(db, cfg(), good.f, 100_000)).sent, 1);
});

test("a flood is capped per hour, with one digest", async () => {
  const { db, report } = mkDb();
  await ensureOutbox(db);
  await tick(db, cfg(), fakeNtfy().f, 0);
  for (let i = 0; i < 10; i++) report(`at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/blue.moji.collection.item/e${i}`);
  const n = fakeNtfy();
  const c = cfg({ maxPerHour: 4 });
  const r = await tick(db, c, n.f, 5_000_000);
  assert.equal(r.sent, 4);
  assert.equal(r.held, 6);
  assert.equal(r.digest, true);
  assert.equal((await tick(db, c, n.f, 5_001_000)).digest, false);
});

test("actions: single use, bounded to reports that existed, dismiss resolves", async () => {
  const { db, report, sql } = mkDb();
  await ensureOutbox(db);
  const a = report(ITEM);
  const { token } = signToken(SECRET, { s: ITEM, a: "dismiss", m: a, ttlSeconds: 60 });
  const later = report(ITEM); // filed after the notification
  const n = fakeNtfy();
  const fx = { labelTakedown: async () => assert.fail("no takedown") };
  const first = await performAction(db, cfg(), token, fx, n.f);
  assert.equal(first.status, "applied");
  assert.equal((await performAction(db, cfg(), token, fx, n.f)).status, "already-handled");
  const st = (id: number) => (sql.prepare(`SELECT status FROM _reports WHERE id=?`).get(id) as any).status;
  assert.equal(st(a), "dismissed");
  assert.equal(st(later), "open");
});

test("takedown needs a second press, and only where it's supported", async () => {
  const { db, report, sql } = mkDb();
  await ensureOutbox(db);
  const c = cfg({ labelerOn: true });
  const id = report(ITEM);
  const n = fakeNtfy();
  const labelled: string[] = [];
  const fx = { labelTakedown: async (u: string) => void labelled.push(u) };
  const ask = signToken(SECRET, { s: ITEM, a: "takedown-ask", m: id, ttlSeconds: 60 }).token;
  assert.equal((await performAction(db, c, ask, fx, n.f)).status, "confirmation-sent");
  assert.deepEqual(labelled, []);
  const confirm = n.sent[0].actions[0];
  const tk = JSON.parse(confirm.body).token;
  assert.equal((await performAction(db, c, tk, fx, n.f)).status, "applied");
  assert.deepEqual(labelled, [ITEM]);
  assert.equal((sql.prepare(`SELECT status FROM _reports WHERE id=?`).get(id) as any).status, "resolved");
  // pack subjects have no takedown
  const PACK = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/blue.moji.packs.pack/p";
  const pid = report(PACK);
  assert.equal(composeGroup(c, { subjectUri: PACK, reportIds: [pid], labels: ["rude"], reporters: 1, reasons: [] }).actions!.length, 2);
  const bad = signToken(SECRET, { s: PACK, a: "takedown", m: pid, ttlSeconds: 60 }).token;
  assert.equal((await performAction(db, c, bad, fx, n.f)).status, "rejected");
});

test("account takedown sets repo status", async () => {
  const { db, report, sql } = mkDb();
  await ensureOutbox(db);
  const did = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
  const id = report(did);
  const t = signToken(SECRET, { s: did, a: "takedown", m: id, ttlSeconds: 60 }).token;
  const n = fakeNtfy();
  assert.equal((await performAction(db, cfg(), t, { labelTakedown: async () => {} }, n.f)).status, "applied");
  assert.equal((sql.prepare(`SELECT status FROM _repos WHERE did=?`).get(did) as any).status, "takendown");
});
