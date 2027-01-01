import { defineQuery, InvalidRequestError, NotFoundError } from "$hatk";
import { takendownItemUris } from "./_label-effects.ts";
import { itemView, packView, type PackRow } from "./_pack-views.ts";
import { matchesKind, parseKind, type ItemKind } from "../app/lib/item-kind.ts";

interface PackItemRow {
  uri: string;
  cid: string;
  subject: string;
  created_at: string;
}

interface ItemRecord {
  name: string;
  alt?: string;
  createdAt?: string;
  formats: unknown;
  stickerFormats?: unknown;
  adultOnly?: boolean;
  copyOf?: string;
  source?: string;
  license?: string;
}

export default defineQuery("blue.moji.packs.getPack", async (ctx) => {
  const { pack } = ctx.params;
  const limit = ctx.limit ?? 50;
  let kind: ItemKind | undefined;
  try {
    kind = parseKind(ctx.params.kind);
  } catch (e) {
    throw new InvalidRequestError((e as Error).message);
  }

  const packRows = (await ctx.db.query(`SELECT * FROM "blue.moji.packs.pack" WHERE uri = $1`, [
    pack,
  ])) as PackRow[];
  const packRow = packRows[0];
  if (!packRow) throw new NotFoundError("Pack not found");
  if (await ctx.isTakendown(packRow.did)) throw new NotFoundError("Pack not found");

  const params: unknown[] = [pack];
  let cursorClause = "";
  const unpacked = ctx.cursor ? ctx.unpackCursor(ctx.cursor) : null;
  if (unpacked) {
    cursorClause = `AND (created_at > $2 OR (created_at = $2 AND cid > $3))`;
    params.push(unpacked.primary, unpacked.cid);
  }

  const itemRows = (await ctx.db.query(
    `SELECT uri, cid, subject, created_at FROM "blue.moji.packs.packitem"
     WHERE pack = $1 ${cursorClause}
     ORDER BY created_at ASC, cid ASC
     LIMIT ${limit + 1}`,
    params,
  )) as PackItemRow[];

  const hasMore = itemRows.length > limit;
  const page = itemRows.slice(0, limit);

  // The lexicon says duplicate packitem records are ignored.
  const seen = new Set<string>();
  const deduped = page.filter((row) => {
    if (seen.has(row.subject)) return false;
    seen.add(row.subject);
    return true;
  });

  const subjects = await ctx.getRecords<ItemRecord>(
    "blue.moji.collection.item",
    deduped.map((row) => row.subject),
  );

  const hidden = await takendownItemUris(
    ctx.db.query,
    deduped.map((row) => row.subject),
  );
  const items = await Promise.all(
    deduped.flatMap((row) => {
      const subject = subjects.get(row.subject);
      if (!subject || hidden.has(row.subject)) return [];
      // The page (and its cursor) is laid out over all pack items, so a kind
      // filter can leave it short without skipping anything
      if (
        !matchesKind(
          { formats: subject.value.formats, stickerFormats: subject.value.stickerFormats },
          kind,
        )
      ) {
        return [];
      }
      return [
        (async () => ({
          $type: "blue.moji.packs.defs#packItemView",
          uri: row.uri,
          subject: await itemView(ctx, {
            uri: subject.uri,
            cid: subject.cid,
            did: subject.did,
            name: subject.value.name,
            alt: subject.value.alt,
            createdAt: subject.value.createdAt,
            formats: subject.value.formats,
            stickerFormats: subject.value.stickerFormats,
            adultOnly: subject.value.adultOnly,
            copyOf: subject.value.copyOf,
            source: subject.value.source,
            license: subject.value.license,
          }),
        }))(),
      ];
    }),
  );

  const countRow = (await ctx.db.query(
    `SELECT COUNT(DISTINCT subject) AS n FROM "blue.moji.packs.packitem" WHERE pack = $1`,
    [pack],
  )) as { n: number }[];
  const itemCount = countRow[0]?.n ?? items.length;

  const labels = (await ctx.labels([packRow.uri])).get(packRow.uri) ?? [];
  const view = await packView(ctx, packRow, itemCount, labels);

  let viewer: { savedToCollection?: boolean } | undefined;
  if (ctx.viewer && deduped.length > 0) {
    const placeholders = deduped.map((_, i) => `$${i + 2}`).join(",");
    const saved = (await ctx.db.query(
      `SELECT COUNT(*) AS n FROM "blue.moji.collection.item"
       WHERE did = $1 AND copy_of IN (${placeholders})`,
      [ctx.viewer.did, ...deduped.map((row) => row.subject)],
    )) as { n: number }[];
    viewer = { savedToCollection: (saved[0]?.n ?? 0) > 0 };
  }

  const last = page[page.length - 1];
  return ctx.ok({
    pack: { ...view, viewer },
    items,
    cursor: hasMore && last ? ctx.packCursor(last.created_at, last.cid) : undefined,
  });
});
