import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core, y, fixtureRecords, headingsOf } from "./helpers.mjs";

const { parseHa, parseHaRegistry, buildIndex, automationNameProblems, helperNameProblems, parseHaName, findHeading } = core;
const issuesOf = (text) => parseHa(y(text)).flatMap((p) => p.issues);
const find = (issues, field) => issues.find((i) => i.field === field);

const AUTO = `
schema: 1
kind: automation
name: "Küche/Fenster@OPEN >> Heizung@OFF"
entity: automation.kuche_fenster_heizung
id: "1774231731293"
what: Fenster offen schaltet die Heizung aus.
area: kuche
category: Küche
labels: [heizung]
mode: single
triggers: ["binary_sensor.kuche_fenster@on 2m"]
uses: [climate.kuche_heizung_regler]
devices: ["Küche/Heizung"]
fixed: true
changed: 2026-11-27
checkpoint: checkpoint_20261127_205007
`;

const REGISTRY = `
ha-registry:
  schema: 1
  checked: 2026-11-29
  areas:
    - {id: kuche, name: Küche, alias: kuch}
    - {id: wohnzimmer, name: Wohnzimmer, alias: [whn]}
    - {id: flur, name: Flur}
    - {id: home, name: Zuhause}
  categories:
    automation: [Küche, Wohnzimmer, Flur, Wohnung, Notifications]
    automation-legacy: [Klima]
    script: [Notifications]
    helper: [Küche, Wohnzimmer, Frontend]
  labels:
    - {id: heizung, name: Heizung, color: deep-orange}
    - {id: beleuchtung, name: Beleuchtung}
`;

const note = (path, fm, headings) => ({ path, frontmatter: y(fm), ...(headings ? { headings } : {}) });
const auto = (extra) => `ha:\n  - {schema: 1, kind: automation, entity: automation.x, id: "1", what: w, ${extra.includes("labels:") ? "" : "labels: [heizung], "}${extra}}`;

describe("ha entries (schema 1)", () => {
	test("a full automation is valid; unquoted date becomes text", () => {
		const [p] = parseHa(y(AUTO));
		assert.deepEqual(p.issues, []);
		assert.equal(p.block.kind, "automation");
		assert.equal(p.block.changed, "2026-11-27");
		assert.equal(p.block.fixed, true);
		assert.deepEqual(p.block.devices, ["Küche/Heizung"]);
	});

	test("required fields depend on kind", () => {
		assert.ok(find(issuesOf("{schema: 1, kind: automation, name: a, what: b, entity: automation.a}"), "ha.id"));
		assert.deepEqual(issuesOf("{schema: 1, kind: helper, name: a/b, what: b, entity: input_boolean.a}"), []);
		const bp = issuesOf("{schema: 1, kind: blueprint, name: Hue, what: b}");
		assert.match(find(bp, "ha.blueprint").message, /Pflichtfeld/);
		assert.match(find(issuesOf("{schema: 1, kind: blueprint, name: Hue, what: b, blueprint: x.yaml, entity: automation.a}"), "ha.entity").message, /keine Entität/);
		assert.ok(find(issuesOf("{schema: 1, kind: script, name: a, what: b, id: a}"), "ha.entity"));
	});

	test("entity domain must fit the kind", () => {
		const base = "schema: 1, name: a/b, what: b";
		assert.match(find(issuesOf(`{${base}, kind: automation, id: "1", entity: script.x}`), "ha.entity").message, /passt nicht zu kind automation/);
		assert.match(find(issuesOf(`{${base}, kind: helper, entity: timer.x}`), "ha.entity").message, /input_\*/);
		assert.deepEqual(issuesOf(`{${base}, kind: group, entity: light.wohnzimmer_alle}`), []);
		assert.deepEqual(issuesOf(`{${base}, kind: template, entity: sensor.irgendwas}`), []);
		assert.match(find(issuesOf(`{${base}, kind: timer, entity: "Timer X"}`), "ha.entity").message, /Entity-ID/);
	});

	test("an unquoted numeric id is an error with a hint", () => {
		const issues = issuesOf("{schema: 1, kind: automation, name: a >> b, what: c, entity: automation.a, id: 1774231731293}");
		assert.match(find(issues, "ha.id").message, /Anführungszeichen/);
	});

	test("unknown fields and HA keys get hints; fields bound to kinds", () => {
		const issues = issuesOf("{schema: 1, kind: helper, name: a/b, what: c, entity: input_boolean.a, alias: x, actions: [], entity_id: y, mode: single, triggers: [t], blueprint: b.yaml}");
		assert.match(find(issues, "ha.alias").message, /name/);
		assert.match(find(issues, "ha.actions").message, /YAML-Block/);
		assert.match(find(issues, "ha.entity_id").message, /entity/);
		assert.match(find(issues, "ha.mode").message, /nur bei Automationen und Skripten/);
		assert.match(find(issues, "ha.triggers").message, /nur bei Automationen/);
		assert.match(find(issues, "ha.blueprint").message, /nur bei/);
	});

	test("source package needs file; source blueprint points to the blueprint field", () => {
		const base = "schema: 1, kind: helper, name: a/b, what: c, entity: input_boolean.a";
		assert.match(find(issuesOf(`{${base}, source: package}`), "ha.file").message, /packages/);
		assert.match(find(issuesOf(`{${base}, source: blueprint}`), "ha.source").message, /blueprint/);
		assert.equal(issuesOf(`{${base}, source: blueprint}`).length, 1);
	});
});

