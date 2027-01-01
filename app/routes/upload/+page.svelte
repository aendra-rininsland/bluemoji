<script lang="ts">
  import { callXrpc, getViewer } from "$hatk/client";
  import { aliasToRkey, normalizeAlias } from "$lib/alias";
  import { provenanceError } from "$lib/provenance";
  import { classifyUpload, rawAnimationSlot } from "$lib/upload-kind";
  import ProvenanceFields from "$lib/components/ProvenanceFields.svelte";

  let { data } = $props();

  let fileInput = $state<HTMLInputElement | null>(null);
  let file = $state<File | null>(null);
  let emojiName = $state("");
  let altText = $state("");
  let license = $state("");
  let source = $state("");
  let adultOnly = $state(false);
  let asSticker = $state(true);
  // Sticker only: no 128px inline rendition, just the full-size sticker (RFC 0003 amendment)
  let stickerOnly = $state(false);
  let loading = $state(false);
  let error = $state("");
  let successUri = $state("");
  let previewUrl = $state("");

  const viewer = $derived(data.viewer);

  // RFC 0005: canonical alias + Punycode rkey preview
  const aliasCheck = $derived.by(() => {
    if (!emojiName.trim()) return { alias: "", rkey: "", error: "" };
    try {
      return { alias: normalizeAlias(emojiName), rkey: aliasToRkey(emojiName), error: "" };
    } catch (e: any) {
      return { alias: "", rkey: "", error: e.message as string };
    }
  });

  function onFileChange(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    if (f.size > 1_000_000) {
      error = "File too large (max 1 MB)";
      return;
    }
    error = "";
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    file = f;
    previewUrl = f.type.startsWith("image/") ? URL.createObjectURL(f) : "";
    if (!emojiName) {
      emojiName = f.name
        .replace(/\.[^.]+$/, "")
        .replace(/[\s:]+/g, "-")
        .toLowerCase();
    }
  }

  async function resizeCanvas(f: File, size: number): Promise<HTMLCanvasElement> {
    const bitmap = await createImageBitmap(f, { resizeWidth: size, resizeHeight: size });
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas;
  }

  function canvasToBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas export failed"))), type),
    );
  }

  function toBase64(bytes: ArrayBuffer): string {
    let binary = "";
    const chunk = 0x8000;
    const arr = new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i += chunk) {
      binary += String.fromCharCode(...arr.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function fromBase64(b64: string, type: string): Blob {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type });
  }

  async function upload() {
    const v = viewer ?? getViewer();
    if (!v || !file) return;

    loading = true;
    error = "";
    successUri = "";

    try {
      // Decide from the bytes: a browser's MIME type and the extension can't tell
      // an animated PNG, GIF or WebP from a still (an APNG saved as .png is
      // reported as image/png).
      const { kind, type } = classifyUpload(
        new Uint8Array(await file.arrayBuffer()),
        file.name,
        file.type,
      );
      const wantSticker = asSticker || stickerOnly;
      if (stickerOnly && kind === "lottie") {
        throw new Error(
          "Lottie animations can't be uploaded as sticker only yet: untick it to upload an emoji",
        );
      }

      // A sticker-only item keeps `formats` empty: the key is required, its slots are not
      const formats: Record<string, unknown> = {
        $type: "blue.moji.collection.item#formats_v1",
      };
      if (!stickerOnly) {
        const { blob: original } = await callXrpc("dev.hatk.uploadBlob", file);
        formats.original = original;
      }

      let stickerFormats: Record<string, unknown> | undefined;

      if (kind === "lottie") {
        // The lottie blob IS the original for Lottie files
        formats.lottie = formats.original;
      } else {
        const canvas = stickerOnly ? null : await resizeCanvas(file, 128);
        if (canvas) {
          // Static PNG fallback — always useful, canvas gives first frame for APNG
          const pngBlob = await canvasToBlob(canvas, "image/png");
          const { blob: png128 } = await callXrpc("dev.hatk.uploadBlob", pngBlob);
          formats.png_128 = png128;
        }

        if (kind === "animated") {
          // Transcode (GIF, APNG or animated WebP) to properly-sized animated WebP
          // server-side (ffmpeg, or sharp for WebP)
          // rather than storing the raw, unresized original — imgproxy
          // can't resize APNG on demand (RFC 0001 / imgproxy#1222), and the
          // old behaviour uploaded the source file byte-for-byte regardless
          // of its actual dimensions.
          try {
            const data = toBase64(await file.arrayBuffer());
            const { webp128, webp512 } = await callXrpc("blue.moji.collection.transcodeAnimation", {
              data,
            });
            if (!stickerOnly) {
              const { blob: webp128Blob } = await callXrpc(
                "dev.hatk.uploadBlob",
                fromBase64(webp128, "image/webp"),
              );
              formats.webp_128 = webp128Blob;
            }
            if (wantSticker && webp512) {
              const stickerBlob = fromBase64(webp512, "image/webp");
              if (stickerBlob.size <= 512_000) {
                const { blob: webp512Blob } = await callXrpc("dev.hatk.uploadBlob", stickerBlob);
                stickerFormats = {
                  $type: "blue.moji.collection.item#stickerFormats_v0",
                  webp_512: webp512Blob,
                };
              }
            }
          } catch (transcodeErr) {
            // A sticker-only item has nowhere to put a raw animation
            if (stickerOnly)
              throw new Error(
                "Couldn't convert this animation to a sticker. Try again, or upload it as an emoji.",
              );
            // Fall back to the old raw-upload behaviour rather than hard-
            // failing the whole upload if the transcode pipeline is down.
            console.error(
              "Animation transcode failed, falling back to the raw animated upload",
              transcodeErr,
            );
            const rawType = type === "image/png" ? "image/apng" : (type ?? "image/apng");
            const rawBlob = new Blob([await file.arrayBuffer()], { type: rawType });
            const { blob: rawAnimation } = await callXrpc("dev.hatk.uploadBlob", rawBlob);
            formats[rawAnimationSlot(type)] = rawAnimation;
          }
        } else if (type === "image/webp" && canvas) {
          const webpBlob = await canvasToBlob(canvas, "image/webp");
          const { blob: webp128 } = await callXrpc("dev.hatk.uploadBlob", webpBlob);
          formats.webp_128 = webp128;
        }
      }

      // Static raster sticker rendition (skipped when the animated transcode
      // already produced the sticker; an animation whose 512px version was too
      // big still gets a still sticker from its first frame)
      if (wantSticker && !stickerFormats && kind !== "lottie") {
        const canvas512 = await resizeCanvas(file, 512);
        const sticker = await canvasToBlob(canvas512, "image/png");
        if (sticker.size <= 512_000) {
          const { blob: png512 } = await callXrpc("dev.hatk.uploadBlob", sticker);
          stickerFormats = {
            $type: "blue.moji.collection.item#stickerFormats_v0",
            png_512: png512,
          };
        }
      }
      if (stickerOnly && !stickerFormats) {
        throw new Error(
          "This image is too big for a sticker (512 KB at 512px). Try a smaller or simpler image.",
        );
      }

      const alias = normalizeAlias(emojiName);
      const result = await callXrpc("blue.moji.collection.putItem", {
        repo: v.did,
        item: {
          name: `:${alias}:`,
          alt: altText || undefined,
          license: license.trim() || undefined,
          source: source.trim() || undefined,
          createdAt: new Date().toISOString(),
          adultOnly,
          formats,
          ...(stickerFormats ? { stickerFormats } : {}),
        } as any,
      });

      successUri = result.uri;
      file = null;
      emojiName = "";
      altText = "";
      adultOnly = false;
      // A batch of uploads usually shares a license, but each has its own source
      source = "";
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        previewUrl = "";
      }
      if (fileInput) fileInput.value = "";
    } catch (e: any) {
      error = e.message ?? "Upload failed";
    } finally {
      loading = false;
    }
  }
