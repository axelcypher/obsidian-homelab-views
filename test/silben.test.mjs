import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../build/test/core.mjs";

test("contractions: I've is one syllable, didn't two", () => {
	for (const [w, n] of [["I've", 1], ["I’ve", 1], ["I´ve", 1], ["we're", 1], ["don't", 1], ["can't", 1], ["didn't", 2], ["couldn't", 2], ["it'll", 2], ["I'll", 1], ["could've", 2], ["it's", 1]])
		assert.equal(m.syllables(w), n, w);
	assert.deepEqual(m.syllableParts("I've"), ["I've"]);
	assert.deepEqual(m.syllableParts("didn't"), ["did", "n't"]);
	assert.equal(m.stressPattern(m.lineStress("I´ve seen")), "x/");
});

test("syllables split by hand: T|V and the stress on V", () => {
	const auto = m.lineStress("I watch TV all night");
	assert.equal(auto.length, 5);
	const hand = m.lineStress("I watch TV all night", ["T|V"]);
	assert.equal(m.stressPattern(hand), "x/x///");
	assert.equal(m.syllableText("I watch TV all night", hand), "I watch T|V all night");
	assert.deepEqual(m.syllableSplits("I watch TV all night", "I watch T|V all night"), { silben: ["T|V"] });
	assert.deepEqual(m.syllableSplits("Never gonna stop", "Never gon|na stop"), { silben: ["Never"] });
	assert.ok("error" in m.syllableSplits("I watch TV", "I watch radio"));
});

test("betonung with silben: parsed, written, used in the view", () => {
	const { notes, issues } = m.parseLyricsNotes({ betonung: [{ zeile: "I watch TV all night", silben: ["T|V"] }, { zeile: "x", silben: "a|b c|d", muster: "x//x" }] });
	assert.deepEqual(issues, []);
	assert.deepEqual(notes.betonung[0], { zeile: "I watch TV all night", silben: ["T|V"] });
	assert.deepEqual(notes.betonung[1].silben, ["a|b", "c|d"]);
	assert.deepEqual(m.lyricsNotesData(notes).betonung[0], { zeile: "I watch TV all night", silben: ["T|V"] });
	const lv = m.annotateLyrics("I watch TV all night", notes);
	const l = lv.stanzas[0].lines[0];
	assert.equal(l.meter, "x/x///");
	assert.equal(l.manualSplit, true);
	assert.equal(l.syllables, 6);
	// Flipping a stress keeps the split
	const n2 = m.setStress(notes, "I watch TV all night", "x///x/".slice(0, 6));
	assert.deepEqual(n2.betonung.find((o) => o.zeile === "I watch TV all night").silben, ["T|V"]);
	assert.equal(m.setLineStress(notes, "I watch TV all night", undefined, undefined).betonung.length, 1);
});

test("sound groups overlap and mark parts of words", () => {
	const text = "staring at the ceiling\nI just want to leave\nnobody is talking\nsingle file";
	const { notes } = m.parseLyricsNotes({
		klang: [
			{ art: "Assonanz", laut: "/iː/", stellen: [{ zeile: "staring at the ceiling", stelle: "cei" }, { zeile: "I just want to leave", stelle: "lea" }] },
			{ art: "unbetonter Reim", laut: "/ɪŋ/", stellen: [{ zeile: "staring at the ceiling", stelle: "ing", treffer: 2 }, { zeile: "nobody is talking", stelle: "ing" }] },
			{ art: "Alliteration", laut: "/s/", stellen: [{ zeile: "staring at the ceiling", stelle: "ceiling" }, { zeile: "single file", stelle: "s" }] },
		],
	});
	const lv = m.annotateLyrics(text, notes);
	const l = lv.stanzas[0].lines[0];
	assert.equal(l.sound.length, 3);
	const segs = m.lineSegments("staring at the ceiling", l.sound);
	const cei = segs.find((s) => s.text === "cei");
	assert.deepEqual(cei.marks.sort(), ["k1#0", "k3#0"]);
	const ing = segs[segs.length - 1];
	assert.equal(ing.text, "ing");
	assert.deepEqual(ing.marks.sort(), ["k2#0", "k3#0"]);
	assert.deepEqual(m.soundWord(lv.lines, notes.klang[1].stellen[0]), { before: "ceil", part: "ing", after: "" });
	assert.ok(m.SOUND_KINDS.includes("unbetonter Reim"));
});