describe("naming scheme", () => {
	test("names that follow the scheme", () => {
		for (const n of [
			"Küche/Fenster@OPEN >> Heizung@OFF",
			"Flur/Tobias/Schlüsselbund >> Haustür/<2m",
			"Wohnung/Heizung Sollwert@ÜBER 24 °C >> Sollwert@20 °C",
			"Türklingel >> TTS Notification",
			"Fenster-/Türsensor@UNAVAILABLE >> Push Tobias",
			"Klingel >> Summer (1s Verzögerung)",
		])
			assert.deepEqual(automationNameProblems(n), [], n);
	});

	test("the deviations of the real inventory are found with a reason", () => {
		assert.deepEqual(automationNameProblems("Badezimmer/Bewegungssteuerung > Badezimmer Hintergrund"), ["einfaches „>“ statt „ >> “"]);
		assert.deepEqual(automationNameProblems("Schlafzimmer/Hue Remote >> Schlafzimmer "), ["Leerzeichen am Anfang oder Ende"]);
		assert.deepEqual(automationNameProblems("Tobias@HOME>> Haustür Summer@ON"), ["„>>“ ohne Leerzeichen davor oder danach"]);
		assert.deepEqual(automationNameProblems("Lichter ausschalten wenn Tobias:not@home"), ["kein „ >> “ zwischen Auslöser und Ziel", "Zustand „@home“ nicht in Großbuchstaben"]);
		assert.deepEqual(automationNameProblems("A >> B >> C"), ["mehr als ein „>>“"]);
	});

	test("parseHaName splits levels, subject and state", () => {
		const p = parseHaName("Flur/Tobias/Schlüsselbund@NEAR >> Haustür/<2m");
		assert.deepEqual(p.trigger, { path: ["Flur", "Tobias"], subject: "Schlüsselbund", state: "NEAR" });
		assert.deepEqual(p.target, { path: [], subject: "Haustür/<2m" });
		assert.deepEqual(parseHaName("Fenster-/Türsensor@UNAVAILABLE >> Push").trigger.path, []);
		assert.equal(parseHaName("ohne Pfeil"), undefined);
	});

	test("helpers and groups are named Bereich/Name", () => {
		assert.deepEqual(helperNameProblems("TTS/Broadcast Nachricht"), []);
		assert.equal(helperNameProblems("Haustür Summer Cooldown").length, 1);
	});
});

