import AtpAgent, {
  RichTextSegment,
  RichText,
  Facet,
  AppBskyRichtextFacet,
  UnicodeString,
  Entity,
  RichTextProps,
  RichTextOpts,
} from "@atproto/api";
import * as BlueMojiRichtextFacet from "../client/types/blue/moji/richtext/facet";
import * as BlueMojiCollectionItem from "../client/types/blue/moji/collection/item";
import { detectFacets } from "./detect-facets";
import { aliasToRkey } from "../util/alias";
import { facetFormatsFromItem, isRecordNotFound } from "./facet-formats";

// RFC 0005: Unicode-aware alias detection. All-digit aliases are excluded so
// times like 3:30:45 don't facet; unresolvable aliases are dropped at
// hydration time anyway.
export const BLUEMOJI_REGEX = new RegExp(":(?!\\d+:)([^\\s:]{2,64}):", "gu");

export class BluemojiRichTextSegment extends RichTextSegment {
  get bluemoji(): BlueMojiRichtextFacet.Main | undefined {
    const fn = this.facet?.features.find(BlueMojiRichtextFacet.isMain);
    if (BlueMojiRichtextFacet.isMain(fn)) {
      return fn;
    }
    return undefined;
  }
  isBluemoji() {
    return !!this.bluemoji;
  }
}

export const facetSort = (a: Facet, b: Facet) => a.index.byteStart - b.index.byteStart;

export class BluemojiRichText extends RichText {
  constructor(props: RichTextProps, opts?: RichTextOpts) {
    super(props, opts);
    this.unicodeText = new UnicodeString(props.text);
    this.facets = props.facets;
    if (!this.facets?.length && props.entities?.length) {
      this.facets = entitiesToFacets(this.unicodeText, props.entities);
    }
    if (this.facets) {
      this.facets.sort(facetSort);
    }
  }
  clone() {
    return new BluemojiRichText({
      text: this.unicodeText.utf16,
      facets: cloneDeep(this.facets),
    });
  }

  *segments(): Generator<BluemojiRichTextSegment, void, void> {
    const facets = this.facets || [];
    if (!facets.length) {
      yield new BluemojiRichTextSegment(this.unicodeText.utf16);
      return;
    }

    let textCursor = 0;
    let facetCursor = 0;
    do {
      const currFacet = facets[facetCursor];
      if (textCursor < currFacet.index.byteStart) {
        yield new BluemojiRichTextSegment(
          this.unicodeText.slice(textCursor, currFacet.index.byteStart),
        );
      } else if (textCursor > currFacet.index.byteStart) {
        facetCursor++;
        continue;
      }
      if (currFacet.index.byteStart < currFacet.index.byteEnd) {
        const subtext = this.unicodeText.slice(currFacet.index.byteStart, currFacet.index.byteEnd);
        if (!subtext.trim()) {
          // dont empty string entities
          yield new BluemojiRichTextSegment(subtext);
        } else {
          yield new BluemojiRichTextSegment(subtext, currFacet);
        }
      }
      textCursor = currFacet.index.byteEnd;
      facetCursor++;
    } while (facetCursor < facets.length);
    if (textCursor < this.unicodeText.length) {
      yield new BluemojiRichTextSegment(
        this.unicodeText.slice(textCursor, this.unicodeText.length),
      );
    }
  }

  async detectFacets(agent: AtpAgent): Promise<void> {
    this.facets = await detectFacets(this.unicodeText);
    if (!this.facets) return;

    const kept: Facet[] = [];
    for (const facet of this.facets) {
      const features: Facet["features"] = [];
      for (const feature of facet.features) {
        if (BlueMojiRichtextFacet.isMain(feature)) {
          // An alias that is not one of the author's emoji (ordinary text such as
          // ":this:") is left as plain text: its facet feature is dropped.
          if (await this.hydrateEmoji(agent, feature)) features.push(feature);
          continue;
        }
        if (AppBskyRichtextFacet.isMention(feature)) {
          const did = await agent
            .resolveHandle({ handle: feature.did })
            .catch((_) => undefined)
            .then((res) => res?.data.did);
          feature.did = did || "";
        }
        features.push(feature);
      }
      if (features.length) kept.push({ ...facet, features });
    }
    this.facets = kept;
    this.facets.sort(facetSort);
  }

  /**
   * Fill in a detected `:alias:` from the author's own `blue.moji.collection.item`.
   * Returns false if it is not one of their emoji, in which case it stays text.
   * Any other failure (a network or server error) is thrown, so a composer can
   * retry rather than silently post plain text.
   */
  private async hydrateEmoji(
    agent: AtpAgent,
    feature: BlueMojiRichtextFacet.Main,
  ): Promise<boolean> {
    const { did: repo } = agent?.session || {};
    if (!repo) {
      console.error("Bluemoji facet DID is unknown");
      return false;
    }

    let rkey: string;
    try {
      rkey = aliasToRkey(feature.name);
    } catch {
      return false; // not a valid alias
    }

    let record;
    try {
      ({ data: record } = await agent.com.atproto.repo.getRecord({
        repo,
        rkey,
        collection: "blue.moji.collection.item",
      }));
    } catch (e) {
      if (isRecordNotFound(e)) return false;
      throw e;
    }

    if (!BlueMojiCollectionItem.isRecord(record.value)) return false;
    const item = record.value as unknown as BlueMojiCollectionItem.Record;
    feature.alt = item.alt;
    feature.did = repo;
    feature.formats = facetFormatsFromItem(item.formats);
    return true;
  }
}
function cloneDeep<T>(v: T): T {
  if (typeof v === "undefined") {
    return v;
  }
  return JSON.parse(JSON.stringify(v));
}

function entitiesToFacets(text: UnicodeString, entities: Entity[]): Facet[] {
  const facets: Facet[] = [];
  for (const ent of entities) {
    if (ent.type === "link") {
      facets.push({
        $type: "app.bsky.richtext.facet",
        index: {
          byteStart: text.utf16IndexToUtf8Index(ent.index.start),
          byteEnd: text.utf16IndexToUtf8Index(ent.index.end),
        },
        features: [{ $type: "app.bsky.richtext.facet#link", uri: ent.value }],
      });
    } else if (ent.type === "mention") {
      facets.push({
        $type: "app.bsky.richtext.facet",
        index: {
          byteStart: text.utf16IndexToUtf8Index(ent.index.start),
          byteEnd: text.utf16IndexToUtf8Index(ent.index.end),
        },
        features: [{ $type: "app.bsky.richtext.facet#mention", did: ent.value }],
      });
    } else if (ent.type === "bluemoji") {
      facets.push({
        $type: "app.bsky.richtext.facet",
        index: {
          byteStart: text.utf16IndexToUtf8Index(ent.index.start),
          byteEnd: text.utf16IndexToUtf8Index(ent.index.end),
        },
        features: [
          {
            $type: "blue.moji.richtext.facet",
            did: ent.did,
            name: ent.name,
            alt: ent.alt,
            formats: ent.formats,
          },
        ],
      });
    }
  }
  return facets;
}
