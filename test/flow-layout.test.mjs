// Where homelab-flow puts nodes, groups and lines, drawn into the page of test/stubs/dom.mjs.
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Element, document } from "./stubs/dom.mjs";
import { loadSource } from "./vault.mjs";

const { flowOptions, parseFlow, renderFlow } = await loadSource("./src/model/flow", "./src/render/flow");
beforeEach(() => void (document.width = 0));

const env = { now: 0, displayTz: "Europe/Berlin", icon() {}, link() {}, bindOpen() {}, copy: async () => {} };
async function draw(body, options = null) {
	const { opts } = flowOptions(options);
	const flow = parseFlow(body, opts);
	const page = new Element("div");
	await renderFlow(page, flow, opts, env, {});
	return { flow, page };
}
const px = (v) => Number(/^(-?[\d.]+)px$/.exec(v)?.[1]);
const box = (e) => ({ x: px(e.style.left), y: px(e.style.top), w: px(e.style.width), h: px(e.style.height) });
const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
/** On the edge of a box (0.5 px of rounding). */
const touches = (p, b) => {
	const near = (u, v) => Math.abs(u - v) <= 0.5;
	const [inX, inY] = [p.x >= b.x - 0.5 && p.x <= b.x + b.w + 0.5, p.y >= b.y - 0.5 && p.y <= b.y + b.h + 0.5];
	return ((near(p.x, b.x) || near(p.x, b.x + b.w)) && inY) || ((near(p.y, b.y) || near(p.y, b.y + b.h)) && inX);
};

// Groups in groups, a group without connections of its own members, a very long name, chains, both ways, labels.
const FLOW = `Sensor | 192.0.2.4
Gateway | ein sehr langer Name, der viel mehr Platz braucht als alle anderen Knoten zusammen
Cluster
  App
    Web
    Datenbank | postgres | 5432
  Proxy
Archiv
  A
  B
  C
  D
    D1
    D2
Allein

Sensor & Uhr -> Gateway -> Proxy -> Web | HTTPS
Web <-> Datenbank
Gateway ..> Archiv | nachts
Cluster -> Uhr`;

describe("homelab-flow: layout", () => {
	for (const direction of ["right", "down"])
		test(`${direction}: everything has its place and every arrow ends at its node`, async () => {
			const { flow, page } = await draw(FLOW, { direction });
			const boxes = new Map();
			const leaves = flow.nodes.filter((n) => !n.children.length);
			page.byClass("hv-flow-node").forEach((e, i) => boxes.set(leaves[i].id, box(e)));
			const groups = flow.nodes.filter((n) => n.children.length);
			page.byClass("hv-flow-group").forEach((e, i) => boxes.set(groups[i].id, box(e)));
			assert.equal(boxes.size, flow.nodes.length);

			const canvas = { ...box(page.byClass("hv-flow-canvas")[0]), x: 0, y: 0 };
			const above = (n) => (n.parent ? [n.parent, ...above(flow.nodes.find((x) => x.id === n.parent))] : []);
			for (const n of flow.nodes) {
				const b = boxes.get(n.id);
				assert.ok(inside(b, canvas), `${n.name} is on the canvas`);
				if (n.parent) assert.ok(inside(b, boxes.get(n.parent)), `${n.name} lies in its group`);
				for (const other of flow.nodes) if (other !== n && !above(n).includes(other.id) && !above(other).includes(n.id)) assert.ok(apart(b, boxes.get(other.id)), `${n.name} and ${other.name} do not overlap`);
			}

			for (const e of flow.edges) {
				const line = page.all().find((x) => x.attrs["data-edge"] === e.id);
				const tips = line.children.filter((x) => x.tag === "polygon").map((x) => x.attrs.points.split(" ")[0].split(",").map(Number));
				assert.equal(tips.length, e.both ? 2 : 1);
				const ends = [e.to, ...(e.both ? [e.from] : [])];
				tips.forEach(([x, y], i) => assert.ok(touches({ x, y }, boxes.get(ends[i])), `arrow of ${e.from} → ${e.to}`));
			}
		});

	test("auto: left to right while it fits, top to bottom in a narrow pane", async () => {
		const chain = "Eins -> Zwei -> Drei -> Vier -> Fünf -> Sechs";
		for (const [width, down] of [[2000, false], [300, true]]) {
			document.width = width;
			const { page } = await draw(chain);
			assert.equal(page.byClass("is-down").length > 0, down, `${width} px`);
		}
	});

	test("a group connected to its own member: still drawn, the problem named with its line", async () => {
		const { page } = await draw("Gruppe\n  Knoten\nAnderer -> Knoten\nGruppe -> Knoten");
		assert.match(page.textContent, /Zeile 4 Verbindung zwischen der Gruppe „Gruppe“ und „Knoten“/);
		assert.doesNotMatch(page.textContent, /Anordnung fehlgeschlagen/);
		assert.equal(page.all().filter((e) => e.attrs["data-edge"]).length, 2);
	});

	test("an empty block explains itself", async () => {
		const { page } = await draw("// nur ein Kommentar\n");
		assert.match(page.textContent, /Kein Ablauf im Block/);
	});
});
