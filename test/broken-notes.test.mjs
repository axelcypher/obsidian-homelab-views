// Whatever stands in a note: one wrong value or line must not hide the rest of the note or other
// notes, and text from a note stays text. The cards are drawn into the page of test/stubs/dom.mjs.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fixtureRecords, y } from "./helpers.mjs";
import { Element } from "./stubs/dom.mjs";
import { loadSource } from "./vault.mjs";

const views = ["card", "backups", "schedule", "tasks", "app", "energy", "ha", "monitoring", "network", "options", "tree", "tables", "firewall", "flow", "song"];
const c = await loadSource("./src/core", ...views.map((v) => `./src/render/${v}`));

const env = {
	now: Date.parse("2026-11-26T15:00:00+01:00"),
	displayTz: "Europe/Berlin",
	link(parent, target, text) {
		const a = parent.ownerDocument.createElement("a");
		a.textContent = text ?? target.name;
		return parent.appendChild(a);
	},
	bindOpen() {},
	icon() {},
	copy: async () => {},
};
const draw = (render) => {
	const page = new Element("div");
	render(page);
	return page;
};
/** The cards of all notes and every view that lists their data (the timeline is slow, so only when asked for). */
const drawAll = (index, timeline = true) =>
	draw((page) => {
		for (const [path, data] of index.byNote) c.renderNoteCard(page, { note: c.noteRef(path), ...data }, index, env, {});
		c.renderBackups(page, index.backups, env, c.backupsOptions(null).opts, {});
		if (timeline) c.renderSchedule(page, index.backups, env, c.scheduleOptions(null).opts, {}, index.tasks);
		c.renderTasks(page, index.tasks, env, c.tasksOptions(null).opts, {});
		c.renderApps(page, index.apps, index, env, c.appsOptions(null).opts, {});
		c.renderEnergy(page, index.energy, index, env, c.energyOptions(null).opts, {});
		c.renderHa(page, index.ha, index, env, c.haOptions(null).opts, {});
		c.renderNetwork(page, index.network, index, env, c.networkOptions(null).opts, {});
		for (const ansicht of c.MONITORING_VIEWS) c.renderMonitoring(page, index, env, c.monitoringOptions({ ansicht }).opts, {});
	});

/** Every place inside a value, as a list of keys. */
function places(node, path = []) {
	const inner = node && typeof node === "object" ? Object.keys(node).flatMap((k) => places(node[k], [...path, k])) : [];
	return path.length ? [path, ...inner] : inner;
}
/** A copy with another value at one place; `undefined`: without this place. */
function withValue(node, path, value) {
	const copy = structuredClone(node);
	const [parent, key] = [path.slice(0, -1).reduce((o, k) => o[k], copy), path.at(-1)];
	if (value !== undefined) parent[key] = value;
	else if (Array.isArray(parent)) parent.splice(key, 1);
	else delete parent[key];
	return copy;
}
const records = fixtureRecords().filter((r) => c.hasHomelabData(r.frontmatter));
/** One example of each field: list positions do not count. */
const fields = (() => {
	const seen = new Map();
	for (const record of records) for (const path of places(record.frontmatter)) seen.set(path.map((k) => (/^\d+$/.test(k) ? "#" : k)).join("."), { record, path });
	return [...seen.values()];
})();

/** Would do harm as HTML and as the address of a link. */
const SCRIPT = "javascript:alert('<img src=x onerror=alert(1)>')";
/** Values nobody meant to write; `undefined`: forgotten. */
const NONSENSE = [undefined, null, SCRIPT, [null], { a: { b: [] } }];
/** Clicking a link of a card must never run a script. */
function assertSafeLinks(page, what) {
	for (const e of page.all()) if (e.attrs.href !== undefined) assert.match(e.attrs.href, /^(https?:\/\/|mailto:)/, what);
}

