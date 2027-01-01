// Underscore prefix keeps this module out of the server/ scanner.
//
// Action tokens for the phone moderation flow. A token is a capability: whoever
// holds it can make ONE decision about the reports on ONE subject, once, for a
// short time. It travels inside an ntfy notification, and a topic on a public
// ntfy server may be readable by others, so it is built to be worth little if it
// leaks: it is signed (HMAC-SHA256), expires, names a single action on a single
// subject, covers only the reports that existed when it was made (`max`), and is
// burned on first use (see _report-actions.ts).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const ACTIONS = ["dismiss", "label", "takedown-ask", "takedown", "undo"] as const;
export type ReportAction = (typeof ACTIONS)[number];

export interface TokenClaims {
  /** The reported subject: an AT-URI or a bare DID. */
  s: string;
  a: ReportAction;
  /** Newest report id the decision covers (reports filed later are untouched); for `undo`, the action-log id. */
  m: number;
  /** Expiry, unix seconds. */
  e: number;
  /** Random id: the single-use key. */
  n: string;
}

/** A secret shorter than this is refused, so the feature can't be left weakly keyed. */
export const MIN_SECRET_LENGTH = 32;

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function mac(secret: string, body: string): Buffer {
  return createHmac("sha256", secret).update(`bluemoji-report-action.v1.${body}`).digest();
}

export function signToken(
  secret: string,
  claims: { s: string; a: ReportAction; m: number; ttlSeconds: number },
  nowMs: number = Date.now(),
): { token: string; claims: TokenClaims } {
  const full: TokenClaims = {
    s: claims.s,
    a: claims.a,
    m: claims.m,
    e: Math.floor(nowMs / 1000) + claims.ttlSeconds,
    n: b64url(randomBytes(16)),
  };
  const body = b64url(Buffer.from(JSON.stringify(full)));
  return { token: `${body}.${b64url(mac(secret, body))}`, claims: full };
}

export type VerifyResult =
  | { ok: true; claims: TokenClaims }
  | { ok: false; reason: "malformed" | "bad-signature" | "expired" };

export function verifyToken(
  secret: string,
  token: unknown,
  nowMs: number = Date.now(),
): VerifyResult {
  if (typeof token !== "string" || token.length > 2048) return { ok: false, reason: "malformed" };
  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  const [body, sig] = parts;
  let given: Buffer;
  try {
    given = Buffer.from(sig, "base64url");
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const want = mac(secret, body);
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return { ok: false, reason: "bad-signature" };
  }
  let claims: TokenClaims;
  try {
    claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (
    typeof claims?.s !== "string" ||
    !(ACTIONS as readonly string[]).includes(claims.a) ||
    !Number.isInteger(claims.m) ||
    !Number.isInteger(claims.e) ||
    typeof claims.n !== "string"
  ) {
    return { ok: false, reason: "malformed" };
  }
  if (claims.e * 1000 <= nowMs) return { ok: false, reason: "expired" };
  return { ok: true, claims };
}
