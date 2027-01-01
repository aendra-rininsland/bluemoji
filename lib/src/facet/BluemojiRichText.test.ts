import { describe, it } from "node:test";
import assert from "node:assert";
import type { AtpAgent } from "@atproto/api";
import { CID } from "multiformats/cid";
import { BluemojiRichText } from "./BluemojiRichText";
import { blobCid, facetFormatsFromItem } from "./facet-formats";

const DID = "did:plc:kmzpsik7s5y5fwu7nnkngfx4";
// Real blob CIDs, as a PDS client hands them back (a CID object in `ref`)
const cid = (s: string) => CID.parse(s);
const PNG = "bafkreihczxqpp7mth45q4eg4gyzewb3epdfqrr3elhabrq4ujzsuyb4aqa";
const WEBP = "bafkreihzubkn6h46op63scfwtbzlc2svsyqebkdwooqf43edr4qju6vil4";
const GIF = "bafkreig4eso2olkb7x7pkhjqplmejy25c2mjnllumbzmnasndpsiehs7cy";
const APNG = "bafkreidyyvnuld4t3shvazpjrtt5etczbaya3jvruawxaj5u7c7emzdjne";
const LOTTIE = "bafkreif3a6eosql3nwgu5vj6coktxc4raasxvgq4htgms4kdgkciuvq4ve";
const ORIGINAL = "bafkreidediaet3wmrpgd6s6xdmtol7mak3adtfp4rzgkxupc4yrk5lt6la";
const blob = (c: string, mimeType = "image/png") => ({
  $type: "blob",
  ref: cid(c),
  mimeType,
  size: 100,
});

const item = (formats: unknown, extra: object = {}) => ({
  $type: "blue.moji.collection.item",
  name: ":blue-kiss:",
  alt: "a kiss",
  createdAt: "2020-02-02T22:22:22Z",
  formats,
  ...extra,
});

/** An agent with no network: getRecord and resolveHandle are stubs. */
function stubAgent(getRecord: (args: any) => Promise<unknown>, did: string | null = DID) {
  return {
    session: did ? { did } : undefined,
    com: { atproto: { repo: { getRecord } } },
    resolveHandle: async ({ handle }: { handle: string }) => ({
      data: { did: handle === "aendra.com" ? "did:plc:kkf4naxqmweop7dv4l2iqqf5" : "did:plc:other" },
    }),
  } as unknown as AtpAgent;
}
const returning = (value: unknown) => async () => ({ data: { uri: "at://x", value } });
const failing = (status: number, error?: string) => async () => {
  throw Object.assign(new Error(error ?? "failed"), { status, error });
};

const emojiFeatures = (rt: BluemojiRichText) =>
  (rt.facets ?? [])
    .flatMap((f) => f.features)
    .filter((f: any) => f.$type === "blue.moji.richtext.facet") as any[];