</script>

<main style="max-width: 600px; margin: 0 auto; padding: 2rem;">
  <h1 style="margin-bottom: 1.5rem;">
    <a href="/" style="color: inherit;">bluemoji</a>
    <span style="color: var(--muted); font-weight: 400;">› upload</span>
  </h1>

  <p style="margin-bottom: 1rem; font-size: 0.875rem; color: var(--muted);">
    Have a lot to add? <a href="/import">Import in bulk</a> from a zip file or a Mastodon server.
  </p>

  <form
    onsubmit={(e) => {
      e.preventDefault();
      upload();
    }}
    style="display: flex; flex-direction: column; gap: 1.25rem;"
  >
    <!-- File picker -->
    <div>
      <label for="file" style="display: block; margin-bottom: 0.375rem; font-weight: 500;">
        Emoji file
      </label>
      <input
        bind:this={fileInput}
        id="file"
        type="file"
        accept="image/png,image/apng,image/gif,image/webp,application/json,.lottie"
        onchange={onFileChange}
        required
        style="display: block; width: 100%;"
      />
      <p style="margin-top: 0.25rem; font-size: 0.875rem; color: var(--muted);">
        PNG, APNG, WebP, or Lottie — max 1 MB
      </p>
    </div>

    <!-- Preview -->
    {#if previewUrl && file}
      <div
        style="display: flex; align-items: center; gap: 1rem; padding: 0.75rem 1rem; border: 1px solid var(--border); border-radius: 6px;"
      >
        <img
          src={previewUrl}
          alt="preview"
          style="width: 64px; height: 64px; object-fit: contain; image-rendering: pixelated; border-radius: 4px; background: repeating-conic-gradient(#ddd 0% 25%, #fff 0% 50%) 0 0 / 16px 16px;"
        />
        <div style="overflow: hidden;">
          <p
            style="font-family: var(--mono); font-size: 0.875rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"
          >
            {file.name}
          </p>
          <p style="font-size: 0.875rem; color: var(--muted);">
            {(file.size / 1024).toFixed(1)} KB · {file.type || "unknown type"}
          </p>
        </div>
      </div>
    {/if}

    <!-- Name -->
    <div>
      <label for="name" style="display: block; margin-bottom: 0.375rem; font-weight: 500;">
        Name
      </label>
      <div style="display: flex; align-items: stretch;">
        <span
          style="padding: 0.5rem 0.625rem; border: 1px solid var(--border); border-right: none; border-radius: 4px 0 0 4px; color: var(--muted); background: var(--border); font-family: var(--mono); line-height: 1.5;"
        >
          :
        </span>
        <input
          id="name"
          type="text"
          bind:value={emojiName}
          placeholder="emoji-name"
          required
          style="flex: 1; padding: 0.5rem; border: 1px solid var(--border); border-radius: 0; font-family: var(--mono); background: var(--bg); color: var(--text); min-width: 0;"
        />
        <span
          style="padding: 0.5rem 0.625rem; border: 1px solid var(--border); border-left: none; border-radius: 0 4px 4px 0; color: var(--muted); background: var(--border); font-family: var(--mono); line-height: 1.5;"
        >
          :
        </span>
      </div>
      {#if aliasCheck.error}
        <p style="margin-top: 0.25rem; font-size: 0.875rem; color: var(--danger);">
          {aliasCheck.error}
        </p>
      {:else if aliasCheck.rkey && aliasCheck.rkey !== aliasCheck.alias}
        <p style="margin-top: 0.25rem; font-size: 0.875rem; color: var(--muted);">
          :{aliasCheck.alias}: — stored as <code>{aliasCheck.rkey}</code>
        </p>
      {:else}
        <p style="margin-top: 0.25rem; font-size: 0.875rem; color: var(--muted);">
          Any language or emoji works — no spaces or colons
        </p>
      {/if}
    </div>

    <!-- Alt text -->
    <div>
      <label for="alt" style="display: block; margin-bottom: 0.375rem; font-weight: 500;">
        Alt text
        <span style="font-weight: 400; color: var(--muted);">(optional)</span>
      </label>
      <input
        id="alt"
        type="text"
        bind:value={altText}
        placeholder="Describe the emoji for screen readers"
        style="width: 100%; padding: 0.5rem; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--text);"
      />
    </div>

    <ProvenanceFields bind:license bind:source disabled={loading} idPrefix="upload" />

    <!-- Sticker -->
    <label
      style="display: flex; align-items: center; gap: 0.5rem; cursor: {stickerOnly
        ? 'default'
        : 'pointer'}; user-select: none; opacity: {stickerOnly ? 0.5 : 1};"
    >
      <input type="checkbox" bind:checked={asSticker} disabled={stickerOnly} />
      Also generate a full-size sticker (512px, shareable as a post attachment)
    </label>

    <label
      style="display: flex; align-items: flex-start; gap: 0.5rem; cursor: pointer; user-select: none;"
    >
      <input type="checkbox" bind:checked={stickerOnly} style="margin-top: 0.25rem;" />
      <span>
        Sticker only
        <span style="display: block; font-size: 0.8125rem; color: var(--muted);">
          For art too detailed to shrink to an emoji. No 128px version is made, so it won't show up
          in :emoji: autocomplete or reactions.
        </span>
      </span>
    </label>

    <!-- Adult only -->
    <label
      style="display: flex; align-items: center; gap: 0.5rem; cursor: pointer; user-select: none;"
    >
      <input type="checkbox" bind:checked={adultOnly} />
      Mark as adult-only content
    </label>

    <div>
      <button
        type="submit"
        disabled={loading || !file || !!aliasCheck.error || !!provenanceError(license, source)}
        style="padding: 0.5rem 1.25rem; background: var(--accent); color: #fff; border: none; border-radius: 4px; font-size: 1rem; cursor: pointer; opacity: {loading ||
        !file ||
        aliasCheck.error ||
        provenanceError(license, source)
          ? 0.5
          : 1};"
      >
        {loading ? "Uploading…" : stickerOnly ? "Upload sticker" : "Upload emoji"}
      </button>
    </div>
  </form>

  {#if error}
    <p style="margin-top: 1rem; color: var(--danger);">{error}</p>
  {/if}

  {#if successUri}
    <div
      style="margin-top: 1rem; padding: 0.75rem 1rem; border: 1px solid var(--border); border-radius: 6px;"
    >
      <p style="color: green; margin-bottom: 0.375rem;">Emoji uploaded successfully.</p>
      <code style="font-size: 0.8125rem; color: var(--muted); word-break: break-all;">
        {successUri}
      </code>
    </div>
  {/if}
</main>
