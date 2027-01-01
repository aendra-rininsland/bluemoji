// Emoji vs sticker (RFC 0003, "sticker-only items"). A copy of the slot lists
// in app/lib/item-kind.ts, which is canonical: keep the two in sync.

/** `formats` slots that can be drawn inline with text. `original` is not one. */
export const INLINE_SLOTS = ["png_128", "webp_128", "gif_128", "apng_128", "lottie"] as const;

/**
 * True if an item's `formats` has a rendition that can be drawn inline. An item
 * with an empty `formats` is a sticker only and does not belong in an emoji
 * picker.
 */
export function hasInlineRendition(formats: unknown): boolean {
  if (!formats || typeof formats !== "object") return false;
  const record = formats as Record<string, unknown>;
  return INLINE_SLOTS.some((slot) => record[slot] !== null && record[slot] !== undefined);
}
