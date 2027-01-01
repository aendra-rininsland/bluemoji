// Underscore prefix keeps this module out of the server/ scanner.
//
// What a tapped notification button does. The token is checked here (signature,
// expiry, single use); nothing else about the request is trusted. Each decision
// is safe to repeat (resolving only touches reports that are still open), each
// is journalled in report_action_log so it can be undone, and each sends a
// receipt notification, so an action Aendra did not take stands out.
import { signToken, verifyToken, type TokenClaims } from "./_report-tokens.ts";
import type { Db, NotifyConfig, Fetch } from "./_report-notify.ts";
import {
  composeConfirm,
  composeResult,
  publish,
  subjectKind,
  takedownAvailable,
} from "./_report-notify.ts";

export type ActionOutcome =
  | { status: "applied"; message: string }
  | { status: "undone"; message: string }
  | { status: "confirmation-sent" }
  | { status: "already-handled" }
  | { status: "rejected"; reason: string };

export interface Effects {
  /** Publish (or, with `lift`, negate) a signed bluemoji-takedown label on an emoji. Rejects when the labeler is off. */
  labelTakedown: (uri: string, lift: boolean) => Promise<void>;
}

async function claim(db: Db, nonce: string, nowSec: number): Promise<boolean> {
  try {
    await db.run(`INSERT INTO report_action_used (nonce, used_at) VALUES ($1, $2)`, [
      nonce,
      nowSec,
    ]);
    return true;
  } catch {
    return false; // primary key collision: already used
  }
}

async function release(db: Db, nonce: string) {
  await db.run(`DELETE FROM report_action_used WHERE nonce = $1`, [nonce]);
}

const plural = (n: number) => `${n} report${n === 1 ? "" : "s"}`;

/** Close the still-open reports on a subject up to `max`. Returns the ids it closed. */
async function closeReports(
  db: Db,
  c: TokenClaims,
  status: "resolved" | "dismissed",
): Promise<number[]> {
  const open = (await db.query(
    `SELECT id FROM _reports WHERE subject_uri = $1 AND status = 'open' AND id <= $2`,
    [c.s, c.m],
  )) as { id: number }[];
  for (const r of open) {
    await db.run(
      `UPDATE _reports SET status = $1, resolved_by = 'phone', resolved_at = $2 WHERE id = $3 AND status = 'open'`,
      [status, new Date().toISOString(), r.id],
    );
  }
  return open.map((r) => r.id);
}

async function reportLabel(db: Db, c: TokenClaims): Promise<string | undefined> {
  const rows = (await db.query(
    `SELECT label FROM _reports WHERE subject_uri = $1 AND status = 'open' AND id <= $2 ORDER BY id DESC LIMIT 1`,
    [c.s, c.m],
  )) as { label: string }[];
  return rows[0]?.label;
}

/** Is `val` currently applied to `uri` by hatk's admin source (latest row not negated)? */
async function adminLabelActive(db: Db, uri: string, val: string): Promise<boolean> {
  const rows = (await db.query(
    `SELECT neg FROM _labels WHERE src = 'admin' AND uri = $1 AND val = $2 ORDER BY id DESC LIMIT 1`,
    [uri, val],
  )) as { neg: number }[];
  return rows.length > 0 && Number(rows[0].neg) === 0;
}

interface Journal {
  action: string;
  reportIds: number[];
  reportStatus: "resolved" | "dismissed";
  priorRepoStatus?: string | null;
  labelVal?: string;
  emojiLabel?: boolean;
}

