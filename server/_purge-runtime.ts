// Underscore prefix keeps this module out of the server/ scanner.
import { rkeyToAlias } from "../app/lib/alias.ts";
import { blobCidsFor, blobCidsIn } from "./_blob-lookup.ts";
import { EFFECT_VALUES } from "./_label-effects.ts";
import { CloudflarePurger, getItemUrls, imgUrls, purgeConfigFromEnv } from "./_cache-purge.ts";

/** Shared by the on-commit hook and the takedown watcher. */
export const purger = new CloudflarePurger(purgeConfigFromEnv());

type Query = (sql: string, params?: unknown[]) => Promise<unknown[]>;

const ITEM_TABLE = '"blue.moji.collection.item"';

async function handleFor(query: Query, did: string): Promise<string | null> {
  const rows = (await query(`SELECT handle FROM _repos WHERE did = $1`, [did])) as {
    handle: string | null;
  }[];
  return rows[0]?.handle ?? null;
}

/** Queue a purge of getItem for one emoji. `name` may be an alias or colon-wrapped. */
export async function purgeItem(query: Query, did: string, name: string) {
  if (!purger.enabled) return;
  const handle = await handleFor(query, did);
  try {
    purger.enqueue(
      getItemUrls(
        process.env.PUBLIC_ORIGIN ?? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`,
        handle ? [did, handle] : [did],
        name,
      ),
    );
  } catch {
    // An unparseable alias was never a valid lookup, so nothing can be cached for it.
  }
}

const publicOrigin = () =>
  process.env.PUBLIC_ORIGIN ?? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`;

/**
 * Queue a purge of everything cached for an account: getItem for every emoji,
 * and the image of every blob they reference. /img is cached as immutable, so
 * without this a taken-down account's images would stay served from the edge
 * (the origin now refuses them, but the edge never asks).
 */
export async function purgeAccount(query: Query, did: string) {
  if (!purger.enabled) return;
  const rows = (await query(`SELECT name FROM ${ITEM_TABLE} WHERE did = $1`, [did])) as {
    name: string;
  }[];
  for (const row of rows) await purgeItem(query, did, row.name);
  for (const cid of await blobCidsFor(query, did))
    purger.enqueue(imgUrls(publicOrigin(), did, cid));
}

/** The alias for a record that no longer exists, from its AT-URI. */
export function aliasFromUri(uri: string): string {
  return rkeyToAlias(uri.slice(uri.lastIndexOf("/") + 1));
}

const ITEM_URI = /^at:\/\/(did:[^/\s]+)\/blue\.moji\.collection\.item\/[^/\s]+$/;

/**
 * A moderation label on one emoji was applied or lifted: drop what the edge
 * cached for it. Covers both directions (a lifted takedown must not leave a
 * cached "not found"), every way of writing a label (they all pass through
 * appendLabel), and the labels that change what getItem returns
 * (`bluemoji-takedown`, `bluemoji-adult`). Account labels are left to the
 * takedown watcher.
 *
 * The image URLs are purged only for a takedown. Another emoji of the same
 * account may use the same blob; then the origin still serves it (see
 * blobIsReferenced) and the edge simply refetches, so purging it is harmless.
 */
export async function purgeLabelChange(
  query: Query,
  label: { uri: string; val: string },
  p: Pick<typeof purger, "enabled" | "enqueue"> = purger,
  origin: string = publicOrigin(),
) {
  if (!p.enabled) return;
  const m = ITEM_URI.exec(label.uri);
  if (!m || !(EFFECT_VALUES as readonly string[]).includes(label.val)) return;
  const did = m[1];

  const rows = (await query(
    `SELECT name, formats, sticker_formats FROM ${ITEM_TABLE} WHERE uri = $1`,
    [label.uri],
  )) as { name: string | null; formats: string | null; sticker_formats: string | null }[];
  const row = rows[0];
  const handle = await handleFor(query, did);
  try {
    p.enqueue(
      getItemUrls(origin, handle ? [did, handle] : [did], row?.name ?? aliasFromUri(label.uri)),
    );
  } catch {
    // An unparseable alias was never a valid lookup, so nothing can be cached for it.
  }
  if (label.val === "bluemoji-takedown" && row) {
    for (const cid of blobCidsIn(row.formats, row.sticker_formats))
      p.enqueue(imgUrls(origin, did, cid));
  }
}
