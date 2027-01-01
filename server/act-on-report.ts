import { defineProcedure, InvalidRequestError } from "$hatk";
import { appendLabel, ensureLabelTable, keypairFromHex, labelerConfigFromEnv } from "./_labeler.ts";
import { performAction } from "./_report-actions.ts";
import { ensureOutbox, notifyConfigFromEnv } from "./_report-notify.ts";

let keypair: ReturnType<typeof keypairFromHex> | undefined;

// Called by the buttons on a moderation notification (ntfy `http` actions), with
// no login: the signed, short-lived, single-use token in the body is the
// authority. See server/_report-tokens.ts.
export default defineProcedure("blue.moji.moderation.actOnReport", async (ctx) => {
  const cfg = notifyConfigFromEnv();
  if (!cfg) throw new InvalidRequestError("Report actions aren't configured on this AppView");
  const input = (ctx.input ?? {}) as { token?: unknown };

  await ensureOutbox(ctx.db);
  const out = await performAction(ctx.db, cfg, input.token, {
    labelTakedown: async (uri, lift) => {
      const config = labelerConfigFromEnv();
      if (!config) throw new InvalidRequestError("This AppView's labeler isn't configured");
      await ensureLabelTable(ctx.db);
      keypair ??= keypairFromHex(config.signingKeyHex);
      await appendLabel(ctx.db, config, await keypair, {
        uri,
        val: "bluemoji-takedown",
        neg: lift,
        origin: "admin",
        appliedBy: "phone",
        reason: "Action from a moderation notification",
      });
    },
  });
  if (out.status === "rejected") throw new InvalidRequestError(`Action refused: ${out.reason}`);
  return ctx.ok({ status: out.status });
});
