import { defineConfig } from "vite";
import { resolve } from "node:path";
import dts from "vite-plugin-dts";

// Library-mode build with one entry point per compiled subpath in
// package.json's "exports" (the React Native picker ships as raw .tsx instead,
// for Metro to transpile). ESM only — the previously-published package's
// "require" condition already pointed at .cjs files that were never actually
// built, so there is no real CJS contract to preserve.
export default defineConfig({
  plugins: [
    dts({
      tsconfigPath: "./tsconfig.json",
      outDir: "dist/types",
      rollupTypes: false,
    }),
  ],
  build: {
    lib: {
      entry: {
        index: resolve(__dirname, "src/index.ts"),
        facet: resolve(__dirname, "src/facet/index.ts"),
        render: resolve(__dirname, "src/render/index.ts"),
        "img-proxy": resolve(__dirname, "src/img-proxy/index.ts"),
        verify: resolve(__dirname, "src/verify/index.ts"),
        // Browser-only (they extend HTMLElement), so never re-exported from index.
        picker: resolve(__dirname, "src/components/webcomponent/picker.ts"),
        webcomponent: resolve(__dirname, "src/components/webcomponent/webcomponent.ts"),
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    rollupOptions: {
      // Never bundle dependencies into the published package.
      external: [
        "@atproto/api",
        "@atproto/api/src/rich-text/detection",
        "@atproto/api/src/rich-text/unicode",
        "@atproto/lexicon",
        "@atproto/xrpc",
        "@dotlottie/dotlottie-js",
        "@lottiefiles/dotlottie-react",
        "@lottiefiles/dotlottie-web",
        "lottie-react-native",
        "multiformats/cid",
        "react",
        "react-native",
        "upng-js",
      ],
    },
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
  },
});
