import { test } from "node:test";
import assert from "node:assert/strict";
import {
	parseLyricsNotes,
	lyricsNotesData,
	annotateLyrics,
	anchorOf,
	lineSegments,
	cleanLine,
	newAnnotation,
	acceptSuggestion,
	setSection,
	EMPTY_NOTES,
	setRhyme,
	setCodeBlock,
	codeBlockRanges,
	songLines,
	lyricsStructure,
} from "../build/test/core.mjs";

const LYRICS = `[Intro - hum]

[Verse 1]
I walk the  street [soft] at night
The lamps are burning bright
I walk the  street [soft] at night

[Chorus]
Hold on
Hold on
[End]`;

test("annotations: parse, defaults and data round trip", () => {
	const { notes, issues } = parseLyricsNotes({
		anmerkungen: [
			{ id: "a1", zeile: "The lamps are burning bright", stelle: "burning", art: "vorschlag", ersatz: "glowing", status: "offen" },
			{ zeile: "Hold on", nr: 2, art: "kommentar", notiz: "zu kurz" },
			{ zeile: "x", art: "quatsch", status: "egal" },
		],
		gliederung: [{ zeile: "Hold on", teil: "Hook" }],
		reime: [{ zeile: "Hold on", reim: "c" }, { zeile: "y", reim: "AB" }],
	});
	assert.equal(notes.anmerkungen.length, 3);
	assert.equal(notes.anmerkungen[1].id, "a2");
	assert.equal(notes.anmerkungen[1].status, "offen");
	assert.equal(notes.anmerkungen[1].nr, 2);
	assert.equal(notes.anmerkungen[2].art, "kommentar");
	assert.equal(notes.reime.length, 1);
	assert.equal(notes.reime[0].reim, "C");
	assert.ok(issues.length >= 3);
	const data = lyricsNotesData(notes);
	assert.deepEqual(Object.keys(data), ["anmerkungen", "gliederung", "reime"]);
	assert.deepEqual(data.anmerkungen[0], { id: "a1", zeile: "The lamps are burning bright", stelle: "burning", art: "vorschlag", ersatz: "glowing", status: "offen" });
	assert.deepEqual(parseLyricsNotes(null).notes, { anmerkungen: [], gliederung: [], reime: [], klang: [], betonung: [] });
});

test("annotations: clean line keeps positions in the written line", () => {
	const cl = cleanLine("  I walk the  street [soft] at night ");
	assert.equal(cl.clean, "I walk the street at night");
	assert.equal(cl.toRaw[0], 2);
	assert.equal("  I walk the  street [soft] at night "[cl.toRaw[cl.clean.indexOf("at")]], "a");
	assert.equal(cl.toRaw[cl.clean.indexOf("at")], 28);
});

test("annotations: segments with tags and marks", () => {
	const segs = lineSegments("[Intro] Hey [x] you", [{ id: "a1", start: 0, end: 3 }]);
	assert.deepEqual(
		segs.map((s) => [s.text, s.tag, s.start, s.marks.join()]),
		[
			["[Intro]", true, undefined, ""],
			[" ", false, undefined, ""],
			["Hey", false, 0, "a1"],
			[" ", false, 3, ""],
			["[x]", true, undefined, ""],
			[" ", false, undefined, ""],
			["you", false, 4, ""],
		],
	);
	assert.equal(segs.filter((s) => !s.tag && s.start !== undefined).map((s) => s.text).join(""), "Hey you");
});

