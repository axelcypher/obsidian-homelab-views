// What homelab-monitoring and the note cards say about alerts and incidents: who watches a component,
// where a case is missing, how an alert arrives. Drawn into the page of test/stubs/dom.mjs.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Element } from "./stubs/dom.mjs";
import { loadSource } from "./vault.mjs";

const { buildIndex, monitoringOptions, noteRef, renderMonitoring, renderNoteCard, SIDE_CARD } = await loadSource("./src/core", "./src/render/monitoring", "./src/render/card", "./src/render/options");
const env = { now: 0, displayTz: "Europe/Berlin", link: (parent, target, text) => void parent.append(text ?? target.name), bindOpen() {}, icon() {} };

const app = (name) => ({ schema: 1, name, what: "Text", platform: "k3s" });
const fall = (titel, dringlichkeit, more) => ({ stoerung: { schema: 1, titel, dringlichkeit, symptome: ["Lüfter laut"], ...more } });
const CATALOG = {
	schema: 1,
	stufen: [{ name: "notfall", weg: "Push laut", wiederholung: "1 h" }, { name: "kritisch", weg: "Push" }, { name: "warnung", weg: "Mail" }, { name: "watchdog", weg: "Ping" }],
	regeln: [
		{ name: "PodHaengt", stufen: ["kritisch"], quelle: "metriken" },
		{ name: "DbAus", stufen: ["notfall"], quelle: "metriken" },
		{ name: "ZuWarm", stufen: ["warnung"], quelle: "metriken" },
		{ name: "Lebt", stufen: ["watchdog"], quelle: "watchdog" },
	],
	gatus: [{ gruppe: "Apps", stufe: "warnung", nach: "3 min", checks: ["Web", "Db"] }, { gruppe: "Intern", checks: ["Info"] }],
	grundschutz: [{ name: "k3s-app", regeln: ["PodHaengt"] }],
};
const NOTES = {
	"docs/Alarmregeln": { alarmregeln: CATALOG },
	"docs/apps/web": { app: app("web"), monitoring: { schema: 1, gatus: ["Web"], luecken: ["kein Login"] } },
	"docs/apps/db": { app: app("db"), monitoring: { schema: 1, regeln: ["DbAus"] } },
	"docs/apps-alt/alt": { monitoring: { schema: 1, gatus: ["Info"], regeln: ["ZuWarm"] } },
	"docs/faelle/Warm": fall("Zu warm", "warnung", { alarme: ["ZuWarm"] }),
	"docs/faelle/Db": fall("Datenbank aus", "notfall", { alarme: ["DbAus"], gatus: ["Web", "Db"], komponenten: ["[[db]]"] }),
	"docs/faelle/Laut": fall("Laut", "egal"),
	"docs/faelle/Aa": fall("Ärger", "warnung", { komponenten: ["[[docs/apps/web|Web]]"] }),
};
const index = (notes) => buildIndex(Object.entries(notes).map(([path, frontmatter]) => ({ path: `${path}.md`, frontmatter })));

/** Title line and rows (group rows as one text) of a view. */
function view(ansicht, { options = {}, notes = NOTES } = {}) {
	const page = new Element("div");
	renderMonitoring(page, index(notes), env, monitoringOptions({ ansicht, ...options }).opts, {});
	const rows = page.all().filter((e) => e.tag === "tbody").flatMap((body) => body.children);
	return {
		page,
		head: ["hv-subsection-title", "hv-subsection-meta"].flatMap((c) => page.byClass(c).slice(0, 1).map((e) => e.textContent)),
		rows: rows.map((tr) => (tr.children.length > 1 ? tr.children.map((td) => td.textContent) : tr.textContent)),
	};
}
const first = ({ rows }) => rows.map((row) => row[0]);

