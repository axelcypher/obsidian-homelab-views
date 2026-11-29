import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core, y } from "./helpers.mjs";

const { splitTreeSource, treeOptions, parseTree, parseTreeLine, parseInline, treeColor } = core;

function tree(source) {
	const { header, body, bodyLine } = splitTreeSource(source);
	const { opts, problems } = treeOptions(header ? y(header) : null);
	return { opts, problems, ...parseTree(body, opts, bodyLine) };
}

const KV = `title: Zielbild
mono: true
categories:
  kv: { color: grau, label: ein KV, icon: database }
  server: blau
  agent: { color: grün, icon: bot }
---
apps | ein KV #kv
  server/ | Docker, k3s #server
    <app>/
      oauth | \`CLIENT_ID\`, \`CLIENT_SECRET\` @authentik !geteilt
      agent #agent @Claude @"Castellan auf helen"
  + windows/ #lila
    tool/
`;

describe("homelab-tree: source and options", () => {
	test("splits options and tree at ---, also with a leading ---", () => {
		assert.deepEqual(splitTreeSource("a: 1\n---\nx\n  y"), { header: "a: 1", body: "x\n  y", bodyLine: 3 });
		assert.deepEqual(splitTreeSource("---\na: 1\n---\nx"), { header: "a: 1", body: "x", bodyLine: 4 });
		assert.deepEqual(splitTreeSource("x\n  y"), { header: null, body: "x\n  y", bodyLine: 1 });
	});
	test("options: categories as colour or object, German colour names", () => {
		const { opts, problems } = tree(KV);
		assert.deepEqual(problems, []);
		assert.equal(opts.title, "Zielbild");
		assert.equal(opts.mono, true);
		assert.deepEqual(opts.categories, [
			{ key: "kv", color: "gray", label: "ein KV", icon: "database" },
			{ key: "server", color: "blue" },
			{ key: "agent", color: "green", icon: "bot" },
		]);
		assert.equal(treeColor("Türkis"), "cyan");
		assert.equal(treeColor("magenta"), undefined);
	});
	test("unknown options, bad colours and icons are reported", () => {
		const { problems } = treeOptions(y("farbe: blau\nopen: zwei\ncategories:\n  a: magenta\n  b: { color: rot, icon: Not An Icon, x: 1 }"));
		assert.equal(problems.length, 5);
		assert.match(problems[0], /unbekannte Option „farbe“/);
		assert.match(problems.join("\n"), /open muss/);
		assert.match(problems.join("\n"), /unbekannte Farbe „magenta“/);
		assert.match(problems.join("\n"), /icon muss/);
		assert.match(problems.join("\n"), /unbekannter Schlüssel „x“/);
	});
});