test("annotations: view model with overrides and marks", () => {
	const notes = parseLyricsNotes({
		anmerkungen: [
			{ id: "a1", zeile: "I walk the street at night", nr: 2, stelle: "night", art: "kommentar" },
			{ id: "a2", zeile: "Gone line", art: "kommentar" },
			{ id: "a3", zeile: "Hold on", art: "kommentar", status: "erledigt" },
		],
		gliederung: [{ zeile: "Hold on", teil: "Hook" }, { zeile: "I walk the street at night", teil: "" }],
		reime: [{ zeile: "The lamps are burning bright", reim: "-" }],
	}).notes;
	const v = annotateLyrics(LYRICS, notes);
	assert.equal(v.stanzas.length, 2);
	assert.equal(v.stanzas[0].section, undefined);
	assert.equal(v.stanzas[0].manualSection, true);
	assert.equal(v.stanzas[1].section, "Hook");
	assert.equal(v.stanzas[0].lines[1].rhyme, "-");
	assert.equal(v.stanzas[0].lines[1].rhymed, false);
	assert.equal(v.stanzas[0].lines[0].rhymed, true);
	assert.deepEqual(v.stanzas[0].lines[2].marks.map((m) => [m.id, m.start, m.end]), [["a1", 21, 26]]);
	assert.equal(v.stanzas[0].lines[0].marks.length, 0);
	assert.deepEqual(v.orphans, ["a2"]);
	// Without overrides the section comes from the metatags: the last section tag, earlier ones have no sung lines.
	const auto = annotateLyrics(LYRICS).stanzas[0];
	assert.equal(auto.section, "Verse 1");
	assert.deepEqual(auto.before, ["Intro"]);
	assert.equal(auto.manualBefore, false);
	// A section set by hand keeps the instrumental part from the metatags.
	assert.deepEqual(v.stanzas[0].before, ["Intro"]);
});

test("annotations: sections without sung lines (vorher, 1.30.0)", () => {
	const text = "[Intro]\n\n[Instrumental break - guitars]\n\n[Verse 1]\nLine one\nLine two\n\n[Chorus]\nHold on\n\n[Outro - fade]\n[End]";
	const s = annotateLyrics(text);
	assert.deepEqual(s.stanzas[0].before, ["Intro", "Instrumental break"]);
	assert.equal(s.stanzas[0].section, "Verse 1");
	assert.deepEqual(s.stanzas[1].before, []);
	assert.deepEqual(s.structure.after, ["Outro"]);
	// By hand: as list or as text with commas; [] = none.
	const notes = parseLyricsNotes({ gliederung: [{ zeile: "Line one", teil: "Strophe", vorher: "Intro, Solo" }, { zeile: "Hold on", teil: "Chorus", vorher: [] }] }).notes;
	const m = annotateLyrics(text, notes);
	assert.deepEqual(m.stanzas[0].before, ["Intro", "Solo"]);
	assert.equal(m.stanzas[0].manualBefore, true);
	assert.deepEqual(m.stanzas[1].before, []);
	assert.equal(m.stanzas[1].manualBefore, true);
	// Round trip through setSection and the data part.
	const set = setSection(EMPTY_NOTES, "Line one", "Verse 1", ["Intro", "Bass solo"]);
	assert.deepEqual(set.gliederung, [{ zeile: "Line one", teil: "Verse 1", vorher: ["Intro", "Bass solo"] }]);
	assert.deepEqual(setSection(EMPTY_NOTES, "Line one", "Verse 1").gliederung, [{ zeile: "Line one", teil: "Verse 1" }]);
});

test("annotations: new annotation from a selection", () => {
	const lines = songLines(lyricsStructure(LYRICS));
	const notes = { anmerkungen: [{ id: "a4", zeile: "x", art: "kommentar", status: "offen" }], gliederung: [], reime: [] };
	const a = newAnnotation(notes, lines, 2, 2, 7, "vorschlag", { ersatz: "run\nfast" });
	assert.deepEqual(a, { id: "a5", zeile: "I walk the street at night", nr: 2, stelle: "walk", art: "vorschlag", ersatz: "run fast", status: "offen" });
	const whole = newAnnotation(notes, lines, 1, 0, 28, "kommentar", { notiz: " ok " });
	assert.equal(whole.stelle, undefined);
	assert.equal(whole.notiz, "ok");
	const second = newAnnotation(notes, lines, 3, 5, 7, "kommentar", {});
	assert.equal(second.stelle, "on");
	assert.equal(second.nr, undefined);
});

