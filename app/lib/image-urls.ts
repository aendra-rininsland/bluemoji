/** Format slots that hold an animation, in the order renderers should prefer them. */
const ANIMATED_SLOTS = ["apng_128", "gif_128", "webp_128"] as const;

/**
 * URL of the item's animated rendition, if it has one (an animated WebP from
 * the Mastodon importer / APNG transcode lives in `webp_128`, which can also
 * hold a plain static WebP — harmless, it just looks the same). Pass a
 * `formats` object whose values are BlobRefs or CID strings.
 */
export function animatedImgUrl(did: string, formats: Record<string, unknown> | undefined) {
  for (const slot of ANIMATED_SLOTS) {
    const url = imgUrl(did, formats?.[slot]);
    if (url) return url;
  }
  return null;
}

/**
 * Best single image for inline display, matching the @aendra/bluemoji
 * renderer's order: animated renditions first, then the static PNG.
 */
export function bestImgUrl(did: string, formats: Record<string, unknown> | undefined) {
  return animatedImgUrl(did, formats) ?? imgUrl(did, formats?.png_128);
}

/**
 * Image for an item that has only sticker renditions (a sticker-only item,
 * RFC 0003 amendment), so lists do not show it blank. The static PNG first:
 * these are thumbnails.
 */
export function stickerThumbUrl(did: string, stickerFormats: Record<string, unknown> | undefined) {
  return (
    imgUrl(did, stickerFormats?.png_512) ??
    imgUrl(did, stickerFormats?.webp_512) ??
    imgUrl(did, stickerFormats?.gif_512) ??
    imgUrl(did, stickerFormats?.apng_512)
  );
}

/**
 * Same-origin blob URL through the /img proxy, so assets are edge-cacheable
 * and same-origin for client-side fetches. Accepts a BlobRef or raw CID.
 */
export function imgUrl(did: string, ref: unknown): string | null {
  const cid = typeof ref === "string" ? ref : ((ref as any)?.ref?.["$link"] ?? null);
  if (!cid) return null;
  return `/img/${encodeURIComponent(did)}/${encodeURIComponent(cid)}`;
}
