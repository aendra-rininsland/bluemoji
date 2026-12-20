/**
 * GENERATED CODE - DO NOT MODIFY
 */
import { type ValidationResult, BlobRef } from "@atproto/lexicon";
import { CID } from "multiformats/cid";
import { validate as _validate } from "../../../../lexicons";
import { type $Typed, is$typed as _is$typed, type OmitKey } from "../../../../util";
import type * as BlueMojiRichtextFacet from "../richtext/facet.js";

const is$typed = _is$typed,
  validate = _validate;
const id = "blue.moji.feed.reaction";

export interface Main {
  $type: "blue.moji.feed.reaction";
  /** AT-URI of the post being reacted to. */
  subject: string;
  /** CID of the subject post at reaction time, for strong referencing. */
  subjectCid?: string;
  emoji: EmojiRef;
  createdAt: string;
  [k: string]: unknown;
}

const hashMain = "main";

export function isMain<V>(v: V) {
  return is$typed(v, id, hashMain);
}

export function validateMain<V>(v: V) {
  return validate<Main & V>(v, id, hashMain, true);
}

export { type Main as Record, isMain as isRecord, validateMain as validateRecord };

/** Denormalized reference to the Bluemoji used, mirroring blue.moji.richtext.facet: CID-only formats let consumers build blob/CDN URLs without a getRecord round-trip. AppViews should verify against the indexed item where possible. */
export interface EmojiRef {
  $type?: "blue.moji.feed.reaction#emojiRef";
  /** AT-URI of the blue.moji.collection.item record. The owning DID is derived from this. */
  uri: string;
  /** CID of the blue.moji.collection.item record, populated by AppViews at hydration time (like adultOnly) so consumers can build a com.atproto.repo.strongRef for moderation reports without a separate lookup. Not meaningful on write. */
  cid?: string;
  /** Colon-wrapped alias, e.g. :blobcat:. Used as fallback text. */
  name: string;
  alt?: string;
  /** MUST be populated by AppViews from the source item's adultOnly at hydration time (the source item is the trust anchor; do not trust a reactor-supplied value on write). Consumers SHOULD warn or blur before rendering when true, consistent with how the same item's adultOnly is handled elsewhere (facets, collection views). */
  adultOnly: boolean;
  formats:
    | $Typed<BlueMojiRichtextFacet.Formats_v0>
    | $Typed<BlueMojiRichtextFacet.Formats_v1>
    | { $type: string };
}

const hashEmojiRef = "emojiRef";

export function isEmojiRef<V>(v: V) {
  return is$typed(v, id, hashEmojiRef);
}

export function validateEmojiRef<V>(v: V) {
  return validate<EmojiRef & V>(v, id, hashEmojiRef);
}

/** A reference to a Bluemoji, for use as the value of a reaction record that takes an open union of reaction values (for example community.lexicon.interaction.reaction). It carries only a reference and never rendering data: consumers resolve the emoji (blue.moji.collection.getItem, or the owner's repo) and show its current verified record. Formats, alt text and the adult flag are deliberately absent, since a reaction's own copy of them is self-attested (see RFC 0001 and RFC 0004). */
export interface CustomEmoji {
  $type?: "blue.moji.feed.reaction#customEmoji";
  /** AT-URI of the blue.moji.collection.item record. The owning DID is derived from this. */
  uri: string;
  /** Optional CID of the item record when the reaction was made. Informational only: editing an emoji changes its CID, so consumers MUST NOT require it to match the current record. */
  cid?: string;
  /** Colon-wrapped alias, e.g. :blobcat:, shown as fallback text when the emoji cannot be resolved (deleted, taken down, or unreachable). RFC 0005 limits an alias to 64 code points. */
  name: string;
}

const hashCustomEmoji = "customEmoji";

export function isCustomEmoji<V>(v: V) {
  return is$typed(v, id, hashCustomEmoji);
}

export function validateCustomEmoji<V>(v: V) {
  return validate<CustomEmoji & V>(v, id, hashCustomEmoji);
}