describe("homelab-tree: tree", () => {
	test("indentation builds the tree, categories colour the branch below", () => {
		const t = tree(KV);
		assert.deepEqual(t.issues, []);
		assert.equal(t.count, 7);
		assert.equal(t.depth, 4);
		const [apps] = t.roots;
		assert.equal(apps.name, "apps");
		assert.equal(apps.desc, "ein KV");
		assert.equal(apps.color, "gray");
		assert.equal(apps.icon, "database");
		const [server, windows] = apps.children;
		assert.equal(server.color, "blue");
		const app = server.children[0];
		assert.equal(app.name, "<app>/");
		assert.equal(app.color, "blue", "inherited");
		assert.equal(app.icon, undefined, "icons are not inherited");
		const [oauth, agent] = app.children;
		assert.deepEqual(oauth.readers, ["authentik"]);
		assert.deepEqual(oauth.badges, ["geteilt"]);
		assert.deepEqual(oauth.descSegs, [
			{ kind: "code", text: "CLIENT_ID" },
			{ kind: "text", text: ", " },
			{ kind: "code", text: "CLIENT_SECRET" },
		]);
		assert.equal(agent.color, "green");
		assert.deepEqual(agent.readers, ["Claude", "Castellan auf helen"]);
		assert.equal(windows.color, "purple", "a colour name works without a category");
		assert.equal(windows.collapsed, true);
		assert.equal(windows.children[0].color, "purple");
		assert.deepEqual([...t.readers], [["authentik", 1], ["Claude", 1], ["Castellan auf helen", 1]]);
		assert.deepEqual([...t.usedCategories].sort(), ["agent", "kv", "lila", "server"]);
		assert.equal(oauth.id, "0.0.0.0");
		assert.equal(oauth.line, 11);
	});
	test("open: n collapses from level n; list markers and comments", () => {
		const t = tree("open: 1\n---\n- a\n  - b\n    - c\n// Kommentar\n* d");
		assert.deepEqual(t.issues, []);
		assert.equal(t.roots.length, 2);
		assert.equal(t.roots[0].collapsed, false);
		assert.equal(t.roots[0].children[0].collapsed, true);
		assert.equal(t.roots[1].name, "d");
	});
	test("tabs count as indentation", () => {
		const t = tree("a\n\tb\n\t\tc\n\td");
		assert.deepEqual(t.issues, []);
		assert.deepEqual(t.roots[0].children.map((n) => n.name), ["b", "d"]);
	});
	test("an indentation between two levels is a warning, the line hangs under the nearest parent", () => {
		const t = tree("root\n    deep\n  between");
		assert.equal(t.issues.length, 1);
		assert.equal(t.issues[0].field, "Zeile 3");
		assert.match(t.issues[0].message, /hängt unter „root“/);
		assert.deepEqual(t.roots[0].children.map((n) => n.name), ["deep", "between"]);
	});
	test("missing name is an error, unknown #word a warning", () => {
		const t = tree("a\n  | nur Text\n  #servr Tippfehler");
		assert.deepEqual(
			t.issues.map((i) => [i.field, i.severity]),
			[
				["Zeile 2", "error"],
				["Zeile 3", "warning"],
			],
		);
		assert.equal(t.roots[0].children[0].name, "#servr Tippfehler");
	});
	test("empty tree", () => {
		const t = tree("title: x\n---\n\n");
		assert.equal(t.count, 0);
	});
});

describe("homelab-tree: line syntax", () => {
	const isCat = (k) => k === "server";
	test("tokens only after whitespace and outside backticks; escapes", () => {
		const p = parseTreeLine("C# und user@host, `#server @x` \\#server \\| kein Trenner | Text #server", isCat);
		assert.equal(p.name, "C# und user@host, `#server @x` #server | kein Trenner");
		assert.equal(p.desc, "Text");
		assert.deepEqual(p.categories, ["server"]);
		assert.deepEqual(p.readers, []);
	});
	test("quoted readers and badges", () => {
		const p = parseTreeLine('app @"Castellan auf helen" !"bisher kv/agents" @Claude', isCat);
		assert.equal(p.name, "app");
		assert.deepEqual(p.readers, ["Castellan auf helen", "Claude"]);
		assert.deepEqual(p.badges, ["bisher kv/agents"]);
	});
	test("links with alias", () => {
		assert.deepEqual(parseInline("siehe [[homelab-docs/docs/apps/vault|vault]] und [[authentik]]"), [
			{ kind: "text", text: "siehe " },
			{ kind: "link", target: "homelab-docs/docs/apps/vault", text: "vault" },
			{ kind: "text", text: " und " },
			{ kind: "link", target: "authentik", text: "authentik" },
		]);
	});
	test("the | of a [[link|alias]] does not start the description (also written as \\|)", () => {
		for (const src of ["[[docs/vault|Vault]] | Beschreibung #server", "[[docs/vault\\|Vault]] | Beschreibung #server"]) {
			const p = parseTreeLine(src, isCat);
			assert.equal(p.name, "[[docs/vault|Vault]]", src);
			assert.equal(p.desc, "Beschreibung", src);
			assert.deepEqual(p.categories, ["server"], src);
		}
	});
});