test("annotations: accepting a suggestion edits the lyrics and moves anchors", () => {
	const notes = parseLyricsNotes({
		anmerkungen: [
			{ id: "a1", zeile: "I walk the street at night", nr: 2, stelle: "street", art: "vorschlag", ersatz: "avenue" },
			{ id: "a2", zeile: "I walk the street at night", nr: 2, stelle: "night", art: "kommentar" },
			{ id: "a3", zeile: "I walk the street at night", stelle: "walk", art: "kommentar" },
		],
		reime: [{ zeile: "I walk the street at night", nr: 2, reim: "A" }],
		gliederung: [{ zeile: "I walk the street at night", teil: "Verse" }],
	}).notes;
	const r = acceptSuggestion(LYRICS, notes, "a1", "2026-12-18");
	assert.ok(!("error" in r));
	assert.equal(r.source.split("\n")[5], "I walk the  avenue [soft] at night");
	assert.equal(r.source.split("\n")[3], "I walk the  street [soft] at night");
	const [a1, a2, a3] = r.notes.anmerkungen;
	assert.equal(a1.status, "übernommen");
	assert.equal(a1.datum, "2026-12-18");
	assert.equal(a2.zeile, "I walk the avenue at night");
	assert.equal(a2.nr, undefined);
	assert.equal(a3.zeile, "I walk the street at night");
	assert.deepEqual(r.notes.reime, [{ zeile: "I walk the avenue at night", reim: "A" }]);
	assert.equal(r.notes.gliederung.length, 2);
	const tagged = acceptSuggestion(LYRICS, parseLyricsNotes({ anmerkungen: [{ id: "a1", zeile: "I walk the street at night", stelle: "street at", art: "vorschlag", ersatz: "x" }] }).notes, "a1");
	assert.ok("error" in tagged);
	const whole = acceptSuggestion(LYRICS, parseLyricsNotes({ anmerkungen: [{ id: "a1", zeile: "The lamps are burning bright", art: "vorschlag", ersatz: "New line" }] }).notes, "a1");
	assert.equal(whole.source.split("\n")[4], "New line");
});

test("annotations: manual section and rhyme set and reset", () => {
	let n = { anmerkungen: [], gliederung: [], reime: [] };
	n = setSection(n, "Hold on", "Hook");
	n = setSection(n, "Hold on", "Post-Chorus");
	assert.deepEqual(n.gliederung, [{ zeile: "Hold on", teil: "Post-Chorus" }]);
	n = setSection(n, "Hold on", undefined);
	assert.equal(n.gliederung.length, 0);
	n = setRhyme(n, "x", "b");
	assert.deepEqual(n.reime, [{ zeile: "x", reim: "B" }]);
});

test("annotations: code block set or appended", () => {
	const note = "# Song\n\n```lyrics\nla\n```\n\n```annotationen\nalt: 1\n```\n";
	assert.equal(codeBlockRanges(note, "annotationen")[0].open, 6);
	assert.equal(setCodeBlock(note, "annotationen", "neu: 2\n"), "# Song\n\n```lyrics\nla\n```\n\n```annotationen\nneu: 2\n```\n");
	assert.equal(setCodeBlock(note, "lyrics", "da\ndi"), "# Song\n\n```lyrics\nda\ndi\n```\n\n```annotationen\nalt: 1\n```\n");
	assert.equal(
		setCodeBlock("# Song\n\ntext\n\n", "annotationen", "a: 1", 0, "## Anmerkungen"),
		"# Song\n\ntext\n\n## Anmerkungen\n\n```annotationen\na: 1\n```\n",
	);
	assert.equal(setCodeBlock("a\r\n```x\r\n1\r\n```\r\n", "x", "2"), "a\r\n```x\r\n2\r\n```\r\n");
});

import * as core2 from "../build/test/core.mjs";

test("analysis: impure rhyme A′ only between stressed endings", () => {
	const { rhymeScheme } = core2;
	const lines = ["Every window shows the same", "Every mirror tells me lies", "Stay"];
	const r = rhymeScheme(lines);
	assert.equal(r[2].rhyme, "A′");
	assert.equal(core2.rhymeBase("A′"), "A");
});

test("analysis: stress guess per syllable", () => {
	const { lineStress, stressPattern } = core2;
	assert.equal(stressPattern(lineStress("I talk until the streetlights die")), "x/x/x/x/");
});

