// Emoji vs sticker (RFC 0003, "sticker-only items"): an item's kind is derived
// from which renditions it has, never declared. Shared by the AppView (which
// imports it by relative path) and the app, so keep it dependency-free and
// strip-types safe (no enums, no parameter properties).

/** `formats` slots that can be drawn inline with text. `original` is the
 * uploader's source file, not a rendition. */
export const INLINE_SLOTS = ["png_128", "webp_128", "gif_128", "apng_128", "lottie"] as const;

/** `stickerFormats` slots. */
export const STICKER_SLOTS = ["png_512", "webp_512", "gif_512", "apng_512", "lottie"] as const;

export type ItemKind = "emoji" | "sticker";

function hasAny(value: unknown, slots: readonly string[]): boolean {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  // hatk hands back absent union keys as null, so presence means non-null
  return slots.some((slot) => record[slot] !== null && record[slot] !== undefined);
}

/** True if the item has a rendition that can be drawn inline (it is an emoji). */
export function hasInlineRendition(formats: unknown): boolean {
  return hasAny(formats, INLINE_SLOTS);
}

/** True if the item has a full-size rendition (it is a sticker). */
export function hasStickerRendition(stickerFormats: unknown): boolean {
  return hasAny(stickerFormats, STICKER_SLOTS);
}

/** Does the item count as `kind`? An item with both renditions is both. */
export function matchesKind(
  item: { formats?: unknown; stickerFormats?: unknown },
  kind: ItemKind | undefined,
): boolean {
  if (!kind) return true;
  return kind === "emoji"
    ? hasInlineRendition(item.formats)
    : hasStickerRendition(item.stickerFormats);
}

/** Parse the optional `kind` query parameter. Throws on an unknown value, so a
 * typo doesn't silently return everything. */
export function parseKind(value: unknown): ItemKind | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value === "emoji" || value === "sticker") return value;
  throw new Error("kind must be 'emoji' or 'sticker'");
}

/**
 * SQL fragment over the item table's `formats` / `sticker_formats` JSON
 * columns (SQLite JSON1), matching `matchesKind`. Empty when no kind is asked.
 */
export function kindSql(kind: ItemKind | undefined): string {
  if (!kind) return "";
  const present = (column: string, slots: readonly string[]) =>
    slots
      .map((slot) => `COALESCE(json_type(${column}, '$.${slot}'), 'null') <> 'null'`)
      .join(" OR ");
  return kind === "emoji"
    ? `AND (${present("formats", INLINE_SLOTS)})`
    : `AND (sticker_formats IS NOT NULL AND (${present("sticker_formats", STICKER_SLOTS)}))`;
}