describe("BluemojiRichText.detectFacets", () => {
  const text = "Hello @aendra.com, check out this link: https://example.com :blue-kiss:";

  it("still facets mentions and links, and now emoji", async () => {
    const rt = new BluemojiRichText({ text });
    await rt.detectFacets(
      stubAgent(
        returning(
          item({
            $type: "blue.moji.collection.item#formats_v1",
            png_128: blob(PNG),
            webp_128: blob(WEBP, "image/webp"),
          }),
        ),
      ),
    );
    const [mention, link, emoji] = rt.facets ?? [];
    assert.strictEqual(mention.features[0].$type, "app.bsky.richtext.facet#mention");
    assert.strictEqual(mention.features[0].did, "did:plc:kkf4naxqmweop7dv4l2iqqf5");
    assert.strictEqual(link.features[0].$type, "app.bsky.richtext.facet#link");
    assert.strictEqual(link.features[0].uri, "https://example.com");
    const f: any = emoji.features[0];
    assert.strictEqual(f.$type, "blue.moji.richtext.facet");
    assert.strictEqual(f.name, ":blue-kiss:");
    assert.strictEqual(f.did, DID);
    assert.strictEqual(f.alt, "a kiss");
  });

  it("writes formats_v1 with CID strings for a v1 item (what every new emoji is)", async () => {
    const rt = new BluemojiRichText({ text: "hi :blue-kiss:" });
    await rt.detectFacets(
      stubAgent(
        returning(
          item({
            $type: "blue.moji.collection.item#formats_v1",
            original: blob(ORIGINAL),
            png_128: blob(PNG),
            webp_128: blob(WEBP, "image/webp"),
          }),
        ),
      ),
    );
    const [f] = emojiFeatures(rt);
    assert.deepStrictEqual(f.formats, {
      $type: "blue.moji.richtext.facet#formats_v1",
      png_128: PNG,
      webp_128: WEBP,
    });
  });

  it("carries every animated slot, and never the original", async () => {
    const rt = new BluemojiRichText({ text: "hi :blue-kiss:" });
    await rt.detectFacets(
      stubAgent(
        returning(
          item({
            $type: "blue.moji.collection.item#formats_v1",
            original: blob(ORIGINAL),
            png_128: blob(PNG),
            gif_128: blob(GIF, "image/gif"),
            apng_128: blob(APNG, "image/apng"),
            webp_128: blob(WEBP, "image/webp"),
            lottie: blob(LOTTIE, "application/lottie+zip"),
          }),
        ),
      ),
    );
    const [f] = emojiFeatures(rt);
    assert.deepStrictEqual(f.formats, {
      $type: "blue.moji.richtext.facet#formats_v1",
      png_128: PNG,
      webp_128: WEBP,
      gif_128: GIF,
      apng_128: APNG,
      lottie: LOTTIE,
    });
    assert.strictEqual("original" in f.formats, false);
  });

  it("reads a legacy v0 item but never writes a v0 facet", async () => {
    const rt = new BluemojiRichText({ text: "hi :blue-kiss:" });
    await rt.detectFacets(
      stubAgent(
        returning(
          item({
            $type: "blue.moji.collection.item#formats_v0",
            png_128: blob(PNG),
            // raw bytes in v0: no CID, so they cannot appear in a facet
            apng_128: new Uint8Array([1, 2, 3]),
            lottie: new Uint8Array([4, 5, 6]),
          }),
        ),
      ),
    );
    const [f] = emojiFeatures(rt);
    assert.deepStrictEqual(f.formats, {
      $type: "blue.moji.richtext.facet#formats_v1",
      png_128: PNG,
    });
  });

  it("leaves an alias that is not the author's emoji as plain text, without throwing", async () => {
    const rt = new BluemojiRichText({ text: "note :this: and :that: and https://example.com" });
    await rt.detectFacets(stubAgent(failing(400, "RecordNotFound")));
    assert.strictEqual(emojiFeatures(rt).length, 0, "no emoji features");
    assert.strictEqual(
      rt.facets?.length,
      1,
      "the link facet is kept, the empty emoji facets dropped",
    );
    assert.strictEqual(
      rt.text,
      "note :this: and :that: and https://example.com",
      "text is unchanged",
    );
  });

  it("keeps the emoji that resolve when another alias does not", async () => {
    const rt = new BluemojiRichText({ text: ":real: and :fake:" });
    const getRecord = async ({ rkey }: { rkey: string }) => {
      if (rkey === "real") {
        return {
          data: {
            value: item(
              { $type: "blue.moji.collection.item#formats_v1", png_128: blob(PNG) },
              { name: ":real:" },
            ),
          },
        };
      }
      throw Object.assign(new Error("nope"), { status: 400, error: "RecordNotFound" });
    };
    await rt.detectFacets(stubAgent(getRecord));
    assert.deepStrictEqual(
      emojiFeatures(rt).map((f) => f.name),
      [":real:"],
    );
  });

  it("does not swallow a real failure: a server error is thrown so the caller can retry", async () => {
    const rt = new BluemojiRichText({ text: "hi :blue-kiss:" });
    await assert.rejects(rt.detectFacets(stubAgent(failing(500, "InternalServerError"))));
  });

  it("drops the emoji when the session DID is unknown", async () => {
    const rt = new BluemojiRichText({ text: "hi :blue-kiss:" });
    await rt.detectFacets(stubAgent(returning(item({})), null));
    assert.strictEqual(emojiFeatures(rt).length, 0);
  });

  it("uses the canonical record key for a non-ASCII alias", async () => {
    let asked = "";
    const rt = new BluemojiRichText({ text: "hi :café:" });
    await rt.detectFacets(
      stubAgent(async ({ rkey }: { rkey: string }) => {
        asked = rkey;
        return {
          data: {
            value: item(
              { $type: "blue.moji.collection.item#formats_v1", png_128: blob(PNG) },
              { name: ":café:" },
            ),
          },
        };
      }),
    );
    assert.strictEqual(asked, "xn--caf-dma");
    assert.strictEqual(emojiFeatures(rt).length, 1);
  });
});

describe("facetFormatsFromItem / blobCid", () => {
  it("reads a CID object, a $link, a legacy { cid } and ignores raw bytes", () => {
    assert.strictEqual(blobCid(blob(PNG)), PNG);
    assert.strictEqual(
      blobCid({ $type: "blob", ref: { $link: PNG }, mimeType: "image/png", size: 1 }),
      PNG,
    );
    assert.strictEqual(blobCid({ cid: PNG, mimeType: "image/png" }), PNG);
    assert.strictEqual(blobCid(new Uint8Array([1])), undefined);
    assert.strictEqual(blobCid("bytes"), undefined);
    assert.strictEqual(blobCid(undefined), undefined);
    assert.strictEqual(blobCid({ ref: {} }), undefined, "an object with no usable CID");
  });

  it("gives an empty v1 object for missing or junk formats", () => {
    const empty = { $type: "blue.moji.richtext.facet#formats_v1" };
    assert.deepStrictEqual(facetFormatsFromItem(undefined), empty);
    assert.deepStrictEqual(facetFormatsFromItem(null), empty);
    assert.deepStrictEqual(facetFormatsFromItem("nope"), empty);
    assert.deepStrictEqual(facetFormatsFromItem({ unknownSlot: blob(PNG) }), empty);
  });
});
