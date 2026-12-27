import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core } from "./helpers.mjs";

const { parseNav, parseItemText, sortSets, setForPath, isNavPath, navFolder, walkItems } = core;

const NAV = `---
title: Homelab
icon: server
order: 2
tags: [nav]
---
# Überschrift der Datei

Absätze sind Hinweise für Leser der Datei.

- [[Homelab-Doku|Startseite]]

## Betrieb
- [[Apps-Übersicht|Apps]]
  - Secrets
    - [[homelab-docs/docs/apps/vault|HashiCorp Vault]]
    - [[authentik]] – Anmeldung
  - [[traefik]]
- Externes
  - [GitHub](https://github.com/axelcypher)
  - [Plan](../plans/Mein%20Plan.md)

\`\`\`text
- [[nicht im Baum]]
\`\`\`
%% - [[auch nicht]] %%

---
- [[Ohne Abschnitt#Teil]]
`;

describe("parseNav", () => {
	const set = parseNav(NAV, "homelab-docs/_nav.md");

	test("frontmatter and folder", () => {
		assert.equal(set.title, "Homelab");
		assert.equal(set.icon, "server");
		assert.equal(set.order, 2);
		assert.equal(set.folder, "homelab-docs");
		assert.deepEqual(set.issues, []);
	});

	test("sections from headings and rules", () => {
		assert.deepEqual(
			set.sections.map((s) => s.title),
			[null, "Betrieb", null],
		);
		// The first H1 names the file; without frontmatter title it is the set title
		const noFm = parseNav("# Handbuch\n- [[A]]\n## Teil\n- [[B]]", "Handbuch/_nav.md");
		assert.equal(noFm.title, "Handbuch");
		assert.deepEqual(noFm.sections.map((s) => s.title), [null, "Teil"]);
	});

	test("tree by indentation, labels and links", () => {
		const betrieb = set.sections[1];
		const apps = betrieb.items[0];
		assert.equal(apps.label, "Apps");
		assert.deepEqual(apps.link, { kind: "note", target: "Apps-Übersicht", subpath: "" });
		assert.equal(apps.children.length, 2);
		const secrets = apps.children[0];
		assert.equal(secrets.label, "Secrets");
		assert.equal(secrets.link, undefined);
		assert.deepEqual(secrets.children.map((c) => c.label), ["HashiCorp Vault", "authentik"]);
		assert.equal(secrets.children[1].desc, "Anmeldung");
		const ext = betrieb.items[1];
		assert.deepEqual(ext.children[0].link, { kind: "url", url: "https://github.com/axelcypher" });
		assert.deepEqual(ext.children[1].link, { kind: "note", target: "../plans/Mein Plan.md", subpath: "" });
	});

	test("code blocks and comments are skipped", () => {
		const labels = [];
		walkItems(set, (it) => labels.push(it.label));
		assert.ok(!labels.includes("nicht im Baum"));
		assert.ok(!labels.includes("auch nicht"));
		assert.ok(labels.includes("Ohne Abschnitt › Teil"));
	});

	test("lines and stable keys", () => {
		assert.equal(set.sections[0].items[0].line, 11);
		const dup = parseNav("- A\n- A\n", "_nav.md");
		assert.notEqual(dup.sections[0].items[0].key, dup.sections[0].items[1].key);
		assert.equal(dup.folder, "");
		assert.equal(dup.title, "Vault");
	});

	test("problems are reported with their line", () => {
		const bad = parseNav("---\ntitle: X\nfarbe: rot\norder: zwei\n---\n- [[]]\n- \n", "a/_nav.md");
		assert.deepEqual(
			bad.issues.map((i) => i.line),
			[3, 4, 6, 7],
		);
		assert.equal(parseNav("---\ntitle: X\n- [[A]]", "_nav.md").issues[0].line, 1);
	});
});

describe("parseItemText", () => {
	test("text around a link keeps the display text", () => {
		assert.equal(parseItemText("Siehe [[Notiz|hier]] und mehr").label, "Siehe hier und mehr");
		assert.equal(parseItemText("**[[Notiz]]**").label, "Notiz");
		assert.equal(parseItemText("[ ] [[Aufgabe]]").label, "Aufgabe");
		assert.equal(parseItemText("[[Pfad/zu/Notiz.md]]").label, "Notiz");
	});
	test("German frontmatter names", () => {
		const s = parseNav("---\ntitel: Handbuch\nsymbol: book\nreihenfolge: 1\n---\n- [[A]]", "x/_nav.md");
		assert.deepEqual([s.title, s.icon, s.order, s.issues.length], ["Handbuch", "book", 1, 0]);
	});
});

describe("sets", () => {
	const a = parseNav("---\norder: 2\n---\n- [[A]]", "a/_nav.md");
	const b = parseNav("- [[B]]", "b/_nav.md");
	const c = parseNav("---\norder: 1\n---\n- [[C]]", "a/c/_nav.md");
	test("order, then title", () => {
		assert.deepEqual(sortSets([b, a, c]).map((s) => s.path), ["a/c/_nav.md", "a/_nav.md", "b/_nav.md"]);
	});
	test("nearest set above a note", () => {
		assert.equal(setForPath([a, b, c], "a/c/d/Note.md"), c);
		assert.equal(setForPath([a, b, c], "a/Note.md"), a);
		assert.equal(setForPath([a, b, c], "x/Note.md"), undefined);
	});
	test("path helpers", () => {
		assert.ok(isNavPath("_nav.md") && isNavPath("x/_nav.md") && !isNavPath("x/my_nav.md"));
		assert.equal(navFolder("a/b/_nav.md"), "a/b");
	});
});

test("readonly: notes of the set are read-only, the _nav.md and nested sets are not", () => {
	const nav = (fm, path) => core.parseNav(`---\n${fm}\n---\n- [[A]]\n`, path);
	const sets = [nav("readonly: true", "L/_nav.md"), nav("title: Sub", "L/Sub/_nav.md"), nav("title: O", "O/_nav.md"), nav("nur-lesen: ja # erzeugt", "P/_nav.md")];
	assert.deepEqual(sets.map((s) => s.readonly), [true, false, false, true]);
	assert.deepEqual(sets.flatMap((s) => s.issues), []);
	const ro = (p) => core.isReadOnlyPath(sets, p);
	assert.deepEqual(["L/A.md", "L/x/A.md", "P/A.md"].map(ro), [true, true, true]);
	assert.deepEqual(["L/_nav.md", "L/Sub/A.md", "O/A.md", "LL/A.md", "A.md"].map(ro), [false, false, false, false, false]);
	assert.equal(nav("readonly: vielleicht", "L/_nav.md").issues.length, 1);
	assert.equal(nav("readonly: vielleicht", "L/_nav.md").readonly, false);
});
