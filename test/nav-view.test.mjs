import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));

test("the nav view can be constructed the way Obsidian does it", async () => {
	const out = await build({
		entryPoints: [root + "src/nav/view.ts"],
		bundle: true,
		write: false,
		format: "esm",
		platform: "neutral",
		target: "es2020",
		alias: { obsidian: root + "test/stubs/obsidian.mjs" },
	});
	const url = "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64");
	const { DocNavView } = await import(url);
	const nav = { cfg: { viewType: "axlc-test-doc-nav", prefix: "hv" }, views: new Set() };
	const view = new DocNavView({ app: {} }, nav);
	assert.equal(view.getViewType(), "axlc-test-doc-nav");
	assert.equal(view.containerEl.attrs["data-type"], "axlc-test-doc-nav");
});
