import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { core, y } from "./helpers.mjs";

const { splitTreeSource, flowOptions, parseFlow, splitChain } = core;

function flow(source) {
	const { header, body, bodyLine } = splitTreeSource(source);
	const { opts, problems } = flowOptions(header ? y(header) : null);
	return { opts, problems, ...parseFlow(body, opts, bodyLine) };
}

const names = (f) => f.nodes.map((n) => n.name);
const edge = (f, e) => `${f.nodes.find((n) => n.id === e.from).name} -> ${f.nodes.find((n) => n.id === e.to).name}`;
const messages = (f) => f.issues.map((i) => `${i.severity}: ${i.field}: ${i.message}`);

const MQTT = `title: Zigbee und MQTT
categories:
  dev: { color: orange, label: Geräte, icon: cpu }
  broker: grau
---
SLZB-MR3U | \`10.3.0.4\` | Wandschrank #dev
Mosquitto | \`10.2.0.3:1883\` #broker
Tasmota #dev

SLZB-MR3U -> Zigbee2MQTT -> Mosquitto
Tasmota & HASS.Agent -> Mosquitto
Mosquitto -> HA & network-flow | nur lesen
`;

describe("homelab-flow: options", () => {
	test("defaults without options", () => {
		const f = flow("A -> B");
		assert.deepEqual(f.problems, []);
		assert.equal(f.opts.direction, "auto");
		assert.equal(f.opts.legend, true);
		assert.equal(f.opts.mono, false);
	});

	test("direction with German and Mermaid aliases", () => {
		for (const [v, want] of [["right", "right"], ["rechts", "right"], ["LR", "right"], ["unten", "down"], ["TD", "down"], ["auto", "auto"]])
			assert.equal(flowOptions({ direction: v }).opts.direction, want, v);
		const bad = flowOptions({ direction: "schräg" });
		assert.equal(bad.opts.direction, "auto");
		assert.match(bad.problems[0], /direction muss/);
	});

	test("dashed: legend text for dashed connections, false hides it", () => {
		assert.equal(flowOptions(null).opts.dashed, "gelegentlich oder optional");
		assert.equal(flowOptions({ dashed: "offen oder trägt nicht" }).opts.dashed, "offen oder trägt nicht");
		assert.equal(flowOptions({ dashed: false }).opts.dashed, false);
		const bad = flowOptions({ dashed: 3 });
		assert.match(bad.problems[0], /dashed muss/);
	});

	test("shares title, mono, categories and legend with homelab-tree; rejects unknown keys", () => {
		const { opts, problems } = flowOptions({ title: "X", mono: true, legend: false, categories: { db: { color: "grün", label: "DB" } }, rankdir: "LR" });
		assert.equal(opts.title, "X");
		assert.equal(opts.mono, true);
		assert.equal(opts.legend, false);
		assert.deepEqual(
			opts.categories.map((c) => [c.key, c.color, c.label]),
			[["db", "green", "DB"]],
		);
		assert.equal(problems.length, 1);
		assert.match(problems[0], /unbekannte Option „rankdir“/);
	});
});

