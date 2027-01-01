import { hasInlineRendition, hasStickerRendition } from "./item-kind.ts";
import { animatedImgUrl, imgUrl, stickerThumbUrl } from "./image-urls.ts";

interface ItemView {
  uri?: string;
  cid?: string;
  did?: string;
  name: string;
  alt?: string;
  createdAt?: string;
  formats?: Record<string, unknown>;
  stickerFormats?: Record<string, unknown>;
  adultOnly?: boolean;
  license?: string;
  source?: string;
  copyOf?: string;
  originalCreator?: { handle: string; did: string };
}

interface PackItemView {
  uri: string;
  subject: ItemView;
}

export async function getPackPage(request: typeof fetch, packUri: string, after?: string) {
  const params = new URLSearchParams({ pack: packUri, limit: "100" });
  if (after) params.set("cursor", after);
  const res = await request(`/xrpc/blue.moji.packs.getPack?${params}`);
  if (!res.ok) return { ok: false as const, status: res.status };
  const { pack, items, cursor } = (await res.json()) as {
    pack: any;
    items: PackItemView[];
    cursor?: string;
  };

  // Blob URLs go through the same-origin /img proxy (edge-cacheable, no
  // per-owner PDS resolution needed even though items can span repos).
  const hydrated = items.map((item) => {
    const { subject } = item;
    const formats = subject.formats ?? {};
    // A sticker-only item has no inline rendition (RFC 0003 amendment): show its sticker
    const stickerOnly = !hasInlineRendition(formats) && hasStickerRendition(subject.stickerFormats);
    const imageUrl = subject.did
      ? (imgUrl(subject.did, formats.png_128) ??
        imgUrl(subject.did, formats.webp_128) ??
        imgUrl(subject.did, formats.gif_128) ??
        (stickerOnly ? stickerThumbUrl(subject.did, subject.stickerFormats) : null))
      : null;
    const animatedUrl = subject.did ? animatedImgUrl(subject.did, formats) : null;
    return { ...item, imageUrl, animatedUrl, stickerOnly };
  });

  return { ok: true as const, pack, items: hydrated, cursor };
}

export function appendPage<T extends PackItemView>(items: T[], more: T[]) {
  const seen = new Set(items.map((i) => i.subject.uri ?? i.uri));
  return items.concat(
    more.filter((item) => {
      const id = item.subject.uri ?? item.uri;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    }),
  );
}
