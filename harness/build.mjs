// Builds the visual test harness into harness/out/: fixtures (YAML frontmatter
// parsed with js-yaml) + renderers bundled with esbuild + plugin styles.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import yaml from "js-yaml";
import { headingsOf } from "./headings.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });

const fixtures = path.join(here, "fixtures");
const records = fs
	.readdirSync(fixtures)
	.filter((f) => f.endsWith(".md"))
	.sort()
	.map((f) => {
		const text = fs.readFileSync(path.join(fixtures, f), "utf8");
		const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
		return { path: f, frontmatter: m ? yaml.load(m[1]) : null, headings: headingsOf(text) };
	});

// homelab-tree blocks of the fixtures (the tree block reads its own source, not the frontmatter).
const trees = [];
for (const f of fs.readdirSync(fixtures).filter((f) => f.endsWith(".md")).sort()) {
	const text = fs.readFileSync(path.join(fixtures, f), "utf8");
	for (const m of text.matchAll(/^```homelab-tree\r?\n([\s\S]*?)^```/gm)) trees.push({ path: f, source: m[1] });
}

// homelab-flow blocks of the fixtures.
const flows = [];
for (const f of fs.readdirSync(fixtures).filter((f) => f.endsWith(".md")).sort()) {
	const text = fs.readFileSync(path.join(fixtures, f), "utf8");
	for (const m of text.matchAll(/^```homelab-flow\r?\n([\s\S]*?)^```/gm)) flows.push({ path: f, source: m[1] });
}

// Table cards of the fixtures, with the heading above each block.
const TABLE_LANGS = "toc|facts|fields|tools|parts|versions|steps|compare|decisions|problems|commands";
const tables = [];
for (const f of fs.readdirSync(fixtures).filter((f) => f.endsWith(".md")).sort()) {
	const text = fs.readFileSync(path.join(fixtures, f), "utf8");
	const re = new RegExp("^```(homelab-(?:" + TABLE_LANGS + "))\\r?\\n([\\s\\S]*?)^```", "gm");
	for (const m of text.matchAll(re)) {
		const before = text.slice(0, m.index).split(/\r?\n/).reverse().find((l) => /^#{2,3} /.test(l));
		tables.push({ path: f, lang: m[1], source: m[2], heading: before ? before.replace(/^#+ /, "") : undefined });
	}
}

// Learning notes (cssclasses: [learning]): the harness renders their headings, paragraphs and tables.
const learning = [];
for (const f of fs.readdirSync(fixtures).filter((f) => f.endsWith(".md")).sort()) {
	const text = fs.readFileSync(path.join(fixtures, f), "utf8");
	if (/^cssclasses: \[learning\]$/m.test(text)) learning.push({ path: f, text: text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "") });
}

// Note texts with homelab-firewall blocks (the collection view reads the blocks of all fixtures).
const texts = [];
for (const f of fs.readdirSync(fixtures).filter((f) => f.endsWith(".md")).sort()) {
	const text = fs.readFileSync(path.join(fixtures, f), "utf8");
	if (text.includes("```homelab-firewall")) texts.push({ path: f, text });
}

// Notes with suno/lyrics blocks (the song cards read the whole note).
const songs = [];
for (const f of fs.readdirSync(fixtures).filter((f) => f.endsWith(".md")).sort()) {
	const text = fs.readFileSync(path.join(fixtures, f), "utf8");
	if (/^```(suno|lyrics)\b/m.test(text)) songs.push({ path: f, text });
}
for (const f of fs.readdirSync(fixtures).filter((f) => /\.(svg|png|jpe?g)$/i.test(f))) fs.copyFileSync(path.join(fixtures, f), path.join(out, f));

// Doku-Navigation: every _nav.md under harness/nav/ is one set.
const navs = [];
const navDir = path.join(here, "nav");
for (const d of fs.readdirSync(navDir).sort()) {
	const f = path.join(navDir, d, "_nav.md");
	if (fs.existsSync(f)) navs.push({ path: `${d}/_nav.md`, text: fs.readFileSync(f, "utf8") });
}

await esbuild.build({
	entryPoints: [path.join(here, "harness.ts")],
	bundle: true,
	format: "iife",
	target: "es2020",
	outfile: path.join(out, "harness.js"),
	define: { __RECORDS__: JSON.stringify(records), __TREES__: JSON.stringify(trees), __FLOWS__: JSON.stringify(flows), __TEXTS__: JSON.stringify(texts), __NAVS__: JSON.stringify(navs), __TABLES__: JSON.stringify(tables), __SONGS__: JSON.stringify(songs), __LEARNING__: JSON.stringify(learning) },
	logLevel: "warning",
});

fs.copyFileSync(path.join(root, "styles.css"), path.join(out, "styles.css"));
fs.copyFileSync(path.join(here, "obsidian.css"), path.join(out, "obsidian.css"));
// HV_APP_CSS=<Obsidian app.css>: pages with ?app=1 use Obsidian's own styles (not part of the repo).
if (process.env.HV_APP_CSS) fs.copyFileSync(process.env.HV_APP_CSS, path.join(out, "obsidian-app.css"));
fs.writeFileSync(
	path.join(out, "index.html"),
	`<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Homelab Views – Harness</title>
<link rel="stylesheet" href="obsidian.css">
<link rel="stylesheet" href="styles.css">
</head>
<body>
<div class="markdown-reading-view"><div id="page" class="markdown-preview-view markdown-rendered is-readable-line-width"></div></div>
<script src="harness.js"></script>
</body>
</html>
`,
);
console.log(`harness: ${records.length} fixtures, ${trees.length} trees → ${path.relative(root, out)}/index.html`);
