/**
 * Writing from the lyrics card: annotations, manual sections and rhyme letters go into the
 * `annotationen` block of the song note (created under „## Anmerkungen“ when missing); an
 * accepted suggestion also changes the lyrics block. Nothing ends up in the metatags.
 */
import { App, Modal, Notice, TFile, parseYaml, stringifyYaml } from "obsidian";
import {
	LyricsNotes,
	acceptSuggestion,
	lyricsNotesData,
	newAnnotation,
	parseLyricsNotes,
	setCodeBlock,
	setRhyme,
	setSection,
	songLines,
	updateAnnotation,
} from "./model/annotations";
import { findCodeBlocks, findLyrics, lyricsStructure } from "./model/song";
import type { LyricsEdit } from "./render/song";

interface Field {
	key: string;
	label: string;
	value?: string;
	multiline?: boolean;
	placeholder?: string;
}
interface Choice {
	label: string;
	value: string;
	cta?: boolean;
	warning?: boolean;
}

/** A small form: some text fields and a row of buttons; the chosen button and the values come back. */
class FormModal extends Modal {
	private done = false;
	constructor(
		app: App,
		private heading: string,
		private intro: string | undefined,
		private fields: Field[],
		private choices: Choice[],
		private onDone: (choice: string, values: Record<string, string>) => void,
	) {
		super(app);
	}

	onOpen() {
		const { contentEl } = this;
		this.titleEl.setText(this.heading);
		contentEl.addClass("hv-lyr-modal");
		if (this.intro) contentEl.createDiv({ cls: "hv-lyr-modal-intro", text: this.intro });
		const inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement>();
		for (const f of this.fields) {
			const row = contentEl.createDiv("hv-lyr-modal-field");
			row.createEl("label", { text: f.label });
			const input = f.multiline ? row.createEl("textarea") : row.createEl("input", { type: "text" });
			input.value = f.value ?? "";
			if (f.placeholder) input.placeholder = f.placeholder;
			if (f.multiline) (input as HTMLTextAreaElement).rows = 3;
			inputs.set(f.key, input);
			input.addEventListener("keydown", (ev: Event) => {
				const e = ev as KeyboardEvent;
				if (e.key === "Enter" && (!f.multiline || e.ctrlKey || e.metaKey)) {
					e.preventDefault();
					const cta = this.choices.find((c) => c.cta);
					if (cta) finish(cta.value);
				}
			});
		}
		const finish = (value: string) => {
			if (this.done) return;
			this.done = true;
			const values: Record<string, string> = {};
			for (const [k, i] of inputs) values[k] = i.value;
			this.close();
			if (value) this.onDone(value, values);
		};
		const bar = contentEl.createDiv("modal-button-container");
		for (const c of this.choices) {
			const b = bar.createEl("button", { text: c.label, cls: c.cta ? "mod-cta" : c.warning ? "mod-warning" : "" });
			b.addEventListener("click", () => finish(c.value));
		}
		bar.createEl("button", { text: "Abbrechen" }).addEventListener("click", () => finish(""));
		window.setTimeout(() => {
			const first = inputs.values().next().value;
			first?.focus();
			if (first instanceof HTMLInputElement) first.select();
		}, 0);
	}

	onClose() {
		this.contentEl.empty();
	}
}

function today(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type Change = (notes: LyricsNotes, lyrics: string) => { notes: LyricsNotes; lyrics?: string } | { error: string };

/** Reads the notes of a song note's annotationen block (undefined when it is not valid YAML). */
export function readLyricsNotes(note: string): { notes: LyricsNotes; issues: ReturnType<typeof parseLyricsNotes>["issues"] } {
	const block = findCodeBlocks(note, "annotationen")[0];
	if (block === undefined || !block.trim()) return parseLyricsNotes(null);
	try {
		return parseLyricsNotes(parseYaml(block));
	} catch (e) {
		return {
			notes: parseLyricsNotes(null).notes,
			issues: [{ field: "annotationen", message: `Kein gültiges YAML: ${(e as Error).message}`, severity: "error" }],
		};
	}
}

/** Applies one change to the note in a single write (annotationen block, lyrics block). */
async function change(app: App, path: string, run: Change) {
	const file = app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) return;
	let problem: string | undefined;
	await app.vault.process(file, (note) => {
		const lyrics = findLyrics(note);
		if (lyrics === undefined) {
			problem = "Kein lyrics-Block in der Notiz.";
			return note;
		}
		const block = findCodeBlocks(note, "annotationen")[0];
		let notes: LyricsNotes;
		try {
			notes = parseLyricsNotes(block?.trim() ? parseYaml(block) : null).notes;
		} catch {
			problem = "Der annotationen-Block ist kein gültiges YAML; bitte zuerst dort korrigieren.";
			return note;
		}
		const r = run(notes, lyrics);
		if ("error" in r) {
			problem = r.error;
			return note;
		}
		let out = note;
		if (r.lyrics !== undefined) out = setCodeBlock(out, "lyrics", r.lyrics);
		const data = lyricsNotesData(r.notes);
		const yaml = Object.keys(data).length ? stringifyYaml(data) : "";
		if (block !== undefined || yaml) out = setCodeBlock(out, "annotationen", yaml, 0, "## Anmerkungen");
		return out;
	});
	if (problem) new Notice(`Lyrics: ${problem}`);
}