describe("homelab-monitoring", () => {
	test("components: checks with their level, own rules and baseline, cases, gaps", () => {
		const { head, rows } = view("komponenten");
		assert.deepEqual(head, ["3 Komponenten", "1 ohne Gatus-Check"]);
		assert.deepEqual(rows, [
			["alt", "Info", "ZuWarm", "Zu warm", "–"],
			["db", "–", "DbAus+ Grundschutz k3s-app", "Datenbank aus", "–"],
			["web", "Webwarnung", "+ Grundschutz k3s-app", "Ärger, Datenbank aus", "kein Login"],
		]);
	});

	test("components: only those with gaps, or of a folder but not of its namesake", () => {
		assert.deepEqual(first(view("komponenten", { options: { luecken: true } })), ["web"]);
		assert.deepEqual(first(view("komponenten", { options: { path: "docs/apps" } })), ["db", "web"]);
	});

	test("rules: who they belong to; without a case are counted all but the watchdog", () => {
		const { head, rows } = view("regeln");
		assert.deepEqual(head, ["4 Regeln", "1 ohne Störungsfall"]);
		assert.deepEqual(rows.map(([name, level, , , where, cases]) => [name, level, where, cases]), [
			["DbAus", "notfall", "db", "Datenbank aus"],
			["Lebt", "watchdog", "", "–"],
			["PodHaengt", "kritisch", "Grundschutz k3s-app", "–"],
			["ZuWarm", "warnung", "alt", "Zu warm"],
		]);
	});

	test("checks: by group; one that two components claim belongs to neither", () => {
		const notes = { ...NOTES, "docs/apps/zwei": { monitoring: { schema: 1, gatus: ["Info"] } } };
		const { head, rows } = view("gatus", { notes });
		assert.deepEqual(head, ["3 Gatus-Checks", "2 ohne Komponente"]);
		assert.deepEqual(rows, [
			"Apps · warnung nach 3 min2",
			["Db", "warnung", "–", "Datenbank aus"],
			["Web", "warnung", "web", "Datenbank aus"],
			"Intern · kein Alarm1",
			["Info", "", "–", "–"],
		]);
		assert.match(view("komponenten", { notes }).page.textContent, /„Info“ steht auch bei „zwei“.*„Info“ steht auch bei „alt“/);
	});

	test("cases: the most urgent first, a level nobody knows last and named", () => {
		const { head, rows, page } = view("stoerungen");
		assert.deepEqual(head, ["4 Störungsfälle"]);
		assert.deepEqual(rows.map(([title, level]) => [title, level]), [["Datenbank aus", "notfall"], ["Ärger", "warnung"], ["Zu warm", "warnung"], ["Laut1 Problem", "egal"]]);
		assert.match(page.textContent, /egal ist keine der Stufen/);
	});

	test("no catalog, or two: said instead of guessed, the cases stay", () => {
		const { "docs/Alarmregeln": catalog, ...none } = NOTES;
		const two = { ...NOTES, "docs/Zweite": catalog };
		for (const ansicht of ["regeln", "gatus"]) {
			assert.match(view(ansicht, { notes: none }).page.textContent, /Kein alarmregeln-Block gefunden/);
			assert.match(view(ansicht, { notes: two }).page.textContent, /Mehr als ein alarmregeln-Block: keiner zählt/);
		}
		for (const notes of [none, two]) assert.equal(view("stoerungen", { notes }).rows.length, 4);
	});

	test("a baseline set that is not in the catalog", () => {
		const notes = { ...NOTES, "docs/Alarmregeln": { alarmregeln: { ...CATALOG, grundschutz: [{ name: "k3s", regeln: ["PodHaengt"] }] } } };
		assert.match(view("komponenten", { notes }).page.textContent, /unbekannter Grundschutz k3s-app/);
	});
});

describe("note cards", () => {
	/** The fields of a card by their label. */
	const card = (path) => {
		const all = index(NOTES);
		const page = new Element("div");
		renderNoteCard(page, { note: noteRef(`${path}.md`), ...all.byNote.get(`${path}.md`) }, all, env, {});
		return Object.fromEntries(page.byClass("hv-field").map((e) => [e.children[0].textContent, e.children[1].textContent]));
	};

	test("component: the way of every level that can fire, from rule, baseline and check", () => {
		assert.equal(card("docs/apps/web").Meldeweg, "kritisch Pushwarnung Mail");
		assert.equal(card("docs/apps/db").Meldeweg, "notfall Push laut, Wiederholung 1 hkritisch Push");
		// A check without a level never reports.
		assert.equal(card("docs/apps-alt/alt").Meldeweg, "warnung Mail");
		assert.equal(card("docs/apps/db").Störungsfälle, "Datenbank aus", "named by the case and by its rule, listed once");
	});

	test("position side: monitoring stands in the card at the top, not again beside the backups", () => {
		const backup = { schema: 1, id: "db-sicherung", type: "backup", system: "restic", schedule: { times: ["02:00"] }, tz: "Europe/Berlin" };
		const notes = { ...NOTES, "docs/apps/db": { ...NOTES["docs/apps/db"], backup } };
		const all = index(notes);
		const render = (opts) => {
			const page = new Element("div");
			renderNoteCard(page, { note: noteRef("docs/apps/db.md"), ...all.byNote.get("docs/apps/db.md") }, all, env, opts);
			return page.textContent;
		};
		const [top, side] = [render({ backup: false, tasks: false }), render(SIDE_CARD)];
		assert.match(top, /Überwachung/);
		assert.doesNotMatch(top, /db-sicherung/);
		assert.match(side, /db-sicherung/);
		assert.doesNotMatch(side, /Überwachung/);
	});

	test("case: its checks with their component, and how it is reported", () => {
		const fields = card("docs/faelle/Db");
		assert.equal(fields.Gatus, "Webwarnung Apps, nach 3 min · webDbwarnung Apps, nach 3 min");
		assert.equal(fields.Komponenten, "db");
		assert.equal(fields.Meldeweg, "notfall Push laut, Wiederholung 1 hwarnung Mail");
	});
});
