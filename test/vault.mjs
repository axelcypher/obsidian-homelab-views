// Loads source modules for a test and works the forms of the lyrics card.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));

/**
 * The given source modules as one, with the in-memory Obsidian of test/stubs (its App, TFile, notices …
 * are exported too). "./src/x as Name" also gives the default export of a module.
 */
export async function loadSource(...modules) {
	// The sources know a browser's window and input class.
	globalThis.window ??= globalThis;
	globalThis.HTMLInputElement ??= class {};
	// A file instead of a data: URL, so that a failure names a line and not the whole bundle.
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hv-test-"));
	const outfile = path.join(dir, "bundle.mjs");
	try {
		await build({
			stdin: {
				contents: [...modules, "obsidian"]
					.map((m) => m.split(" as "))
					.map(([from, name]) => `export * from "${from}";${name ? ` export { default as ${name} } from "${from}";` : ""}`)
					.join("\n"),
				resolveDir: root,
			},
			bundle: true,
			format: "esm",
			platform: "neutral",
			target: "es2020",
			mainFields: ["module", "main"],
			alias: { obsidian: path.join(root, "test/stubs/obsidian-vault.mjs") },
			outfile,
		});
		return await import(pathToFileURL(outfile).href);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

/** Waits until the reads and writes that a click started are through (promise chains without timers). */
export async function settled() {
	for (let i = 0; i < 3; i++) await new Promise((done) => setImmediate(done));
}

/** Fills the open form by its labels and presses one of its buttons. */
export async function answer(app, button, values = {}) {
	await settled();
	const form = app.dialogs.at(-1);
	if (!form) throw new Error("no form is open");
	const elements = form.contentEl.all();
	for (const [label, value] of Object.entries(values)) {
		const row = elements.find((e) => e.children[0]?.tag === "label" && e.children[0].text === label);
		if (!row) throw new Error(`the form has no field ${label}`);
		row.children.find((e) => ["input", "textarea", "select"].includes(e.tag)).value = value;
	}
	const b = elements.find((e) => e.tag === "button" && e.text === button);
	if (!b) throw new Error(`the form has no button ${button}`);
	b.fire("click");
	await settled();
}