/**
 * The editing hooks of a lyrics card. `lines` are the song lines as the card drew them; a
 * change is refused when the line no longer reads the same in the note.
 */
export function lyricsEditor(app: App, path: string, shown: string): LyricsEdit {
	const shownLines = songLines(lyricsStructure(shown));
	const lineAt = (lyrics: string, index: number) => {
		const lines = songLines(lyricsStructure(lyrics));
		const want = shownLines[index];
		return want && lines[index]?.text === want.text ? { lines, line: lines[index] } : undefined;
	};
	const stale = { error: "Der Text hat sich inzwischen geändert; bitte noch einmal versuchen." };
	const form = (heading: string, intro: string | undefined, fields: Field[], choices: Choice[], onDone: (c: string, v: Record<string, string>) => void) =>
		new FormModal(app, heading, intro, fields, choices, onDone).open();

	return {
		annotate(index, start, end, art) {
			const line = shownLines[index];
			if (!line) return;
			const passage = line.text.slice(start, end).trim();
			const fields: Field[] =
				art === "vorschlag"
					? [
							{ key: "ersatz", label: "Ersetzen durch", value: passage, placeholder: "leer = streichen" },
							{ key: "notiz", label: "Notiz (optional)", multiline: true },
						]
					: [{ key: "notiz", label: "Kommentar", multiline: true }];
			form(art === "vorschlag" ? "Vorschlag" : "Kommentar", `„${passage || line.text}“`, fields, [{ label: "Speichern", value: "ok", cta: true }], (_c, v) =>
				void change(app, path, (notes, lyrics) => {
					const at = lineAt(lyrics, index);
					if (!at) return stale;
					const a = newAnnotation(notes, at.lines, index, start, end, art, { notiz: v.notiz, ersatz: v.ersatz, datum: today() });
					return { notes: { ...notes, anmerkungen: [...notes.anmerkungen, a] } };
				}),
			);
		},
		edit(id) {
			const file = app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) return;
			void app.vault.cachedRead(file).then((note) => {
				const a = readLyricsNotes(note).notes.anmerkungen.find((x) => x.id === id);
				if (!a) return;
				const fields: Field[] = [];
				if (a.art === "vorschlag") fields.push({ key: "ersatz", label: "Ersetzen durch", value: a.ersatz ?? "", placeholder: "leer = streichen" });
				fields.push({ key: "notiz", label: a.art === "vorschlag" ? "Notiz (optional)" : "Kommentar", value: a.notiz ?? "", multiline: true });
				form(a.art === "vorschlag" ? "Vorschlag bearbeiten" : "Kommentar bearbeiten", `„${a.stelle ?? a.zeile}“`, fields, [{ label: "Speichern", value: "ok", cta: true }], (_c, v) =>
					void change(app, path, (notes) => {
						const upd: Partial<typeof a> = { notiz: v.notiz?.trim() || undefined };
						if (a.art === "vorschlag") upd.ersatz = (v.ersatz ?? "").replace(/\s*\n\s*/g, " ");
						return { notes: updateAnnotation(notes, id, upd) };
					}),
				);
			});
		},
		accept(id) {
			void change(app, path, (notes, lyrics) => {
				const r = acceptSuggestion(lyrics, notes, id, today());
				return "error" in r ? r : { notes: r.notes, lyrics: r.source };
			});
		},
		setStatus(id, status) {
			void change(app, path, (notes) => ({ notes: updateAnnotation(notes, id, { status, datum: today() }) }));
		},
		section(index, current, manual) {
			const line = shownLines[index];
			if (!line) return;
			const choices: Choice[] = [
				{ label: "Speichern", value: "set", cta: true },
				{ label: "Kein Teil", value: "none" },
			];
			if (manual) choices.push({ label: "Automatisch", value: "auto" });
			form("Teil der Strophe", `Strophe ab „${line.text}“ (gilt für jede Strophe, die so beginnt; landet nicht in den Metatags)`, [{ key: "teil", label: "Teil", value: current ?? "", placeholder: "Verse 1, Chorus, Bridge …" }], choices, (c, v) =>
				void change(app, path, (notes, lyrics) => {
					if (!lineAt(lyrics, index)) return stale;
					const teil = c === "auto" ? undefined : c === "none" ? "" : (v.teil ?? "").trim();
					return { notes: setSection(notes, line.text, teil) };
				}),
			);
		},
		rhyme(index, current, manual) {
			const line = shownLines[index];
			if (!line) return;
			const choices: Choice[] = [
				{ label: "Speichern", value: "set", cta: true },
				{ label: "Reimt nicht", value: "none" },
			];
			if (manual) choices.push({ label: "Automatisch", value: "auto" });
			form("Reim der Zeile", `„${line.text}“ (gleicher Buchstabe = reimt sich; landet nicht in den Metatags)`, [{ key: "reim", label: "Buchstabe", value: current === "-" ? "" : current, placeholder: "A, B, C …" }], choices, (c, v) =>
				void change(app, path, (notes, lyrics) => {
					if (!lineAt(lyrics, index)) return stale;
					const letter = (v.reim ?? "").trim().toUpperCase();
					if (c === "set" && !/^[A-Z]$/.test(letter)) return { error: "Bitte genau einen Buchstaben A–Z angeben." };
					return { notes: setRhyme(notes, line.text, c === "auto" ? undefined : c === "none" ? "-" : letter) };
				}),
			);
		},
	};
}
