/**
 * GENERATED CODE - DO NOT MODIFY
 */
import { HeadersMap, XRPCError } from "@atproto/xrpc";
import { type ValidationResult, BlobRef } from "@atproto/lexicon";
import { CID } from "multiformats/cid";
import { validate as _validate } from "../../../../lexicons";
import { type $Typed, is$typed as _is$typed, type OmitKey } from "../../../../util";
import type * as BlueMojiCollectionItem from "./item.js";

const is$typed = _is$typed,
  validate = _validate;
const id = "blue.moji.collection.listCollection";

export type QueryParams = {
  /** The handle or DID of the repo to list. Defaults to the authenticated caller if omitted. */
  repo?: string;
  /** Only return items of this kind. 'emoji' returns items with an inline rendition (png_128, webp_128, gif_128, apng_128 or lottie in formats); 'sticker' returns items with a stickerFormats rendition. An item with both appears under both. Omit to return every item, including sticker-only ones whose formats is empty (RFC 0003 amendment). A page can hold fewer than 'limit' items while a cursor is still returned. */
  kind?: "emoji" | "sticker" | (string & {});
  /** The number of records to return. */
  limit?: number;
  cursor?: string;
  /** Flag to reverse the order of the returned records. Default is oldest-first (ascending by creation time), mirroring com.atproto.repo.listRecords. */
  reverse?: boolean;
};
export type InputSchema = undefined;

export interface OutputSchema {
  cursor?: string;
  items: BlueMojiCollectionItem.ItemView[];
}

export interface CallOptions {
  signal?: AbortSignal;
  headers?: HeadersMap;
}

export interface Response {
  success: boolean;
  headers: HeadersMap;
  data: OutputSchema;
}

export function toKnownErr(e: any) {
  return e;
}
