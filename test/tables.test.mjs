import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core, y } from "./helpers.mjs";

const { splitTreeSource, tableOptions, parseTable, splitCells, takeBadges, parseRich, richText, richLinks, columnRole, accessOf, updateKind, decisionParts, isOpenDecision, statusTone, tableKind, TABLE_BLOCKS } = core;

function table(kind, source) {
	const { header, body, bodyLine } = splitTreeSource(source);
	const { opts, problems } = tableOptions(kind, header ? y(header) : null);
	return { opts, problems, ...parseTable(kind, body, opts, bodyLine) };
}

describe("table cards: cells and inline Markdown", () => {
	test("splits at |, not inside code, [[link|alias]] or after a backslash", () => {
		assert.deepEqual(splitCells("[[a|A]] | `x | y` | c \\| d"), ["[[a|A]]", "`x | y`", "c | d"]);
		assert.deepEqual(splitCells("| a | b |"), ["a", "b"]);
		assert.deepEqual(splitCells("a | | c"), ["a", "", "c"]);
	});
	test("trailing !badges, also with quotes; not inside code or mid-text", () => {
		assert.deepEqual(takeBadges("Text !erledigt !\"Tobias 01.12.\""), { text: "Text", badges: ["erledigt", "Tobias 01.12."] });
		assert.deepEqual(takeBadges("Achtung! wichtig"), { text: "Achtung! wichtig", badges: [] });
		assert.deepEqual(takeBadges("`a !b`"), { text: "`a !b`", badges: [] });
	});
	test("rich text: code, links with heading and alias, urls, bold, br", () => {
		const segs = parseRich("**[[vault#Ablage|Ablage]]** in `apps` · [Repo](https://example.invalid/x)<br>[[#Offen]]");
		assert.equal(segs[0].kind, "strong");
		assert.deepEqual(richLinks(segs), [
			{ kind: "link", target: "vault", sub: "Ablage", text: "Ablage" },
			{ kind: "link", target: "", sub: "Offen", text: "Offen" },
		]);
		assert.ok(segs.some((s) => s.kind === "url" && s.href === "https://example.invalid/x"));
		assert.ok(segs.some((s) => s.kind === "br"));
		assert.equal(richText(parseRich("a `b` [[c|C]]")), "a b C");
	});
	test("block names map to kinds", () => {
		assert.equal(tableKind("homelab-toc"), "toc");
		assert.equal(tableKind("homelab-tree"), undefined);
		assert.equal(TABLE_BLOCKS.length, 11);
	});
});

