// Tables of learning notes: column roles, language detection and the dressed table (test/stubs/dom.mjs).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import * as esbuild from "esbuild";
import { core } from "./helpers.mjs";
import { document } from "./stubs/dom.mjs";

const { isLearningNote, learningTable, isJapanese, isEmptyCell, kanjiParts, okuriganaSegments } = core;

const built = await esbuild.build({ entryPoints: ["src/render/learning.ts"], bundle: true, format: "esm", write: false });
const { decorateLearningTable } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);

const VOCAB = ["Nr.", "Wort", "Lesung", "Bedeutung", "Beispiel"];
const KANJI = ["Kanji", "Bedeutung", "On", "Kun", "Striche", "Bestandteile", "Wörter"];

/** A table in a section; a cell is a text or a list of texts and [tag, text] pairs. */
function table(headings, ...rows) {
	const add = (parent, tag) => parent.appendChild(document.createElement(tag));
	const section = document.createElement("div");
	const t = add(section, "table");
	const put = (parent, content) => {
		for (const part of Array.isArray(content) ? content : [content]) {
			if (Array.isArray(part)) put(add(parent, part[0]), part[1]);
			else if (part) parent.appendChild(document.createTextNode(part));
		}
	};
	const fill = (tr, tag, cells) => cells.forEach((c) => put(add(tr, tag), c));
	fill(add(add(t, "thead"), "tr"), "th", headings);
	const body = add(t, "tbody");
	for (const r of rows) fill(add(body, "tr"), "td", r);
	decorateLearningTable(t);
	return { section, t, wrap: section.children[0], cells: (i) => t.children[1].children[i].children };
}

describe("learning notes: model", () => {
	test("only notes with the class, as list or text", () => {
		assert.equal(isLearningNote({ cssclasses: ["wide", "learning"] }), true);
		assert.equal(isLearningNote({ cssclasses: "wide learning" }), true);
		assert.equal(isLearningNote({ cssclass: "learning" }), true);
		for (const fm of [null, undefined, {}, { cssclasses: ["learning-old"] }, { tags: ["learning"] }, { cssclasses: [null, 3] }]) assert.equal(isLearningNote(fm), false);
	});
	test("the headings decide the kind", () => {
		const kind = (...h) => learningTable(h).kind;
		assert.equal(kind(...VOCAB), "vocab");
		assert.equal(kind(...KANJI), "kanji");
		assert.equal(kind("Wort", "Bedeutung", "Gegenstück", "Bedeutung"), "pairs");
		assert.equal(kind("Wort", "Gegenstück", "Bedeutung", "Bedeutung"), "plain");
		assert.equal(kind("Verb", "Bedeutung", "höflich (ます)", "て-Form", "Vergangenheit"), "forms");
		assert.equal(kind("Bereich", "Minuten", "Neu am Tag"), "plain");
		assert.deepEqual(learningTable(VOCAB).roles, ["nr", "title", "reading", "meaning", "example"]);
	});
	test("Japanese, empty cells, components, okurigana", () => {
		assert.equal(isJapanese("コーヒーを二つ。"), true);
		assert.equal(isJapanese("Das Wort 水 heißt Wasser"), false);
		assert.equal(isJapanese("–"), false);
		assert.equal(isEmptyCell(" – "), true);
		assert.equal(isEmptyCell("4"), false);
		assert.deepEqual(kanjiParts("日 (Sonne, Tag) 尺 (Shaku (Maß))"), [{ part: "日", gloss: "Sonne, Tag" }, { part: "尺", gloss: "Shaku (Maß)" }]);
		assert.equal(kanjiParts("nur Text"), undefined);
		assert.deepEqual(okuriganaSegments("い（く）"), [{ text: "い", okurigana: false }, { text: "（く）", okurigana: true }]);
	});
});

