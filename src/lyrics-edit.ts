/**
 * Writing from the lyrics card: annotations, manual sections and rhyme letters go into the
 * `annotationen` block of the song note (created under „## Anmerkungen“ when missing); an
 * accepted suggestion also changes the lyrics block. Nothing ends up in the metatags.
 */
import { App, Modal, Notice, TFile, parseYaml, stringifyYaml } from "obsidian";
import {
	DEVICE_KINDS,
	LyricsNotes,
	SOUND_KINDS,
	acceptSuggestion,
	addSound,
	lyricsNotesData,
	newAnnotation,
	parseLyricsNotes,
	passageAt,
	removeAnnotation,
	rhymeLetter,
	setCodeBlock,
	setRhyme,
	setSection,
	setStress,
	songLines,
	updateAnnotation,
	updateSound,
} from "./model/annotations";
import { findCodeBlocks, findLyrics, lineStress, lyricsStructure, stressPattern } from "./model/song";
import type { LyricsEdit } from "./render/song";

interface Field {
	key: string;
	label: string;
	value?: string;
	multiline?: boolean;
	placeholder?: string;
	/** A choice list instead of a text field */
	options?: { value: string; label: string }[];
	/** Suggestions for a text field (free text stays possible) */
	suggest?: string[];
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
		const inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>();
		let lists = 0;
		for (const f of this.fields) {
			const row = contentEl.createDiv("hv-lyr-modal-field");
			row.createEl("label", { text: f.label });
			if (f.options) {
				const sel = row.createEl("select", { cls: "dropdown" });
				for (const o of f.options) sel.createEl("option", { value: o.value, text: o.label });
				sel.value = f.value ?? f.options[0]?.value ?? "";
				inputs.set(f.key, sel);
				continue;
			}
			const input = f.multiline ? row.createEl("textarea") : row.createEl("input", { type: "text" });
			if (f.suggest?.length && input instanceof HTMLInputElement) {
				const id = `hv-lyr-list-${Date.now()}-${lists++}`;
				const dl = row.createEl("datalist", { attr: { id } });
				for (const v of f.suggest) dl.createEl("option", { value: v });
				input.setAttribute("list", id);
			}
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
		annotate(index, start, end, art, toIndex) {
			const line = shownLines[index];
			if (!line) return;
			const last = toIndex !== undefined && toIndex > index ? shownLines[toIndex] : undefined;
			const passage = last ? `${line.text} … ${last.text}` : line.text.slice(start, end).trim();
			const fields: Field[] =
				art === "vorschlag"
					? [
							{ key: "ersatz", label: "Ersetzen durch", value: passage, placeholder: "leer = streichen" },
							{ key: "notiz", label: "Notiz (optional)", multiline: true },
						]
					: art === "stilmittel"
						? [
								{ key: "typ", label: "Stilmittel", placeholder: "Anapher, Parallelismus, Steigerung …", suggest: DEVICE_KINDS },
								{ key: "notiz", label: "Erklärung (optional)", multiline: true },
							]
						: [{ key: "notiz", label: "Kommentar", multiline: true }];
			const heading = art === "vorschlag" ? "Vorschlag" : art === "stilmittel" ? "Stilmittel" : "Kommentar";
			form(heading, `„${passage || line.text}“`, fields, [{ label: "Speichern", value: "ok", cta: true }], (_c, v) =>
				void change(app, path, (notes, lyrics) => {
					const at = lineAt(lyrics, index);
					if (!at || (last && !lineAt(lyrics, toIndex!))) return stale;
					if (art === "stilmittel" && !(v.typ ?? "").trim()) return { error: "Bitte angeben, welches Stilmittel es ist." };
					const a = newAnnotation(notes, at.lines, index, start, end, art, { notiz: v.notiz, ersatz: v.ersatz, typ: v.typ, datum: today() }, last ? toIndex : undefined);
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
				if (a.art === "stilmittel") fields.push({ key: "typ", label: "Stilmittel", value: a.typ ?? "", suggest: DEVICE_KINDS });
				fields.push({ key: "notiz", label: a.art === "vorschlag" ? "Notiz (optional)" : a.art === "stilmittel" ? "Erklärung (optional)" : "Kommentar", value: a.notiz ?? "", multiline: true });
				const heading = a.art === "vorschlag" ? "Vorschlag bearbeiten" : a.art === "stilmittel" ? "Stilmittel bearbeiten" : "Kommentar bearbeiten";
				form(heading, `„${a.bis ? `${a.zeile} … ${a.bis}` : (a.stelle ?? a.zeile)}“`, fields, [{ label: "Speichern", value: "ok", cta: true }], (_c, v) =>
					void change(app, path, (notes) => {
						const upd: Partial<typeof a> = { notiz: v.notiz?.trim() || undefined };
						if (a.art === "vorschlag") upd.ersatz = (v.ersatz ?? "").replace(/\s*\n\s*/g, " ");
						if (a.art === "stilmittel" && (v.typ ?? "").trim()) upd.typ = v.typ.trim();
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
			form("Reim der Zeile", `„${line.text}“ (gleicher Buchstabe = reimt sich, A′ = unreiner Reim auf A; landet nicht in den Metatags)`, [{ key: "reim", label: "Buchstabe", value: current === "-" ? "" : current, placeholder: "A, B, A′ (unrein) …" }], choices, (c, v) =>
				void change(app, path, (notes, lyrics) => {
					if (!lineAt(lyrics, index)) return stale;
					const letter = rhymeLetter(v.reim ?? "");
					if (c === "set" && !/^[A-Z]′?$/.test(letter)) return { error: "Bitte einen Buchstaben A–Z angeben, für einen unreinen Reim mit ′ (z. B. A′)." };
					return { notes: setRhyme(notes, line.text, c === "auto" ? undefined : c === "none" ? "-" : letter) };
				}),
			);
		},
		remove(id) {
			void change(app, path, (notes) => ({ notes: removeAnnotation(notes, id) }));
		},
		connect(index, start, end) {
			const line = shownLines[index];
			if (!line) return;
			const file = app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) return;
			void app.vault.cachedRead(file).then((note) => {
				const groups = readLyricsNotes(note).notes.klang;
				const options = [
					{ value: "", label: "Neue Gruppe" },
					...groups.map((g) => ({ value: g.id, label: `${g.art}${g.laut ? ` ${g.laut}` : ""}: ${g.stellen.map((p) => p.stelle).join(", ")}` })),
				];
				form(
					"Klang verbinden",
					`„${line.text.slice(start, end).trim()}“ (Wörter, die klanglich zusammengehören; landet nicht in den Metatags)`,
					[
						{ key: "gruppe", label: "Gruppe", options, value: groups.length ? groups[groups.length - 1].id : "" },
						{ key: "art", label: "Art (nur neue Gruppe)", placeholder: "Assonanz, Binnenreim, Alliteration …", suggest: SOUND_KINDS },
						{ key: "laut", label: "Laut (optional, nur neue Gruppe)", placeholder: "/aɪ/" },
					],
					[{ label: "Speichern", value: "ok", cta: true }],
					(_c, v) =>
						void change(app, path, (notes, lyrics) => {
							const at = lineAt(lyrics, index);
							if (!at) return stale;
							const p = passageAt(at.lines, index, start, end);
							if (!p) return { error: "Bitte zuerst Wörter markieren." };
							return { notes: addSound(notes, v.gruppe || undefined, p, { art: v.art, laut: v.laut }) };
						}),
				);
			});
		},
		sound(group, passage) {
			const file = app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) return;
			void app.vault.cachedRead(file).then((note) => {
				const g = readLyricsNotes(note).notes.klang.find((x) => x.id === group);
				if (!g) return;
				const p = passage !== undefined ? g.stellen[passage] : undefined;
				const choices: Choice[] = [{ label: "Speichern", value: "ok", cta: true }];
				if (p) choices.push({ label: `„${p.stelle}“ herausnehmen`, value: "remove" });
				choices.push({ label: "Gruppe löschen", value: "drop", warning: true });
				form(
					"Klang-Gruppe",
					g.stellen.map((x) => x.stelle).join(" · "),
					[
						{ key: "art", label: "Art", value: g.art, suggest: SOUND_KINDS },
						{ key: "laut", label: "Laut (optional)", value: g.laut ?? "", placeholder: "/aɪ/" },
					],
					choices,
					(c, v) =>
						void change(app, path, (notes) => ({
							notes:
								c === "drop"
									? updateSound(notes, group, { drop: true })
									: c === "remove"
										? updateSound(notes, group, { remove: passage })
										: updateSound(notes, group, { art: v.art, laut: v.laut }),
						})),
				);
			});
		},
		stress(index, syllable, meter) {
			const line = shownLines[index];
			if (!line || syllable < 0 || syllable >= meter.length) return;
			const next = meter.slice(0, syllable) + (meter[syllable] === "/" ? "x" : "/") + meter.slice(syllable + 1);
			const guess = stressPattern(lineStress(line.text));
			void change(app, path, (notes, lyrics) => {
				if (!lineAt(lyrics, index)) return stale;
				return { notes: setStress(notes, line.text, next === guess ? undefined : next) };
			});
		},
	};
}