describe("frontmatter with one wrong or missing value", () => {
	test("every view still draws, other notes stay complete, links stay web links", () => {
		const GOOD = { path: "gut.md", frontmatter: y("app: {schema: 1, name: gut, status: running, platform: k3s}") };
		assert.ok(fields.length > 300, "the example notes cover the fields");
		for (const { record, path } of fields)
			for (const value of NONSENSE) {
				const what = `${record.path} ${path.join(".")} = ${JSON.stringify(value)}`;
				const index = c.buildIndex([{ ...record, frontmatter: withValue(record.frontmatter, path, value) }, GOOD]);
				assert.equal(index.byNote.get("gut.md").apps[0].block.name, "gut", what);
				let page;
				assert.doesNotThrow(() => (page = drawAll(index, ["backup", "tasks"].includes(path[0]))), what);
				assertSafeLinks(page, what);
			}
	});

	test("a block that is no block at all shows up with its problem", () => {
		for (const key of ["backup", "network-flow", "tasks", "app", "energy", "ha", "ha-registry", "monitoring", "stoerung", "alarmregeln"])
			for (const value of ["Text", 5, {}, [null], ["Text"]]) {
				const index = c.buildIndex([{ path: "a.md", frontmatter: { [key]: value } }]);
				const [data] = index.byNote.values();
				const issues = Object.values(data).flat().flatMap((e) => e.issues ?? []);
				assert.ok(issues.length, `${key}: ${JSON.stringify(value)}`);
				const text = drawAll(index).textContent;
				assert.ok(issues.some((i) => text.includes(i.message)), `${key}: ${JSON.stringify(value)} is not named on the card`);
			}
	});
});

describe("music cards with one wrong or missing value", () => {
	const song = { target: undefined, tracks: [], revisions: [], out: [], in: [] };
	const cards = {
		persona: [
			{ name: "A", original: "B", kurz: "c", fans: "d", stimme: { clean: "e" }, farben: ["Rot #c0582b"], zitat: "f", album: "[[G|H]]", "suno-style": "i", status: "j", weitere: { k: "l" } },
			(page, raw) => c.parsePersona(raw).persona && c.renderPersona(page, c.parsePersona(raw).persona, c.parsePersona(raw).issues, env, "side"),
		],
		album: [
			{ titel: "A", typ: "ep", erschienen: "2026-12-16", interpret: "[[B]]", kurz: "c", farben: ["Rot #c0582b"], links: { d: "https://example.test/a" }, weitere: { e: "f" } },
			(page, raw) => c.parseAlbum(raw).album && c.renderAlbum(page, c.parseAlbum(raw).album, c.parseAlbum(raw).issues, env, "side", []),
		],
		songkarte: [
			{ art: "a", kurz: "b", verbindungen: ["[[C]]", { song: "[[D|E]]", art: "f", notiz: "g" }], revisionen: [{ version: 2, datum: "2026-12-17", notiz: "h" }], notizen: ["i"], abschnitte: { j: "k" } },
			(page, raw) => c.parseSongCard(raw).card && c.renderSongCard(page, c.parseSongCard(raw).card, c.parseSongCard(raw).issues, env, "side", { title: "A", ...song }),
		],
		suno: [
			{ style: "a", text: "[Verse]\nb", exclude: "c", model: "v5", weirdness: 40, persona: "[[D]]", referenz: "https://example.test/a", "take-id": "e", anmerkungen: [{ id: "a1", zeile: "b", art: "kommentar", notiz: "f" }] },
			(page, raw) => c.renderSuno(page, c.parseSuno(raw).block, c.parseSuno(raw).issues, "A", { text: "b", own: true }, env),
		],
		bildprompt: [
			{ prompt: "a", titel: "b", format: "3:2", negativ: "c", persona: "[[D]]", bilder: ["[[E.png]]"], status: "f" },
			(page, raw) => c.renderImagePrompt(page, c.parseImagePrompt(raw, "a").block, c.parseImagePrompt(raw, "a").issues, "A", env),
		],
		annotationen: [
			{
				anmerkungen: [{ id: "a1", zeile: "I dance", nr: 1, stelle: "dance", treffer: 1, art: "vorschlag", ersatz: "b", status: "offen", datum: "2026-07-01" }, { zeile: "I dance", bis: "I sing", art: "stilmittel", typ: "c" }],
				gliederung: [{ zeile: "I dance", nr: 1, teil: "d", vorher: ["e"] }],
				reime: [{ zeile: "I dance", reim: "A" }],
				klang: [{ id: "k1", art: "f", laut: "g", stellen: [{ zeile: "I dance", stelle: "dance" }] }],
				betonung: [{ zeile: "I dance", muster: "x/", silben: ["dan|ce"] }],
			},
			(page, raw) => {
				const { notes, issues } = c.parseLyricsNotes(raw);
				const everything = Object.fromEntries(Object.keys(c.LYRICS_VIEW_OFF).map((k) => [k, true]));
				c.renderLyrics(page, "[Verse 1]\nI dance\nI sing", "A", env, undefined, everything, () => {}, notes, undefined, issues, {});
				c.renderAnnotationsBlock(page, notes, issues, true, env);
			},
		],
	};
	for (const [name, [example, render]] of Object.entries(cards))
		test(name, () => {
			for (const path of places(example))
				for (const value of [...NONSENSE, 0, []]) {
					const what = `${path.join(".")} = ${JSON.stringify(value)}`;
					let page;
					assert.doesNotThrow(() => (page = draw((p) => render(p, withValue(example, path, value)))), what);
					assertSafeLinks(page, what);
				}
		});
});