describe("table cards: options and entries", () => {
	test("toc without options: default columns, entries with links and badges", () => {
		const t = table("toc", "[[vm-docker-01]] | Docker-Host !kritisch\n[[k3s-magi-01]], [[k3s-magi-02]] | Control Planes");
		assert.deepEqual(t.problems, []);
		assert.deepEqual(t.issues, []);
		assert.equal(t.count, 2);
		assert.deepEqual(t.rows[0].badges, ["kritisch"]);
		assert.equal(richLinks(t.rows[1].cells[0].segs).length, 2);
		assert.equal(t.opts.layout, "kacheln");
	});
	test("options above ---: columns, layout; unknown options and wrong values are reported", () => {
		const t = table("toc", "title: Anleitungen\nlayout: liste\ncolumns: [Anleitung, Wofür, Siehe auch]\nfoo: 1\n---\n[[a]] | b | [[c]]");
		assert.equal(t.opts.title, "Anleitungen");
		assert.equal(t.opts.layout, "liste");
		assert.deepEqual(t.opts.columns, ["Anleitung", "Wofür", "Siehe auch"]);
		assert.equal(t.problems.length, 1);
		assert.match(t.problems[0], /unbekannte Option „foo“/);
		assert.match(table("facts", "layout: gitter\n---\na | b").problems[0], /layout muss kacheln oder liste/);
	});
	test("too many or too few cells, empty first cell, indentation where not allowed", () => {
		const t = table("facts", "a | b | c\nnur eins\n- | leer\nx | y\n  z | w");
		const msgs = t.issues.map((i) => `${i.field}: ${i.message}`);
		assert.ok(msgs.some((m) => /^Zeile 1: 3 Zellen, erwartet höchstens 2/.test(m)));
		assert.ok(msgs.some((m) => /^Zeile 2: 1 Zelle, erwartet mindestens 2/.test(m)));
		assert.ok(msgs.some((m) => /^Zeile 3: erste Zelle \(Eigenschaft\) ist leer/.test(m)));
		assert.ok(msgs.some((m) => /^Zeile 5: eingerückt/.test(m)));
	});
	test("line numbers count from the block start; comments, blank lines and separator rows are skipped", () => {
		const t = table("facts", "title: X\n---\n// Kommentar\n\n|---|---|\na | b\nc");
		assert.equal(t.count, 2);
		assert.equal(t.rows[0].line, 6);
		assert.equal(t.issues[0].field, "Zeile 7");
	});
	test("tools: parameters as indented lines with their own columns, access checked", () => {
		const t = table("tools", "prefix: x_\n---\nx_get | read | Liest.\n  id | string | ja | Kennung\nx_del | write und destructive | Löscht.\nx_odd | sometimes | ?");
		assert.equal(t.count, 3);
		assert.equal(t.rows[0].children.length, 1);
		assert.equal(t.rows[0].children[0].cells.length, 4);
		assert.deepEqual(accessOf("write und destructive").kinds, ["write", "destructive"]);
		assert.deepEqual(accessOf("lesend").kinds, ["read"]);
		assert.equal(t.issues.length, 1);
		assert.equal(t.issues[0].severity, "warning");
	});
	test("compare needs columns; chosen must name one of them", () => {
		assert.match(table("compare", "a | b | c").problems[0], /columns fehlt/);
		const t = table("compare", "columns: [Merkmal, A, B]\nchosen: C\n---\nx | 1 | 2");
		assert.match(t.problems[0], /chosen „C“ ist keine der Spalten/);
		assert.equal(table("compare", "columns: [Merkmal, A, B]\nchosen: A\n---\nx | 1 | 2").problems.length, 0);
	});
	test("steps and fields allow sub-entries", () => {
		const s = table("steps", "A | x\n  A1 | y\nB | z");
		assert.equal(s.count, 2);
		assert.equal(s.rows[0].children[0].depth, 1);
		assert.deepEqual(s.issues, []);
	});
});

describe("table cards: column roles and values", () => {
	test("roles from column names", () => {
		assert.equal(columnRole("Pflicht"), "required");
		assert.equal(columnRole("Required"), "required");
		assert.equal(columnRole("Typ"), "type");
		assert.equal(columnRole("Standard"), "default");
		assert.equal(columnRole("Version"), "version");
		assert.equal(columnRole("Läuft"), "version");
		assert.equal(columnRole("Neu"), "latest");
		assert.equal(columnRole("Verwaltet von"), "managed");
		assert.equal(columnRole("Gegenmittel"), "fix");
		assert.equal(columnRole("Befehl (Beispiel)"), "command");
		assert.equal(columnRole("Rolle"), "plain");
	});
	test("update kind between version texts", () => {
		assert.equal(updateKind("`v1.21.3`", "`v1.21.4`"), "patch");
		assert.equal(updateKind("Chart 39.0.9", "40.1.0"), "major");
		assert.equal(updateKind("2.15", "2.16.1"), "minor");
		assert.equal(updateKind("v3.6.3", "v3.6.3"), "none");
		assert.equal(updateKind("v2", "v3"), undefined);
		assert.equal(updateKind("1.2.0", "1.1.0"), undefined);
	});
	test("decisions: open or decided, who and date", () => {
		assert.equal(isOpenDecision("offen"), true);
		assert.equal(isOpenDecision(""), true);
		assert.equal(isOpenDecision("Tobias 01.12.: beides"), false);
		assert.deepEqual(decisionParts("Tobias 01.12.: beides, auch Ansagen"), { who: "Tobias", date: "01.12.", text: "beides, auch Ansagen" });
		assert.deepEqual(decisionParts("ja, wie vorgeschlagen"), { text: "ja, wie vorgeschlagen" });
	});
	test("badge tones", () => {
		assert.equal(statusTone("erledigt"), "done");
		assert.equal(statusTone("offen"), "open");
		assert.equal(statusTone("läuft"), "active");
		assert.equal(statusTone("wartet"), "blocked");
		assert.equal(statusTone("geplant"), "planned");
		assert.equal(statusTone("Beispiel"), undefined);
	});
});
