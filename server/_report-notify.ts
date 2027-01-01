// Underscore prefix keeps this module out of the server/ scanner.
//
// Phone notifications for moderation reports, delivered through ntfy. hatk
// stores reports in `_reports` and has no hook when one arrives, so this polls
// (as _takedown-watch.ts does). The report is already safe in `_reports`; the
// outbox below only remembers what has been announced, so a failed or
// rate-limited notification never loses one, it is retried or folded later.
//
// What leaves the server: the report category (our own fixed label names), a
// count, the subject's AT-URI or DID, and the subject kind. NEVER emoji images
// (reports are often about adult or abusive images). The reporter's free-text
// reason is untrusted and is left out unless REPORT_NOTIFY_INCLUDE_REASON=1,
// and even then it is stripped, defanged and cut short.
import { signToken, type ReportAction } from "./_report-tokens.ts";

export type Db = {
  query: (sql: string, params?: unknown[]) => Promise<unknown[]>;
  run: (sql: string, params?: unknown[]) => Promise<void>;
};

export interface NotifyConfig {
  /** ntfy server, no trailing slash. Self-hosted or https://ntfy.sh. */
  server: string;
  topic: string;
  /** ntfy access token (`tk_...`) for a protected topic. */
  accessToken?: string;
  /** HMAC key for action tokens. */
  secret: string;
  /** Public origin of this AppView, where the action buttons call back. */
  baseUrl: string;
  includeReason: boolean;
  maxPerHour: number;
  /** Min seconds between notifications about the same subject. */
  subjectCooldown: number;
  actionTtl: number;
  confirmTtl: number;
  labelerOn: boolean;
}

const SECRET_MIN = 32;

/** Null (feature off) unless a topic, a strong secret and a public URL are all set. */
export function notifyConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): NotifyConfig | null {
  const topic = env.REPORT_NTFY_TOPIC?.trim();
  const secret = env.REPORT_ACTION_SECRET?.trim();
  const domain = env.RAILWAY_PUBLIC_DOMAIN?.trim();
  const baseUrl = (
    env.REPORT_ACTION_BASE_URL?.trim() || (domain ? `https://${domain}` : "")
  ).replace(/\/+$/, "");
  // On a public ntfy server the topic name is the only secret, so refuse a short one
  if (!topic || !/^[A-Za-z0-9_-]{16,64}$/.test(topic)) return null;
  if (!secret || secret.length < SECRET_MIN) return null;
  // Buttons call this origin from the phone, so it has to be https (or local, for tests)
  if (
    !/^https:\/\/[^/\s]+$/.test(baseUrl) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(baseUrl)
  )
    return null;
  const server = (env.REPORT_NTFY_SERVER?.trim() || "https://ntfy.sh").replace(/\/+$/, "");
  if (
    !/^https:\/\/[^/\s]+(\/[^\s]*)?$/.test(server) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(server)
  )
    return null;
  const num = (v: string | undefined, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : d;
  };
  return {
    server,
    topic,
    accessToken: env.REPORT_NTFY_TOKEN?.trim() || undefined,
    secret,
    baseUrl,
    includeReason: env.REPORT_NOTIFY_INCLUDE_REASON === "1",
    maxPerHour: num(env.REPORT_NOTIFY_MAX_PER_HOUR, 6),
    subjectCooldown: num(env.REPORT_NOTIFY_SUBJECT_COOLDOWN, 6 * 3600),
    actionTtl: num(env.REPORT_ACTION_TTL, 24 * 3600),
    confirmTtl: num(env.REPORT_CONFIRM_TTL, 600),
    labelerOn: Boolean(env.LABELER_DID?.trim() && env.LABELER_SIGNING_KEY?.trim()),
  };
}

// ---------- untrusted text ----------