describe("homelab-flow: connections", () => {
	test("splitChain finds arrows between spaces, not inside names or code", () => {
		assert.equal(splitChain("Caddy und Traefik"), null);
		assert.equal(splitChain("a->b"), null);
		assert.equal(splitChain("`x -> y` Notiz"), null);
		const c = splitChain("A -> B ..> C <-> D <..> E");
		assert.deepEqual(c.parts.map((p) => p.trim()), ["A", "B", "C", "D", "E"]);
		assert.deepEqual(
			c.arrows.map((a) => [a.dashed, a.both]),
			[[false, false], [true, false], [false, true], [true, true]],
		);
		for (const a of ["-->", "→", "-.->", "<-->", "↔"]) assert.ok(splitChain(`A ${a} B`), a);
	});

	test("chains, & and labels make one edge per pair; nodes in order of appearance", () => {
		const f = flow(MQTT);
		assert.deepEqual(f.issues, []);
		assert.deepEqual(names(f), ["SLZB-MR3U", "Mosquitto", "Tasmota", "Zigbee2MQTT", "HASS.Agent", "HA", "network-flow"]);
		assert.deepEqual(f.edges.map((e) => edge(f, e)), [
			"SLZB-MR3U -> Zigbee2MQTT",
			"Zigbee2MQTT -> Mosquitto",
			"Tasmota -> Mosquitto",
			"HASS.Agent -> Mosquitto",
			"Mosquitto -> HA",
			"Mosquitto -> network-flow",
		]);
		const labelled = f.edges.filter((e) => e.label);
		assert.deepEqual(labelled.map((e) => e.label), ["nur lesen", "nur lesen"]);
	});

	test("declared nodes get description lines, category, colour and icon", () => {
		const f = flow(MQTT);
		const slzb = f.nodes.find((n) => n.name === "SLZB-MR3U");
		assert.equal(slzb.declared, true);
		assert.equal(slzb.desc.length, 2);
		assert.deepEqual(slzb.desc[0], [{ kind: "code", text: "10.3.0.4" }]);
		assert.equal(slzb.category, "dev");
		assert.equal(slzb.color, "orange");
		assert.equal(slzb.icon, "cpu");
		assert.equal(slzb.line, 6);
		const z2m = f.nodes.find((n) => n.name === "Zigbee2MQTT");
		assert.equal(z2m.declared, false);
		assert.equal(z2m.color, undefined);
		assert.deepEqual([...f.usedCategories].sort(), ["broker", "dev"]);
	});

	test("dashed, both ways and coloured edges", () => {
		const f = flow("Gatus ..> Caddy | Health-Check #grau\nA <-> B\nC <..> D");
		assert.deepEqual(
			f.edges.map((e) => [edge(f, e), e.dashed, e.both, e.color ?? null]),
			[
				["Gatus -> Caddy", true, false, "gray"],
				["A -> B", false, true, null],
				["C -> D", true, true, null],
			],
		);
	});

	test("list markers, comments and blank lines are ignored", () => {
		const f = flow("// Kommentar\n- A -> B\n\n* B -> C");
		assert.deepEqual(f.issues, []);
		assert.deepEqual(f.edges.map((e) => edge(f, e)), ["A -> B", "B -> C"]);
	});
});

describe("homelab-flow: groups", () => {
	const SRC = `OPNsense | WAN #blau
  wg1 WGpantheon | subnet pantheon
  wg2 WGneon
    inner
mobile peers -> wg2 WGneon
FRITZ!Box -> wg1 WGpantheon
mobile peers -> inner
`;

	test("indented node lines become members; colours are inherited", () => {
		const f = flow(SRC);
		assert.deepEqual(f.issues, []);
		const by = Object.fromEntries(f.nodes.map((n) => [n.name, n]));
		assert.equal(f.groups, 2);
		assert.deepEqual(by["OPNsense"].children.map((id) => f.nodes.find((n) => n.id === id).name), ["wg1 WGpantheon", "wg2 WGneon"]);
		assert.equal(by["wg1 WGpantheon"].parent, by["OPNsense"].id);
		assert.equal(by["inner"].parent, by["wg2 WGneon"].id);
		assert.equal(by["wg1 WGpantheon"].color, "blue");
		assert.equal(by["inner"].color, "blue");
		assert.equal(by["mobile peers"].parent, undefined);
	});

	test("connection lines do not close or open groups", () => {
		const f = flow("G\n  a\nX -> a\n  b\nb -> a");
		const g = f.nodes.find((n) => n.name === "G");
		assert.deepEqual(g.children.map((id) => f.nodes.find((n) => n.id === id).name), ["a", "b"]);
	});

	test("a connection to a group connects its members; unconnected members of a connected group are reported", () => {
		const ok = flow("G\n  a\n  b\nX -> G");
		assert.deepEqual(ok.issues, []);
		const partly = flow("G\n  a\n  b\nX -> a");
		assert.deepEqual(messages(partly), ["warning: Zeile 3: „b“ hat keine Verbindung (Tippfehler im Namen einer Verbindung?)"]);
		const none = flow("G\n  a\n  b\nX -> Y");
		assert.deepEqual(messages(none), ["warning: Zeile 1: „G“ hat keine Verbindung (Tippfehler im Namen einer Verbindung?)"]);
	});

	test("an edge between a group and its own member is an error", () => {
		const f = flow("G\n  a\nG -> a");
		assert.equal(f.issues.length, 1);
		assert.equal(f.issues[0].severity, "error");
		assert.match(f.issues[0].message, /der Gruppe „G“ und „a“/);
	});
});

