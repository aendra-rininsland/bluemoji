// Underscore prefix keeps this module out of the server/ scanner.
//
// What a tapped notification button does. The token is checked here (signature,
// expiry, single use); nothing else about the request is trusted. Each decision
// is safe to repeat: resolving only touches reports that are still open, so a
// second press finds nothing to do.
import { verifyToken, type TokenClaims } from "./_report-tokens.ts";
import type { Db, NotifyConfig } from "./_report-notify.ts";
import { composeConfirm, composeResult, publish, subjectKind, takedownAvailable, type Fetch } from "./_report-notify.ts";

export type ActionOutcome =
  | { status: "applied"; message: string }
  | { status: "confirmation-sent" }
  | { status: "already-handled" }
  | { status: "rejected"; reason: string };

async function claim(db: Db, nonce: string, nowSec: number): Promise<boolean> {
  try {
    await db.run(`INSERT INTO report_action_used (nonce, used_at) VALUES ($1, $2)`, [nonce, nowSec]);
    return true;
  } catch {
    return false; // primary key collision: already used
  }
}

async function release(db: Db, nonce: string) {
  await db.run(`DELETE FROM report_action_used WHERE nonce = $1`, [nonce]);
}

export interface Effects {
  /** Publish a signed bluemoji-takedown label on an emoji. Rejects when the labeler is off. */
  labelTakedown: (uri: string) => Promise<void>;
}

/** Close the still-open reports on a subject up to `max`. Returns how many it closed. */
async function closeReports(db: Db, c: TokenClaims, status: "resolved" | "dismissed"): Promise<number> {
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
  return open.length;
}

async function reportLabel(db: Db, c: TokenClaims): Promise<string | undefined> {
  const rows = (await db.query(
    `SELECT label FROM _reports WHERE subject_uri = $1 AND status = 'open' AND id <= $2 ORDER BY id DESC LIMIT 1`,
    [c.s, c.m],
  )) as { label: string }[];
  return rows[0]?.label;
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

  // Burn the token first, so two quick presses can't both act; undo if the action itself fails
  if (!(await claim(db, c.n, nowSec))) return { status: "already-handled" };
  try {
    const open = (await db.query(
      `SELECT COUNT(*) AS n FROM _reports WHERE subject_uri = $1 AND status = 'open' AND id <= $2`,
      [c.s, c.m],
    )) as { n: number }[];
    if (Number(open[0]?.n ?? 0) === 0) return { status: "already-handled" };

    const kind = subjectKind(c.s);
    if (c.a === "dismiss") {
      const n = await closeReports(db, c, "dismissed");
      return await done(cfg, f, `Dismissed ${n} report${n === 1 ? "" : "s"} on ${kind} ${c.s}`);
    }
    if (c.a === "label") {
      // Same as "resolve" in hatk's /admin: record the reported category as an AppView label
      const label = await reportLabel(db, c);
      const n = await closeReports(db, c, "resolved");
      if (label) {
        await db.run(`INSERT INTO _labels (src, uri, val, neg, cts) VALUES ('admin', $1, $2, 0, $3)`, [
          c.s,
          label,
          new Date().toISOString(),
        ]);
      }
      return await done(cfg, f, `Marked ${kind} ${c.s} as "${label ?? "violation"}" and closed ${n} report${n === 1 ? "" : "s"}`);
    }
    if (!takedownAvailable(c.s, cfg.labelerOn)) {
      await release(db, c.n);
      return { status: "rejected", reason: "takedown-unavailable" };
    }
    if (c.a === "takedown-ask") {
      // A takedown is the one hard-to-undo step, so it needs a second, fresh press
      await publish(cfg, composeConfirm(cfg, c.s, c.m, nowMs), f);
      return { status: "confirmation-sent" };
    }
    // c.a === "takedown"
    if (kind === "account") {
      await db.run(`UPDATE _repos SET status = 'takendown' WHERE did = $1`, [c.s]);
      await db.run(`INSERT OR IGNORE INTO _repos (did, status) VALUES ($1, 'takendown')`, [c.s]);
    } else {
      await effects.labelTakedown(c.s);
    }
    const n = await closeReports(db, c, "resolved");
    return await done(cfg, f, `Took down ${kind} ${c.s} and closed ${n} report${n === 1 ? "" : "s"}`);
  } catch (e) {
    await release(db, c.n).catch(() => {});
    throw e;
  }
}

async function done(cfg: NotifyConfig, f: Fetch, text: string): Promise<ActionOutcome> {
  await publish(cfg, composeResult(cfg, text), f).catch(() => {}); // the decision stands even if the receipt fails
  return { status: "applied", message: text };
}