describe("ha-registry", () => {
	test("valid registry; alias as text or list", () => {
		const reg = parseHaRegistry(y(REGISTRY)["ha-registry"]);
		assert.deepEqual(reg.issues, []);
		assert.deepEqual(reg.block.areas[0], { id: "kuche", name: "Küche", aliases: ["kuch"] });
		assert.deepEqual(reg.block.areas[1].aliases, ["whn"]);
		assert.deepEqual(reg.block.categories["automation-legacy"], ["Klima"]);
	});

	test("unknown scopes, duplicate ids and a list instead of an object are errors", () => {
		const r = parseHaRegistry(y("{schema: 1, categories: {automations: [a]}, areas: [{id: a, name: A}, {id: a, name: B}]}"));
		assert.match(find(r.issues, "ha-registry.categories.automations").message, /heißt automation/);
		assert.match(find(r.issues, "ha-registry.areas[1].id").message, /doppelt/);
		assert.match(parseHaRegistry([]).issues[0].message, /Objekt/);
	});

	test("two notes with ha-registry: error at both, none counts", () => {
		const idx = buildIndex([note("a.md", REGISTRY), note("b.md", REGISTRY)]);
		assert.equal(idx.haRegistry, undefined);
		for (const r of idx.haRegistries) assert.match(r.issues[0].message, /nur eine Notiz/);
	});
});

