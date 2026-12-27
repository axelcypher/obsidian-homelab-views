// Read-only sets of the docs navigation: which mode a tab gets (src/nav/readonly.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));

async function setup() {
	const out = await build({
		stdin: { contents: 'export * from "./src/nav/readonly"; export { MarkdownView } from "obsidian";', resolveDir: root, loader: "ts" },
		bundle: true,
		write: false,
		format: "esm",
		platform: "neutral",
		target: "es2020",
		alias: { obsidian: root + "test/stubs/obsidian.mjs" },
	});
	const code = out.outputFiles[0].text + `\n// ${Math.random()}`;
	const { ReadOnlyNotes, MarkdownView } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
	// Like Obsidian: a state without a mode keeps the mode of the tab.
	MarkdownView.prototype.setState = async function (s) {
		if (s.file) this.file = { path: s.file };
		if (s.mode) this.mode = s.mode;
		if (typeof s.source === "boolean") this.source = s.source;
	};
	MarkdownView.prototype.getMode = function () { return this.mode; };
	MarkdownView.prototype.getState = function () { return { file: this.file?.path, mode: this.mode, source: this.source }; };
	const view = Object.assign(new MarkdownView(), { mode: "source", source: false, modeButtonEl: { style: {} } });
	const leaf = { view, getViewState: () => ({ type: "markdown", state: view.getState() }), setViewState: (v) => view.setState(v.state, {}) };
	const lock = { on: true };
	const notes = new ReadOnlyNotes({ workspace: { iterateAllLeaves: (run) => run(leaf) } }, (path) => lock.on && path.startsWith("L/"));
	const original = MarkdownView.prototype.setState;
	notes.load();
	const open = async (state) => {
		await view.setState(state, {});
		return view.mode;
	};
	return { MarkdownView, view, lock, notes, original, open };
}

test("a read-only note stays in reading view, the next note is editable again", async () => {
	const { view, open } = await setup();
	assert.equal(await open({ file: "O/a.md" }), "source");
	assert.equal(await open({ file: "L/a.md" }), "preview");
	assert.equal(view.modeButtonEl.style.display, "none");
	assert.equal(await open({ file: "L/a.md", mode: "source", source: true }), "preview", "button and command");
	assert.equal(await open({ file: "L/b.md" }), "preview");
	assert.equal(await open({ file: "O/a.md" }), "source");
	assert.equal(view.source, false, "Live Preview, not the source");
	assert.equal(view.modeButtonEl.style.display, "");
});

test("a tab the user reads in stays in reading view, the history brings its own mode", async () => {
	const { open } = await setup();
	await open({ file: "O/a.md", mode: "preview" });
	await open({ file: "L/a.md" });
	assert.equal(await open({ file: "O/b.md" }), "preview");
	await open({ file: "L/a.md" });
	assert.equal(await open({ file: "O/a.md", mode: "source" }), "source");
});

test("open tabs follow the setting, unloading gives the mode and Obsidian's method back", async () => {
	const { MarkdownView, view, lock, notes, original, open } = await setup();
	lock.on = false;
	await open({ file: "L/a.md" });
	assert.equal(view.mode, "source");
	lock.on = true;
	notes.apply();
	assert.equal(view.mode, "preview");
	lock.on = false;
	notes.unload();
	assert.equal(view.mode, "source");
	assert.equal(MarkdownView.prototype.setState, original);
});
