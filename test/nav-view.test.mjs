import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));

async function load() {
	const out = await build({
		entryPoints: [root + "src/nav/view.ts"],
		bundle: true,
		write: false,
		format: "esm",
		platform: "neutral",
		target: "es2020",
		alias: { obsidian: root + "test/stubs/obsidian.mjs" },
	});
	return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
}

test("the nav view can be constructed the way Obsidian does it", async () => {
	const { DocNavView } = await load();
	const nav = { cfg: { viewType: "axlc-test-doc-nav", prefix: "hv" }, views: new Set() };
	const view = new DocNavView({ app: {} }, nav);
	assert.equal(view.getViewType(), "axlc-test-doc-nav");
	assert.equal(view.containerEl.attrs["data-type"], "axlc-test-doc-nav");
});

test("one panel per set: older panels take a set, new sets get a tab, removed sets close", async () => {
	const { DocNav } = await load();
	const leaves = [];
	const mkLeaf = (state) => {
		const leaf = {
			vs: { type: "nav", state },
			getViewState: () => leaf.vs,
			setViewState: async (vs) => void (leaf.vs = vs),
			detach: () => leaves.splice(leaves.indexOf(leaf), 1),
		};
		leaves.push(leaf);
		return leaf;
	};
	const workspace = {
		getLeavesOfType: () => leaves.filter((l) => l.vs.type === "nav"),
		getLeftLeaf: () => mkLeaf(undefined),
		getActiveFile: () => null,
		revealLeaf: async () => {},
	};
	const plugin = { app: { workspace }, manifest: { id: "axlc-homelab-views" } };
	const nav = new DocNav(plugin, { viewType: "nav", prefix: "hv", enabled: () => true, follow: () => true, isPrivate: () => false });
	const set = (path, order) => ({ path, title: path, folder: path.split("/")[0], order, sections: [], issues: [] });
	nav.sets.set("a/_nav.md", set("a/_nav.md", 1));
	nav.sets.set("b/_nav.md", set("b/_nav.md", 2));
	mkLeaf({ nav: { set: "a/_nav.md" } }); // panel of 1.15.x: shows a, keeps it
	mkLeaf({}); // panel without a set: takes b
	mkLeaf({ nav: { set: "a/_nav.md" } }); // second panel of a: closes
	await nav.syncLeaves("all");
	assert.deepEqual(leaves.map((l) => l.vs.state.nav.set), ["a/_nav.md", "b/_nav.md"]);
	nav.sets.set("c/_nav.md", set("c/_nav.md", 3));
	nav.sets.delete("a/_nav.md");
	await nav.syncLeaves("all");
	assert.deepEqual(leaves.map((l) => l.vs.state.nav.set).sort(), ["b/_nav.md", "c/_nav.md"]);
	// A panel the user closed stays closed when sets change; a new set still gets one, "open" brings all back.
	leaves.find((l) => l.vs.state.nav.set === "b/_nav.md").detach();
	nav.sets.set("d/_nav.md", set("d/_nav.md", 4));
	await nav.syncLeaves("new");
	assert.deepEqual(leaves.map((l) => l.vs.state.nav.set).sort(), ["c/_nav.md", "d/_nav.md"]);
	await nav.syncLeaves("all");
	assert.deepEqual(leaves.map((l) => l.vs.state.nav.set).sort(), ["b/_nav.md", "c/_nav.md", "d/_nav.md"]);
});