test("analysis: sound groups, stress and stilmittel are kept in the block", () => {
	const { notes, issues } = parseLyricsNotes({
		anmerkungen: [{ id: "a1", zeile: "I walk the street at night", bis: "The lamps are burning bright", art: "stilmittel", typ: "Parallelismus", status: "erledigt" }],
		klang: [{ id: "k1", art: "Assonanz", laut: "/aɪ/", stellen: [{ zeile: "I walk the street at night", stelle: "night" }] }],
		betonung: [{ zeile: "The lamps are burning bright", muster: "x/x/x/" }, { zeile: "x", muster: "abc" }],
	});
	assert.equal(notes.anmerkungen[0].status, "offen");
	assert.equal(notes.klang[0].stellen.length, 1);
	assert.equal(notes.betonung.length, 1);
	assert.ok(issues.length >= 1);
	const data = lyricsNotesData(notes);
	assert.equal(data.anmerkungen[0].status, undefined);
	assert.equal(data.anmerkungen[0].bis, "The lamps are burning bright");
	assert.deepEqual(data.klang[0].stellen, [{ zeile: "I walk the street at night", stelle: "night" }]);
	const v = annotateLyrics(LYRICS, notes);
	assert.equal(v.devices[0].from, 0);
	assert.equal(v.devices[0].to, 1);
	assert.equal(v.stanzas[0].lines[1].meter, "x/x/x/");
	assert.equal(v.stanzas[0].lines[1].manualStress, true);
});

test("analysis: add a passage to a sound group, change and drop it", () => {
	const { addSound, updateSound, passageAt, setStress } = core2;
	const lines = songLines(lyricsStructure(LYRICS));
	const p = passageAt(lines, 1, 14, 21);
	assert.equal(p.stelle, "burning");
	let n = addSound(parseLyricsNotes(null).notes, undefined, p, { art: "Assonanz" });
	assert.equal(n.klang[0].id, "k1");
	n = addSound(n, "k1", passageAt(lines, 0, 0, 1));
	assert.equal(n.klang[0].stellen.length, 2);
	n = updateSound(n, "k1", { laut: "/aɪ/", remove: 0 });
	assert.deepEqual([n.klang[0].laut, n.klang[0].stellen.length], ["/aɪ/", 1]);
	assert.equal(updateSound(n, "k1", { drop: true }).klang.length, 0);
	assert.equal(setStress(n, "x", "x/").betonung.length, 1);
});

/** Accepts `id` in these lyrics; the notes are written as in the block. */
const strike = (lyrics, notes, id = "a1") => {
	const r = acceptSuggestion(lyrics, parseLyricsNotes(notes).notes, id);
	assert.ok(!("error" in r), r.error);
	return r;
};
const cut = (zeile, more = {}) => ({ id: "a1", zeile, art: "vorschlag", ersatz: "", ...more });

test("strike: a line goes with its time, a metatag beside it stays, no space before a comma", () => {
	assert.equal(strike("[00:01.00] A\n[00:02.00] B\n[00:03.00] C", { anmerkungen: [cut("B")] }).source, "[00:01.00] A\n[00:03.00] C");
	assert.equal(strike("A\n[00:02.00] [soft] B\nC", { anmerkungen: [cut("B")] }).source, "A\n[soft]\nC");
	assert.equal(strike("I sing (in the rain), now", { anmerkungen: [cut("I sing (in the rain), now", { stelle: "rain" })] }).source, "I sing (in the), now");
	assert.equal(strike("I love you, baby", { anmerkungen: [cut("I love you, baby", { stelle: "you" })] }).source, "I love, baby");
});

test("strike: what sat on a repeated line does not move to the next equal one", () => {
	const notes = {
		anmerkungen: [cut("Hey"), { id: "a2", zeile: "Hey", art: "vorschlag", ersatz: "Ho" }, { id: "a3", zeile: "Hey", stelle: "Hey", art: "kommentar", notiz: "x" }, { id: "a4", zeile: "Hey", nr: 2, art: "kommentar", notiz: "y" }],
		klang: [{ id: "k1", art: "Reim", stellen: [{ zeile: "Hey", stelle: "Hey" }] }],
	};
	const r = strike("Hey\nVerse\nHey\nEnd", notes);
	assert.equal(r.source, "Verse\nHey\nEnd");
	assert.match(acceptSuggestion(r.source, r.notes, "a2").error, /steht nicht mehr im Text/);
	const lines = songLines(lyricsStructure(r.source));
	assert.equal(anchorOf(lines, r.notes.anmerkungen[2]), undefined);
	assert.equal(anchorOf(lines, r.notes.klang[0].stellen[0]), undefined);
	assert.equal(anchorOf(lines, r.notes.anmerkungen[3]).line, 1, "the note of the second Hey stays with it");
});