async function journal(db: Db, subject: string, j: Journal, nowSec: number): Promise<number> {
  await db.run(
    `INSERT INTO report_action_log
       (subject_uri, action, report_ids, report_status, prior_repo_status, label_val, emoji_label, done_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      subject,
      j.action,
      JSON.stringify(j.reportIds),
      j.reportStatus,
      j.priorRepoStatus ?? null,
      j.labelVal ?? null,
      j.emojiLabel ? 1 : 0,
      nowSec,
    ],
  );
  const rows = (await db.query(`SELECT MAX(id) AS id FROM report_action_log`)) as { id: number }[];
  return Number(rows[0].id);
}

export async function performAction(
  db: Db,
  cfg: NotifyConfig,
  token: unknown,
  effects: Effects,
  f: Fetch = fetch,
  nowMs: number = Date.now(),
): Promise<ActionOutcome> {
  const v = verifyToken(cfg.secret, token, nowMs);
  if (!v.ok) return { status: "rejected", reason: v.reason };
  const c = v.claims;
  const nowSec = Math.floor(nowMs / 1000);

  // Burn the token first, so two quick presses can't both act; give it back if the action itself fails
  if (!(await claim(db, c.n, nowSec))) return { status: "already-handled" };
  try {
    if (c.a === "undo") return await undo(db, cfg, c, effects, f, nowMs);

    const open = (await db.query(
      `SELECT COUNT(*) AS n FROM _reports WHERE subject_uri = $1 AND status = 'open' AND id <= $2`,
      [c.s, c.m],
    )) as { n: number }[];
    if (Number(open[0]?.n ?? 0) === 0) return { status: "already-handled" };

    const kind = subjectKind(c.s);
    if (c.a === "dismiss") {
      const ids = await closeReports(db, c, "dismissed");
      const logId = await journal(
        db,
        c.s,
        { action: c.a, reportIds: ids, reportStatus: "dismissed" },
        nowSec,
      );
      return await receipt(
        cfg,
        f,
        c.s,
        `Dismissed ${plural(ids.length)} on ${kind} ${c.s}`,
        logId,
        nowMs,
      );
    }
    if (c.a === "label") {
      // Same as "resolve" in hatk's /admin: record the reported category as an AppView label
      const label = await reportLabel(db, c);
      const inserted = label ? !(await adminLabelActive(db, c.s, label)) : false;
      const ids = await closeReports(db, c, "resolved");
      if (label && inserted) {
        await db.run(
          `INSERT INTO _labels (src, uri, val, neg, cts) VALUES ('admin', $1, $2, 0, $3)`,
          [c.s, label, new Date().toISOString()],
        );
      }
      const logId = await journal(
        db,
        c.s,
        {
          action: c.a,
          reportIds: ids,
          reportStatus: "resolved",
          labelVal: inserted ? label : undefined,
        },
        nowSec,
      );
      return await receipt(
        cfg,
        f,
        c.s,
        `Marked ${kind} ${c.s} as "${label ?? "violation"}" and closed ${plural(ids.length)}`,
        logId,
        nowMs,
      );
    }
    if (!takedownAvailable(c.s, cfg.labelerOn)) {
      await release(db, c.n);
      return { status: "rejected", reason: "takedown-unavailable" };
    }
    if (c.a === "takedown-ask") {
      // A takedown is the one step with wide effect, so it needs a second, fresh press
      await publish(cfg, composeConfirm(cfg, c.s, c.m, nowMs), f);
      return { status: "confirmation-sent" };
    }
    // c.a === "takedown"
    let prior: string | null | undefined;
    if (kind === "account") {
      const rows = (await db.query(`SELECT status FROM _repos WHERE did = $1`, [c.s])) as {
        status: string;
      }[];
      prior = rows[0]?.status ?? null;
      await db.run(`UPDATE _repos SET status = 'takendown' WHERE did = $1`, [c.s]);
      await db.run(`INSERT OR IGNORE INTO _repos (did, status) VALUES ($1, 'takendown')`, [c.s]);
    } else {
      await effects.labelTakedown(c.s, false);
    }
    const ids = await closeReports(db, c, "resolved");
    const logId = await journal(
      db,
      c.s,
      {
        action: c.a,
        reportIds: ids,
        reportStatus: "resolved",
        priorRepoStatus: prior,
        emojiLabel: kind !== "account",
      },
      nowSec,
    );
    return await receipt(
      cfg,
      f,
      c.s,
      `Took down ${kind} ${c.s} and closed ${plural(ids.length)}`,
      logId,
      nowMs,
    );
  } catch (e) {
    await release(db, c.n).catch(() => {});
    throw e;
  }
}

/** Put back what one logged action changed. Only restores state that is still as the action left it. */
async function undo(
  db: Db,
  cfg: NotifyConfig,
  c: TokenClaims,
  effects: Effects,
  f: Fetch,
  nowMs: number,
): Promise<ActionOutcome> {
  const rows = (await db.query(
    `SELECT * FROM report_action_log WHERE id = $1 AND subject_uri = $2`,
    [c.m, c.s],
  )) as {
    action: string;
    report_ids: string;
    report_status: string;
    prior_repo_status: string | null;
    label_val: string | null;
    emoji_label: number;
    undone_at: number | null;
  }[];
  const row = rows[0];
  if (!row || row.undone_at) return { status: "already-handled" };

  const notes: string[] = [];
  const kind = subjectKind(c.s);
  if (row.action === "takedown") {
    if (kind === "account") {
      const cur = (await db.query(`SELECT status FROM _repos WHERE did = $1`, [c.s])) as {
        status: string;
      }[];
      if (cur[0]?.status === "takendown") {
        await db.run(`UPDATE _repos SET status = $1 WHERE did = $2`, [
          row.prior_repo_status ?? "active",
          c.s,
        ]);
      } else {
        notes.push("the account's status had already been changed elsewhere, so it was left alone");
      }
    } else if (row.emoji_label) {
      await effects.labelTakedown(c.s, true);
    }
  }
  if (row.label_val && (await adminLabelActive(db, c.s, row.label_val))) {
    await db.run(`INSERT INTO _labels (src, uri, val, neg, cts) VALUES ('admin', $1, $2, 1, $3)`, [
      c.s,
      row.label_val,
      new Date().toISOString(),
    ]);
  }
  // Reopen only reports this action closed and nobody has touched since
  const ids = JSON.parse(row.report_ids) as number[];
  let reopened = 0;
  for (const id of ids) {
    const cur = (await db.query(`SELECT status, resolved_by FROM _reports WHERE id = $1`, [
      id,
    ])) as {
      status: string;
      resolved_by: string | null;
    }[];
    if (cur[0]?.status === row.report_status && cur[0].resolved_by === "phone") {
      await db.run(
        `UPDATE _reports SET status = 'open', resolved_by = NULL, resolved_at = NULL WHERE id = $1`,
        [id],
      );
      reopened++;
    }
  }
  if (reopened < ids.length)
    notes.push(
      `${ids.length - reopened} report(s) had been changed elsewhere and stay as they are`,
    );
  await db.run(`UPDATE report_action_log SET undone_at = $1 WHERE id = $2`, [
    Math.floor(nowMs / 1000),
    c.m,
  ]);

  const text =
    `Undid ${row.action} on ${kind} ${c.s}: reopened ${plural(reopened)}` +
    (notes.length ? `. Note: ${notes.join("; ")}` : "");
  await publish(cfg, composeResult(cfg, text), f).catch(() => {});
  return { status: "undone", message: text };
}

/** Tell the phone what was done, with an Undo button. The decision stands even if this fails to send. */
async function receipt(
  cfg: NotifyConfig,
  f: Fetch,
  subject: string,
  text: string,
  logId: number,
  nowMs: number,
): Promise<ActionOutcome> {
  const { token } = signToken(
    cfg.secret,
    { s: subject, a: "undo", m: logId, ttlSeconds: cfg.actionTtl },
    nowMs,
  );
  // Never log the error itself: keep the topic and server out of logs
  await publish(cfg, composeResult(cfg, text, token), f).catch(() =>
    console.error("[report-notify] receipt failed to send"),
  );
  return { status: "applied", message: text };
}
