import { test } from "node:test";
import assert from "node:assert/strict";
import * as c from "../build/test/core.mjs";

test("lyrics block: text and data part", () => {
	const src = "[Verse 1]\nI walk\n\n---\ntake: abc\naudio: \"[[take.mp3]]\"\ngliederung:\n  - zeile: I walk\n    teil: Intro\n";
	const p = c.splitLyricsBlock(src);
	assert.equal(p.text, "[Verse 1]\nI walk");
	const { data, issues } = c.parseLyricsData({ take: "abc", audio: "[[take.mp3]]", gliederung: [{ zeile: "I walk", teil: "Intro" }], foo: 1 });
	assert.equal(data.take, "abc");
	assert.equal(data.audio, "take.mp3");
	assert.equal(data.notes.gliederung.length, 1);
	assert.equal(issues.length, 1);
	assert.deepEqual(c.lyricsDataValues(data), { take: "abc", audio: "[[take.mp3]]", gliederung: [{ zeile: "I walk", teil: "Intro" }], foo: 1 });
	assert.equal(c.joinLyricsBlock("a\n", "take: x\n"), "a\n\n---\ntake: x");
	assert.equal(c.joinLyricsBlock("a", ""), "a");
	assert.equal(c.splitLyricsBlock("only text\n").data, undefined);
});

test("time tags: read, format, set, strip", () => {
	assert.equal(c.timeOfTag("[01:23.45]"), 83.45);
	assert.equal(c.timeOfTag("[Verse 1]"), undefined);
	assert.equal(c.formatTime(83.456), "01:23.46");
	assert.equal(c.lineTime("[00:05.00] Hello"), 5);
	assert.equal(c.setLineTime("a\nb", 1, 3.5), "a\n[00:03.50] b");
	assert.equal(c.setLineTime("[00:01.00] a", 0, undefined), "a");
	assert.equal(c.stripTimes("[00:01.00] a [whisper]"), "a [whisper]");
	// The card text ignores time tags.
	const s = c.lyricsStructure("[00:01.00] Hello there\n[00:03.00] Second line");
	assert.deepEqual(s.stanzas[0].lines.map((l) => l.text), ["Hello there", "Second line"]);
});

test("LRC: import with repeats and breaks, export", () => {
	const lrc = "[ti:Song]\n[ar:Rin]\n[00:01.00]First\n[00:03.50][00:10.00]Again\n[00:05.00]\n[00:06.00]After break <00:06.50>word\n";
	const p = c.parseLrc(lrc);
	assert.equal(p.title, "Song");
	assert.deepEqual(p.lines.map((l) => l.text), ["First", "Again", "", "After break word", "Again"]);
	const text = c.lrcToLyrics(lrc);
	assert.equal(text, "[00:01.00] First\n[00:03.50] Again\n\n[00:06.00] After break word\n[00:10.00] Again");
	assert.equal(c.lyricsToLrc(text, { title: "Song" }), "[ti:Song]\n[00:01.00]First\n[00:03.50]Again\n[00:06.00]After break word\n[00:10.00]Again\n");
});

test("strip metatags keeps the stanzas of the card", () => {
	assert.equal(c.stripMetatags("[Verse 1]\nOne\nTwo\n\n[Whisper]\n\nThree\n\n[Hook]\nFour"), "One\nTwo\nThree\n\nFour");
});

test("diff: repetitions, new and missing lines, metatags ignored", () => {
	const prompt = "[Verse]\nRun, run\nDon't look back\nIt's only the night\n[Hook]\nHold on";
	const sung = "[00:01.00] Run run\n[00:02.00] Don't look back!\n[00:03.00] Don't look back\n[00:04.00] Yeah yeah\n\n[00:05.00] Hold on";
	const d = c.diffLyrics(prompt, sung);
	assert.deepEqual(d.sung, ["gleich", "gleich", "wiederholung", "neu", "gleich"]);
	assert.deepEqual(d.missing, [{ text: "It's only the night", before: 4 }]);
});

test("YAML: replace one top-level key, keep the rest", () => {
	const src = "title: \"X\"\n# comment\ntext: |-\n  a\n  b\nstyle: |\n  long\nanmerkungen:\n  - id: a1\n    zeile: a\n";
	const out = c.replaceTopKey(src, "text", "text: |-\n  c\n");
	assert.equal(out, "title: \"X\"\n# comment\ntext: |-\n  c\nstyle: |\n  long\nanmerkungen:\n  - id: a1\n    zeile: a\n");
	assert.equal(c.replaceTopKey(out, "anmerkungen", undefined), "title: \"X\"\n# comment\ntext: |-\n  c\nstyle: |\n  long\n");
	assert.equal(c.replaceTopKey("a: 1\n", "b", "b: 2\n"), "a: 1\nb: 2\n");
	// A comment between the entries is kept, once.
	const noted = c.replaceTopKey("a: 1\nx:\n  - 1\n# second round\n  - 2\ny: 3", "x", "x: 0\n");
	assert.equal(noted, "a: 1\n# second round\nx: 0\ny: 3");
	assert.equal(c.replaceTopKey(noted, "x", "x: 5\n"), "a: 1\n# second round\nx: 5\ny: 3");
	// Lists without indentation belong to their key.
	assert.equal(c.replaceTopKey("x:\n- 1\n- 2\ny: 3", "x", "x: 0\n"), "x: 0\ny: 3");
});

test("suno: prompt fields", () => {
	const { block, issues } = c.parseSuno({ style: "s", text: "[Verse]\nHi", "text-stand": "generiert", "voice-id": "v1", "take-id": "t1", referenz: "[[ref.mp3]]", anmerkungen: [] });
	assert.deepEqual([block.text, block.textStand, block.voiceId, block.takeId, block.referenz], ["[Verse]\nHi", "generiert", "v1", "t1", "[[ref.mp3]]"]);
	assert.equal(issues.length, 0);
	assert.equal(c.parseSuno({ style: "s", "text-stand": "foo" }).issues.length, 1);
});

test("YAML: comments are found, a # inside a text is none", () => {
	const src = `a: 1 # one
b: "x # no" # two
c: 'it''s # no'
d: |- # three
  # no
  text

  - # no
e:
  - f: |
      # no
    g: h#no
  # four
  - "runs on
    # no" # five
i: [1, 2] # six
j: don't # seven`;
	assert.deepEqual(c.yamlComments(src), ["# one", "# two", "# three", "# four", "# five", "# six", "# seven"]);
});