test("a setting for one occurrence never becomes one for all", () => {
	const lyrics = "Hey\nB\nHey\nC\nHey";
	const second = strike(lyrics, { anmerkungen: [cut("Hey")], reime: [{ zeile: "Hey", nr: 2, reim: "X" }] });
	assert.deepEqual(second.notes.reime, [{ zeile: "Hey", nr: 1, reim: "X" }]);
	const other = strike(lyrics, { anmerkungen: [cut("B", { ersatz: "D" })], reime: [{ zeile: "Hey", nr: 1, reim: "X" }] });
	assert.deepEqual(other.notes.reime, [{ zeile: "Hey", nr: 1, reim: "X" }]);
});

test("code block: the fence grows when a line of the content would close it", () => {
	const out = setCodeBlock("a\n\n```lyrics\nla\n```\nb\n", "lyrics", "x\n```\ny");
	assert.equal(out, "a\n\n````lyrics\nx\n```\ny\n````\nb\n");
	assert.equal(setCodeBlock(out, "lyrics", "z"), "a\n\n````lyrics\nz\n````\nb\n");
});

test("strike: a closed note does not come back on the next equal line", () => {
	const r = strike("Hey\nVerse\nHey", { anmerkungen: [cut("Hey"), { id: "a2", zeile: "Hey", art: "vorschlag", ersatz: "Ho", status: "verworfen" }, { id: "a3", zeile: "Hey", nr: 2, notiz: "x", status: "erledigt" }] });
	const lines = songLines(lyricsStructure(r.source));
	assert.deepEqual(r.notes.anmerkungen.map((a) => anchorOf(lines, a)?.line), [undefined, undefined, 1]);
	// Struck stays struck through the note's YAML, also when an equal line comes in later.
	const kept = parseLyricsNotes(lyricsNotesData(r.notes)).notes;
	assert.equal(kept.anmerkungen[1].nr, 0);
	assert.equal(anchorOf(songLines(lyricsStructure("Hey\nHey\nHey")), kept.anmerkungen[1]), undefined);
});

test("a range keeps its last line when equal lines change", () => {
	const LINES = "A one\nB two\nR rain\nchorus\nR rain\nD four\nR rain";
	const device = (zeile) => ({ id: "a9", zeile, bis: "R rain", art: "stilmittel", typ: "Anapher" });
	const range = (zeile, nr, ersatz) => {
		const r = strike(LINES, { anmerkungen: [cut("R rain", { nr, ersatz }), device(zeile)] });
		const { from, to } = annotateLyrics(r.source, r.notes).devices[0];
		return [from, to];
	};
	assert.deepEqual(range("A one", 1, ""), [0, 1], "struck: ends with the line before");
	assert.deepEqual(range("A one", 3, "R snow"), [0, 2]);
	assert.deepEqual(range("A one", 1, "R snow"), [0, 2]);
	assert.deepEqual(range("D four", 1, "R snow"), [5, 6]);
	// The same text stands in between: bis-nr says which one is meant.
	const lines = songLines(lyricsStructure("X\nY\nX\nY"));
	const a = newAnnotation(EMPTY_NOTES, lines, 0, 0, 0, "stilmittel", { typ: "Anapher" }, 3);
	const kept = parseLyricsNotes(lyricsNotesData({ ...EMPTY_NOTES, anmerkungen: [a] })).notes;
	assert.equal(annotateLyrics("X\nY\nX\nY", kept).devices[0].to, 3);
});

test("a replacement that reads like other lines gives its settings only to the changed line", () => {
	const r = strike("Hey\nB\nHey", { anmerkungen: [cut("B", { ersatz: "Hey" })], reime: [{ zeile: "B", reim: "X" }] });
	assert.deepEqual(r.notes.reime, [{ zeile: "B", reim: "X" }, { zeile: "Hey", nr: 2, reim: "X" }]);
});