describe("learning notes: table", () => {
	test("word list: reading below the word, example split by language", () => {
		const { wrap, t, cells } = table(VOCAB, ["1", "犬", "いぬ", "Hund", [["b", "犬"], "がいます。", ["br", ""], "Da ist ein Hund."]], ["2", "ラジオ", "", "Radio", "–"]);
		assert.ok(wrap.classList.contains("is-vocab"));
		assert.equal(t.children[0].children[0].children.length, 4);
		const [, word, meaning, example] = cells(0);
		assert.equal(word.textContent, "犬いぬ");
		assert.equal(word.getAttribute("lang"), "ja");
		assert.equal(meaning.getAttribute("lang"), null);
		assert.deepEqual(example.children[0].children.map((l) => [l.textContent, l.getAttribute("lang")]), [["犬がいます。", "ja"], ["Da ist ein Hund.", null]]);
		assert.equal(cells(1)[1].textContent, "ラジオ");
		assert.ok(cells(1)[3].classList.contains("is-empty"));
	});
	test("kanji: strokes below the character, readings in one piece, components as lines", () => {
		const { cells } = table(KANJI, ["一", "eins", "イチ、イツ", "ひと（つ）", "1", "日 (Sonne) 月 (Mond)", [["ruby", "一"], "、", ["ruby", "一"], "つ"]]);
		const [title, , on, kun, parts, words] = cells(0);
		assert.equal(title.textContent, "一1 Strich");
		assert.deepEqual(on.children[0].children.map((c) => c.textContent), ["イチ、", "イツ"]);
		assert.equal(kun.byClass("hv-lt-okurigana")[0].textContent, "（つ）");
		assert.deepEqual(parts.children[0].children.map((c) => c.textContent), ["日\u00a0Sonne", "月\u00a0Mond"]);
		assert.deepEqual(words.children[0].children.map((c) => c.textContent), ["一、", "一つ"]);
	});
	test("images, links and checkboxes are content", () => {
		const { cells } = table(VOCAB, ["1", "–", [["img", ""]], [["input", ""]], ["犬です。", ["br", ""], ["audio", ""]]]);
		const [, word, meaning, example] = cells(0);
		assert.equal(word.classList.contains("is-empty"), false);
		assert.ok(word.all().some((e) => e.tag === "img"));
		assert.equal(meaning.classList.contains("is-empty"), false);
		assert.ok(example.all().some((e) => e.tag === "audio"));
		const parts = table(KANJI, ["明", "hell", "", "", [["a", "8"]], [["a", "日"], " (Sonne)"], ""]).cells(0);
		assert.ok(parts[0].all().some((e) => e.tag === "a"));
		assert.ok(parts[4].all().some((e) => e.tag === "a"));
	});
	test("an empty word keeps its reading; no rows, no change", () => {
		const { cells } = table(VOCAB, ["1", "", "りんご", "Apfel", ""]);
		assert.equal(cells(0)[1].textContent, "りんご");
		assert.equal(cells(0)[1].classList.contains("is-empty"), false);
		assert.equal(table(VOCAB).section.byClass("hv-lt").length, 0);
	});
	test("furigana much wider than the word start with it", () => {
		const { cells } = table(["Wort", "Bedeutung", "Beispiel"], [[["ruby", ["急", ["rt", "きゅう"]]], "です"], "eilig", [["ruby", ["食", ["rt", "た"]]], "べる"]]);
		const [unit] = cells(0)[0].children;
		assert.ok(unit.classList.contains("hv-lt-unit"));
		assert.ok(unit.children[0].classList.contains("hv-lt-over"));
		assert.equal(cells(0)[0].textContent, "急きゅうです");
		assert.equal(cells(0)[2].all().find((e) => e.tag === "ruby").classList.contains("hv-lt-wide"), false);
	});
	test("furigana per character, headings like object properties, units", () => {
		const { cells } = table(["Wort", "Beispiel"], [[["ruby", ["東", ["rt", "とう"], "京", ["rt", "きょう"]]], "にいます"], ""]);
		assert.equal(cells(0)[0].children[0].classList.contains("hv-lt-over"), false);
		assert.ok(table(["Wort", "constructor", "Neu"], ["a", "b", "c"]).wrap.classList.contains("is-plain"));
		assert.equal(table(KANJI, ["日本語", "", "", "", "8 Striche", "", ""]).cells(0)[0].textContent, "日本語8 Striche");
		assert.deepEqual(learningTable(["Kanji", "On", "Bestandteile", "Bestandteile"]).roles, ["title", "readings", "parts", "other"]);
	});
	test("a second run and rows with missing cells do no harm", () => {
		const { section, t } = table(["Bereich", "Minuten", "Neu"], ["Vokabeln", "10"]);
		decorateLearningTable(t);
		assert.equal(section.byClass("hv-lt").length, 1);
		table(KANJI, ["一"]);
		table([], []);
	});
});