/** One line of plain text safe to put in a notification: no controls, bidi marks or live links. */
export function sanitizeReason(text: string, max = 140): string {
  const flat = text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
    .replace(/\b(?:https?|ftp):\/\/\S+/gi, "[link]")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export type SubjectKind = "emoji" | "pack" | "account" | "post" | "other";

export function subjectKind(uri: string): SubjectKind {
  if (uri.startsWith("did:")) return "account";
  if (uri.includes("/blue.moji.collection.item/")) return "emoji";
  if (uri.includes("/blue.moji.packs.pack/")) return "pack";
  if (uri.includes("/app.bsky.feed.post/")) return "post";
  return "other";
}

/** Takedown is offered only where this AppView has a real mechanism for it. */
export function takedownAvailable(uri: string, labelerOn: boolean): boolean {
  const k = subjectKind(uri);
  return k === "account" || (k === "emoji" && labelerOn);
}

// ---------- outbox ----------

export async function ensureOutbox(db: Db) {
  await db.run(`
    CREATE TABLE IF NOT EXISTS report_notify (
      report_id INTEGER PRIMARY KEY,
      subject_uri TEXT NOT NULL,
      state TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_at INTEGER NOT NULL DEFAULT 0,
      sent_at INTEGER
    )
  `);
  await db.run(`CREATE INDEX IF NOT EXISTS idx_report_notify_state ON report_notify(state)`);
  await db.run(`
    CREATE TABLE IF NOT EXISTS report_notify_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);
  // What each phone action changed, so it can be put back
  await db.run(`
    CREATE TABLE IF NOT EXISTS report_action_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_uri TEXT NOT NULL,
      action TEXT NOT NULL,
      report_ids TEXT NOT NULL,
      report_status TEXT NOT NULL,
      prior_repo_status TEXT,
      label_val TEXT,
      emoji_label INTEGER NOT NULL DEFAULT 0,
      done_at INTEGER NOT NULL,
      undone_at INTEGER
    )
  `);
  await db.run(`
    CREATE TABLE IF NOT EXISTS report_action_used (
      nonce TEXT PRIMARY KEY,
      used_at INTEGER NOT NULL
    )
  `);
}

async function getMeta(db: Db, key: string): Promise<string | undefined> {
  const rows = (await db.query(`SELECT value FROM report_notify_meta WHERE key = $1`, [key])) as {
    value: string;
  }[];
  return rows[0]?.value;
}

async function setMeta(db: Db, key: string, value: string) {
  await db.run(
    `INSERT INTO report_notify_meta (key, value) VALUES ($1, $2)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

/**
 * Register open reports we haven't seen. The first run records what is already
 * open as `skipped` (no flood on switching on) and returns how many, for one
 * digest line.
 */
export async function enqueueNew(db: Db): Promise<{ backlog: number }> {
  const first = (await getMeta(db, "baseline")) === undefined;
  await db.run(
    `INSERT INTO report_notify (report_id, subject_uri, state, next_at)
     SELECT r.id, r.subject_uri, $1, 0 FROM _reports r
     WHERE r.status = 'open' AND NOT EXISTS (SELECT 1 FROM report_notify n WHERE n.report_id = r.id)`,
    [first ? "skipped" : "pending"],
  );
  let backlog = 0;
  if (first) {
    const rows = (await db.query(`SELECT COUNT(*) AS c FROM report_notify`)) as { c: number }[];
    backlog = Number(rows[0]?.c ?? 0);
    await setMeta(db, "baseline", String(Date.now()));
  }
  return { backlog };
}

export interface Group {
  subjectUri: string;
  reportIds: number[];
  labels: string[];
  reporters: number;
  reasons: string[];
}

interface PendingRow {
  id: number;
  subject_uri: string;
  label: string;
  reason: string | null;
  reported_by: string;
}

/** Pending reports that are due and still open, grouped per subject, oldest subject first. */
export async function dueGroups(db: Db, cfg: NotifyConfig, nowSec: number): Promise<Group[]> {
  const rows = (await db.query(
    `SELECT r.id, r.subject_uri, r.label, r.reason, r.reported_by
     FROM report_notify n JOIN _reports r ON r.id = n.report_id
     WHERE n.state = 'pending' AND n.next_at <= $1 AND r.status = 'open'
     ORDER BY r.id`,
    [nowSec],
  )) as PendingRow[];

  // Reports someone already settled in the web UI need no announcement
  await db.run(
    `UPDATE report_notify SET state = 'skipped'
     WHERE state = 'pending' AND NOT EXISTS (SELECT 1 FROM _reports r WHERE r.id = report_id AND r.status = 'open')`,
  );

  const bySubject = new Map<string, PendingRow[]>();
  for (const r of rows) {
    const list = bySubject.get(r.subject_uri) ?? [];
    list.push(r);
    bySubject.set(r.subject_uri, list);
  }
  const groups: Group[] = [];
  for (const [subjectUri, list] of bySubject) {
    const last = (await db.query(
      `SELECT MAX(sent_at) AS t FROM report_notify WHERE subject_uri = $1 AND state = 'sent'`,
      [subjectUri],
    )) as { t: number | null }[];
    const t = last[0]?.t;
    if (t && nowSec - Number(t) < cfg.subjectCooldown) continue; // folded into a later message
    groups.push({
      subjectUri,
      reportIds: list.map((r) => r.id),
      labels: [...new Set(list.map((r) => r.label))],
      reporters: new Set(list.map((r) => r.reported_by)).size,
      reasons: list.map((r) => r.reason ?? "").filter(Boolean),
    });
  }
  return groups;
}

// ---------- the message ----------

export interface NtfyMessage {
  topic: string;
  title: string;
  message: string;
  priority: number;
  tags: string[];
  actions?: NtfyAction[];
}

export interface NtfyAction {
  action: "http";
  label: string;
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
  clear: boolean;
}

function button(cfg: NotifyConfig, label: string, token: string): NtfyAction {
  return {
    action: "http",
    label,
    url: `${cfg.baseUrl}/xrpc/blue.moji.moderation.actOnReport`,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
    clear: true,
  };
}

/** The per-subject notification with its action buttons (ntfy allows three). */
export function composeGroup(cfg: NotifyConfig, g: Group, nowMs: number = Date.now()): NtfyMessage {
  const kind = subjectKind(g.subjectUri);
  const m = Math.max(...g.reportIds);
  const token = (a: ReportAction, ttlSeconds: number) =>
    signToken(cfg.secret, { s: g.subjectUri, a, m, ttlSeconds }, nowMs).token;

  const actions: NtfyAction[] = [
    button(cfg, "Dismiss", token("dismiss", cfg.actionTtl)),
    button(cfg, "Mark violation", token("label", cfg.actionTtl)),
  ];
  if (takedownAvailable(g.subjectUri, cfg.labelerOn)) {
    actions.push(button(cfg, "Take down…", token("takedown-ask", cfg.actionTtl)));
  }

  const n = g.reportIds.length;
  const lines = [
    `${kind}: ${g.subjectUri}`,
    `Reported for: ${g.labels.join(", ")}`,
    `${n} report${n === 1 ? "" : "s"} from ${g.reporters} account${g.reporters === 1 ? "" : "s"}`,
  ];
  if (cfg.includeReason && g.reasons.length) {
    lines.push(`A reporter wrote: "${sanitizeReason(g.reasons[0])}"`);
  }
  return {
    topic: cfg.topic,
    title: `moji.blue report: ${kind}`,
    message: lines.join("\n"),
    priority: n >= 3 ? 4 : 3,
    tags: ["rotating_light"],
    actions,
  };
}

export function composeConfirm(
  cfg: NotifyConfig,
  subjectUri: string,
  maxReport: number,
  nowMs = Date.now(),
): NtfyMessage {
  const kind = subjectKind(subjectUri);
  const { token } = signToken(
    cfg.secret,
    { s: subjectUri, a: "takedown", m: maxReport, ttlSeconds: cfg.confirmTtl },
    nowMs,
  );
  return {
    topic: cfg.topic,
    title: `Confirm takedown of ${kind}?`,
    message: `${subjectUri}\nThis hides it everywhere on moji.blue. Expires in ${Math.round(cfg.confirmTtl / 60)} minutes.`,
    priority: 4,
    tags: ["warning"],
    actions: [button(cfg, "Confirm takedown", token)],
  };
}

/** The receipt for every action taken, with an Undo button when the action can be reversed. */
export function composeResult(cfg: NotifyConfig, text: string, undoToken?: string): NtfyMessage {
  return {
    topic: cfg.topic,
    title: "moji.blue moderation",
    message: text,
    priority: undoToken ? 3 : 2,
    tags: ["white_check_mark"],
    actions: undoToken ? [button(cfg, "Undo", undoToken)] : undefined,
  };
}

export function composeDigest(cfg: NotifyConfig, text: string): NtfyMessage {
  return {
    topic: cfg.topic,
    title: "moji.blue reports",
    message: text,
    priority: 3,
    tags: ["inbox_tray"],
  };
}

// ---------- delivery ----------

export type Fetch = typeof fetch;

/** Publish one message to ntfy. Throws on any non-2xx so the caller retries. */
export async function publish(
  cfg: NotifyConfig,
  msg: NtfyMessage,
  f: Fetch = fetch,
): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.accessToken) headers.Authorization = `Bearer ${cfg.accessToken}`;
  const res = await f(cfg.server, {
    method: "POST",
    headers,
    body: JSON.stringify(msg),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`ntfy responded ${res.status}`);
}

const BACKOFF_MAX = 3600;

async function markSent(db: Db, ids: number[], nowSec: number) {
  for (const id of ids) {
    await db.run(`UPDATE report_notify SET state = 'sent', sent_at = $1 WHERE report_id = $2`, [
      nowSec,
      id,
    ]);
  }
}

async function markFailed(db: Db, ids: number[], nowSec: number) {
  for (const id of ids) {
    await db.run(
      `UPDATE report_notify SET attempts = attempts + 1,
         next_at = $1 + MIN($2, 30 * (1 << MIN(attempts, 7)))
       WHERE report_id = $3`,
      [nowSec, BACKOFF_MAX, id],
    );
  }
}

/** Notifications sent in the last hour (individual messages, one per subject group). */
async function sentLastHour(db: Db, nowSec: number): Promise<number> {
  const rows = (await db.query(
    `SELECT COUNT(DISTINCT subject_uri || ':' || sent_at) AS c FROM report_notify WHERE state = 'sent' AND sent_at > $1`,
    [nowSec - 3600],
  )) as { c: number }[];
  return Number(rows[0]?.c ?? 0);
}

export interface TickResult {
  sent: number;
  failed: number;
  held: number;
  digest: boolean;
}

/** One pass: announce what is due, within the hourly cap. Safe to call repeatedly. */
export async function tick(
  db: Db,
  cfg: NotifyConfig,
  f: Fetch = fetch,
  nowMs: number = Date.now(),
): Promise<TickResult> {
  const nowSec = Math.floor(nowMs / 1000);
  const result: TickResult = { sent: 0, failed: 0, held: 0, digest: false };

  const { backlog } = await enqueueNew(db);
  if (backlog > 0) {
    await publish(
      cfg,
      composeDigest(
        cfg,
        `Report notifications are on. ${backlog} report${backlog === 1 ? " was" : "s were"} already open; review them in the web queue.`,
      ),
      f,
    ).catch(() => {});
  }

  const groups = await dueGroups(db, cfg, nowSec);
  let budget = cfg.maxPerHour - (await sentLastHour(db, nowSec));
  for (const g of groups) {
    if (budget <= 0) {
      result.held += g.reportIds.length;
      continue;
    }
    try {
      await publish(cfg, composeGroup(cfg, g, nowMs), f);
      await markSent(db, g.reportIds, nowSec);
      budget--;
      result.sent++;
    } catch {
      await markFailed(db, g.reportIds, nowSec);
      result.failed++;
    }
  }

  // At most one "more waiting" line per hour, however big the flood
  if (result.held > 0) {
    const lastDigest = Number((await getMeta(db, "last_digest")) ?? 0);
    if (nowSec - lastDigest >= 3600) {
      try {
        await publish(
          cfg,
          composeDigest(
            cfg,
            `${result.held} more report${result.held === 1 ? " is" : "s are"} waiting. Notifications are capped at ${cfg.maxPerHour} an hour; the rest follow as the cap allows.`,
          ),
          f,
        );
        await setMeta(db, "last_digest", String(nowSec));
        result.digest = true;
      } catch {
        /* retried next tick */
      }
    }
  }
  return result;
}
