import type * as BlueMojiRichtextFacet from "../client/types/blue/moji/richtext/facet";
import type { $Typed } from "../client/util";

/** The rendition slots a facet can carry, each as a CID string. */
const SLOTS = ["png_128", "webp_128", "gif_128", "apng_128", "lottie"] as const;

/**
 * The CID of a blob in an item's `formats`, or undefined if the value has none.
 *
 * Accepts what a PDS client hands back (`ref` is a `CID` object), the JSON form
 * (`ref: { $link }`) and the legacy `{ cid }` form. Raw bytes (`formats_v0`'s
 * `apng_128` and `lottie`) have no CID and give undefined.
 */
export function blobCid(blob: unknown): string | undefined {
  if (!blob || typeof blob !== "object") return undefined;
  const b = blob as { ref?: unknown; cid?: unknown };
  const ref = b.ref;
  if (ref && typeof ref === "object") {
    const link = (ref as { $link?: unknown }).$link;
    if (typeof link === "string" && link) return link;
    const s = String(ref);
    return s && s !== "[object Object]" ? s : undefined;
  }
  if (typeof ref === "string" && ref) return ref;
  if (typeof b.cid === "string" && b.cid) return b.cid;
  return undefined;
}

/**
 * The facet's `formats` for an emoji, from the item record's `formats`.
 *
 * Always `blue.moji.richtext.facet#formats_v1`: writers must not produce the
 * deprecated v0 (RFC 0001). The item's formats may be v1 or legacy v0; both are
 * read the same way, because a facet only ever holds CIDs and a v0 item's
 * png/webp/gif renditions are blobs too. A v0 item's `apng_128` and `lottie` are
 * raw bytes with no CID, so they are left out (a renderer falls back to another
 * rendition or to the `:name:` text). `original` is never included.
 *
 * Note this is what the poster _claims_; renderers must still verify it against
 * the item (RFC 0001, self-attestation amendment).
 */
export function facetFormatsFromItem(formats: unknown): $Typed<BlueMojiRichtextFacet.Formats_v1> {
  const out: $Typed<BlueMojiRichtextFacet.Formats_v1> = {
    $type: "blue.moji.richtext.facet#formats_v1",
  };
  if (!formats || typeof formats !== "object") return out;
  for (const slot of SLOTS) {
    const cid = blobCid((formats as Record<string, unknown>)[slot]);
    if (cid) out[slot] = cid;
  }
  return out;
}

/** Whether a getRecord failure means "no such emoji", as opposed to a transient error. */
export function isRecordNotFound(e: unknown): boolean {
  const x = e as { error?: unknown; status?: unknown } | null;
  return x?.error === "RecordNotFound" || x?.status === 400 || x?.status === 404;
}
