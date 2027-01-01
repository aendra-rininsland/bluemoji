import { defineSetup } from "$hatk";
import { ensureOutbox, notifyConfigFromEnv, tick } from "./_report-notify.ts";

const POLL_MS = Number(process.env.REPORT_NOTIFY_POLL_MS ?? 20_000);

// Sends moderation reports to the admin's phone through ntfy, with buttons to
// act on them. Disabled, with a log line, unless REPORT_NTFY_TOPIC and a
// REPORT_ACTION_SECRET of 32+ characters are set (and the public URL is https).
export default defineSetup(async (ctx) => {
  const cfg = notifyConfigFromEnv();
  if (!cfg) {
    console.log(
      "[report-notify] disabled: REPORT_NTFY_TOPIC / REPORT_ACTION_SECRET (32+ chars) not set, or a URL is not https",
    );
    return;
  }
  await ensureOutbox(ctx.db);
  console.log("[report-notify] enabled", { server: cfg.server, labeler: cfg.labelerOn });

  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const r = await tick(ctx.db, cfg);
      if (r.sent || r.failed || r.held) console.log("[report-notify]", r);
    } catch (e) {
      console.error("[report-notify] tick failed:", e instanceof Error ? e.message : "error");
    } finally {
      running = false;
    }
  };
  await run();
  setInterval(run, POLL_MS).unref();
});
