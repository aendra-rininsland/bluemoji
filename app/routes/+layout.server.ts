import { parseViewer } from "$hatk/client";
import { isAdmin } from "../../server/_admin.ts";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ cookies }) => {
  const viewer = await parseViewer(cookies);
  // Only for deciding which links to show; admin pages check for themselves.
  return { viewer, viewerIsAdmin: isAdmin(viewer?.did) };
};
