import { error } from "@sveltejs/kit";
import { parseViewer } from "$hatk/client";
import { bestImgUrl } from "$lib/pds";
import { isAdmin } from "../../../server/_admin.ts";
import type { PageServerLoad } from "./$types";

interface EmojiRef {
  uri: string;
  cid: string;
  name: string;
  alt?: string;
  adultOnly?: boolean;
  formats?: Record<string, unknown>;
}

interface TrendingGroup {
  emoji: EmojiRef;
  count: number;
}

export const load: PageServerLoad = async ({ cookies, fetch, url }) => {
  // Uncurated live data, so admins only. Everyone else gets a 404 rather than
  // a 403: there's nothing here for them to sign in for.
  const viewer = await parseViewer(cookies);
  if (!isAdmin(viewer?.did)) error(404, "Not Found");

  const period = url.searchParams.get("period") ?? "week";
  const res = await fetch(
    `/xrpc/blue.moji.feed.getTrending?period=${encodeURIComponent(period)}&limit=48`,
  );
  if (!res.ok) return { period, items: [] };

  const { items } = (await res.json()) as { period: string; items: TrendingGroup[] };

  const hydrated = items.map((item) => {
    const did = item.emoji.uri.match(/^at:\/\/(did:[^/]+)\//)?.[1];
    const formats = item.emoji.formats ?? {};
    const imageUrl = did ? bestImgUrl(did, formats) : null;
    return { ...item, imageUrl };
  });

  return { period, items: hydrated };
};