describe("code blocks: an option or a line nobody can read leaves the rest standing", () => {
	const LINES = ["|", " | | ", SCRIPT, "[x](javascript:alert`1`)", `[[${SCRIPT}|x]]`, "[[", "`", "\\", "#", "@", "!", "->", "~~~", "\t\t\ttief"];
	// Each draws a block and gives back what the notice above the card says about the options.
	const table = (kind) => (page, raw, body) => {
		const { opts, problems } = c.tableOptions(kind, raw);
		c.renderTable(page, c.parseTable(kind, body, opts), opts, env, {});
		return problems;
	};
	const blocks = {
		tree: [
			["title", "mono", "categories", "legend"],
			(page, raw, body) => {
				const { opts, problems } = c.treeOptions(raw);
				c.renderTree(page, c.parseTree(body, opts), opts, env, {});
				return problems;
			},
		],
		firewall: [
			["title", "interface", "groups", "group", "disabled"],
			(page, raw, body) => {
				const { opts, problems } = c.firewallOptions(raw, false);
				const { rules, issues } = c.parseFirewall(body, opts, 1);
				c.renderFirewallBlock(page, rules, issues, c.buildIndex([]), env, opts, {});
				return problems;
			},
			["1 | TCP | PASS | any > erster:443 @WEB", "2 | TCP | PASS | any > zweiter:443 @WEB"],
		],
		...Object.fromEntries(c.TABLE_KINDS.map((kind) => [kind, [["title", "columns", "layout", "chosen", "prefix", "start"], table(kind)]])),
	};
	for (const [name, [options, render, good = ["erster | a | b", "zweiter | a | b"]]] of Object.entries(blocks))
		test(name, () => {
			// Only the comparison cannot do without an option: no columns, no rows.
			const base = name === "compare" ? { columns: ["A", "B", "C"] } : {};
			const check = (raw, body, what) => {
				let problems;
				let page;
				assert.doesNotThrow(() => (page = draw((p) => (problems = render(p, raw, body)))), what);
				if (name !== "compare" || !problems.length) assert.match(page.textContent, /erster[\s\S]*zweiter/, what);
				assertSafeLinks(page, what);
			};
			for (const value of [...NONSENSE, 0, []]) {
				check(value, good.join("\n"), JSON.stringify(value));
				for (const key of options) check({ ...base, [key]: value }, good.join("\n"), `${key}: ${JSON.stringify(value)}`);
			}
			for (const line of LINES) check(base, [good[0], line, good[1]].join("\n"), line);
		});
});