describe("ha: checks across notes", () => {
	const withReg = (fm, headings) => buildIndex([note("reg.md", REGISTRY), note("ha.md", fm, headings)]);
	const issues = (idx) => idx.ha.flatMap((e) => e.issues);

	test("area, category and labels are checked against the registry", () => {
		const idx = withReg(auto(`name: "Küche/A >> B", area: keller, category: Klima, labels: [heizung, fehlt]`));
		const list = issues(idx);
		assert.match(find(list, "ha[0].area").message, /nicht in ha-registry/);
		assert.match(find(list, "ha[0].category").message, /Altkategorie/);
		assert.match(find(list, "ha[0].labels[1]").message, /fehlt/);
		assert.ok(list.every((i) => i.severity === "warning"));
	});

	test("area by name or alias; Raum vor Funktion in both directions", () => {
		assert.deepEqual(issues(withReg(auto(`name: "Küche/A >> B", area: kuch, category: Küche`))), []);
		assert.match(find(issues(withReg(auto(`name: "Küche/A >> B", area: Küche, category: Notifications`))), "ha[0].category").message, /Raum vor Funktion/);
		assert.match(find(issues(withReg(auto(`name: "Küche/A >> B", area: kuche, category: Wohnzimmer`))), "ha[0].category").message, /passt nicht/);
		assert.match(find(issues(withReg(auto(`name: "A >> B", category: Wohnzimmer`))), "ha[0].area").message, /ohne Bereich/);
		// Zuhause is no room: a function category is right there
		assert.deepEqual(issues(withReg(auto(`name: "A >> B", area: home, category: Notifications`))), []);
	});

	test("the area comes first in automation names", () => {
		assert.match(find(issues(withReg(auto(`name: "Tobias@HOME >> Summer@ON", area: flur, category: Flur`))), "ha[0].name").message, /fehlt vorn/);
		assert.match(find(issues(withReg(auto(`name: "Küche/A >> B", area: flur, category: Flur`))), "ha[0].name").message, /beginnt mit „Küche“/);
		assert.match(find(issues(withReg(auto(`name: "Küche/A >> B", category: Wohnung`))), "ha[0].name").message, /Raum Küche, Bereich ist leer/);
		assert.deepEqual(issues(withReg(auto(`name: "Bewohner/Status >> Heizung", category: Wohnung`))), []);
		assert.deepEqual(issues(withReg(auto(`name: "Tobias@HOME >> Summer@ON", area: flur, category: Flur, legacy-name: true`))), []);
	});

	test("automation without labels; orphaned entries are not checked", () => {
		const idx = buildIndex([note("a.md", "ha:\n  - {schema: 1, kind: automation, name: x, entity: automation.x, id: '1', what: w}\n  - {schema: 1, kind: automation, name: y, entity: automation.y, id: '2', what: w, state: orphaned}")]);
		assert.deepEqual(idx.ha[0].issues.map((i) => i.field).sort(), ["ha[0].labels", "ha[0].name"]);
		assert.deepEqual(idx.ha[1].issues, []);
	});

	test("duplicate entity and id per kind are errors", () => {
		const one = "{schema: 1, kind: script, name: s, entity: script.s, id: s, what: w}";
		const idx = buildIndex([note("a.md", `ha: ${one}`), note("b.md", `ha: ${one}`)]);
		for (const e of idx.ha) {
			assert.match(find(e.issues, "ha.entity").message, /steht auch in/);
			assert.match(find(e.issues, "ha.id").message, /script-id s/);
		}
		assert.equal(idx.haByEntity.size, 0);
	});

	test("uses and blueprint: documented targets link back, others warn", () => {
		const idx = buildIndex([
			note("a.md", `ha:\n  - {schema: 1, kind: automation, name: "A >> B", entity: automation.a, id: '1', what: w, labels: [x], uses: [script.s, timer.t, light.l], blueprint: hue.yaml}`),
			note("b.md", "ha:\n  - {schema: 1, kind: script, name: s, entity: script.s, id: s, what: w}"),
		]);
		const a = idx.ha.find((e) => e.block.entity === "automation.a");
		const s = idx.ha.find((e) => e.block.entity === "script.s");
		assert.deepEqual(s.usedBy, [a]);
		assert.match(find(a.issues, "ha[0].uses[1]").message, /timer.t ist nicht als ha-Eintrag/);
		assert.equal(find(a.issues, "ha[0].uses[2]"), undefined);
		assert.match(find(a.issues, "ha[0].blueprint").message, /kind: blueprint/);
	});

	test("headings: section or name, normalised; missing heading warns", () => {
		const fm = "ha:\n  - {schema: 1, kind: script, name: TTS/Broadcast abspielen, entity: script.t, id: t, what: w}\n  - {schema: 1, kind: helper, name: a/b, entity: input_boolean.b, what: w, section: Helfer}\n  - {schema: 1, kind: helper, name: c/d, entity: input_boolean.d, what: w}";
		const idx = buildIndex([note("n.md", fm, ["Helfer", "TTS/Broadcast abspielen (`script.tts_broadcast`)"])]);
		assert.equal(idx.ha[0].heading, "TTS/Broadcast abspielen (`script.tts_broadcast`)");
		assert.equal(idx.ha[1].heading, "Helfer");
		assert.match(find(idx.ha[2].issues, "ha[2].name").message, /keine Überschrift/);
		// without known headings (outside Obsidian) the link uses section or name
		assert.equal(buildIndex([note("n.md", fm)]).ha[2].heading, "c/d");
		assert.equal(findHeading(["Schlafzimmer/Hue Remote >> Schlafzimmer"], "Schlafzimmer/Hue Remote >> Schlafzimmer "), "Schlafzimmer/Hue Remote >> Schlafzimmer");
	});

	test("headingsOf skips frontmatter and fenced code", () => {
		assert.deepEqual(headingsOf("---\na: 1\n---\n# Titel\n```yaml\n# kein Titel\n```\n## Zwei ##\n"), ["Titel", "Zwei"]);
	});

	test("fixtures: registry found, expected warnings only", () => {
		const idx = buildIndex(fixtureRecords());
		assert.ok(idx.haRegistry);
		const errors = idx.ha.flatMap((e) => e.issues).filter((i) => i.severity === "error");
		assert.deepEqual(errors, []);
		const hue = idx.ha.find((e) => e.block.kind === "blueprint");
		assert.equal(hue.usedBy.length, 1);
	});
});