describe("homelab-flow: issues", () => {
	test("empty sides of an arrow are errors", () => {
		for (const [src, where] of [["-> B", "vor dem ersten"], ["A ->", "nach dem letzten"], ["A -> -> B", "zwischen zwei"]]) {
			const f = flow(src);
			assert.equal(f.edges.length, 0, src);
			assert.equal(f.issues[0].severity, "error", src);
			assert.match(f.issues[0].message, new RegExp(where), src);
		}
	});

	test("warnings: unknown tag, readers on edges, duplicate, unconnected node; sorted by line", () => {
		const f = flow("A #app\nB\nA\nA -> C @leser\nC #db -> D\nC\\#3");
		assert.deepEqual(messages(f), [
			"warning: Zeile 1: #app ist keine Kategorie und keine Farbe; ignoriert (als Text: \\#app)",
			"warning: Zeile 2: „B“ hat keine Verbindung (Tippfehler im Namen einer Verbindung?)",
			"warning: Zeile 3: „A“ steht schon in Zeile 1; diese Zeile wird ignoriert",
			"warning: Zeile 4: @leser und !badge gehören an Knoten, nicht an Verbindungen; ignoriert",
			"warning: Zeile 5: #db ist keine Kategorie und keine Farbe; ignoriert (als Text: \\#db)",
			"warning: Zeile 6: „C#3“ hat keine Verbindung (Tippfehler im Namen einer Verbindung?)",
		]);
		// The unknown tag does not split A or C into a second node.
		assert.deepEqual(names(f), ["A", "B", "C", "D", "C#3"]);
	});

	test("an edge from a node to itself is dropped with a warning", () => {
		const f = flow("A -> A -> B");
		assert.deepEqual(f.edges.map((e) => edge(f, e)), ["A -> B"]);
		assert.deepEqual(messages(f), ["warning: Zeile 1: „A“ zeigt auf sich selbst; ignoriert"]);
	});

	test("lines count from the block start (after the options)", () => {
		const f = flow("title: X\n---\nA -> \nB");
		assert.deepEqual(
			f.issues.map((i) => i.field),
			["Zeile 3", "Zeile 4"],
		);
	});
});

describe("homelab-flow: links", () => {
	test("[[target|alias]] stays one name, in node and connection lines", () => {
		const f = flow("[[Notes/Rohstoffe|Rohstoffe (Kessareth)]] | Material\n[[Veil-Field]] -> [[Notes/Rohstoffe|Rohstoffe (Kessareth)]] | Folge");
		assert.deepEqual(f.issues, []);
		assert.deepEqual(names(f), ["[[Notes/Rohstoffe|Rohstoffe (Kessareth)]]", "[[Veil-Field]]"]);
		const n = f.nodes[0];
		assert.deepEqual(n.nameSegs, [{ kind: "link", target: "Notes/Rohstoffe", text: "Rohstoffe (Kessareth)" }]);
		assert.equal(n.desc.length, 1);
		assert.equal(f.edges[0].label, "Folge");
	});
});

describe("homelab-flow: fixtures", () => {
	test("Beispiel-Fluss parses without issues", () => {
		const here = path.dirname(fileURLToPath(import.meta.url));
		const md = fs.readFileSync(path.join(here, "..", "harness", "fixtures", "Beispiel-Fluss.md"), "utf8");
		const blocks = [...md.matchAll(/```homelab-flow\n([\s\S]*?)```/g)].map((m) => m[1]);
		assert.ok(blocks.length >= 3);
		for (const b of blocks) {
			const f = flow(b);
			assert.deepEqual(f.problems, []);
			assert.deepEqual(messages(f), []);
			assert.ok(f.edges.length > 0);
		}
	});
});
