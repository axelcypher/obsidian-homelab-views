/**
 * The suno card, rendered the same way inline (code block) and in the side column.
 * Synchronous: the caller hands in the song texts of the notes it already read.
 */
import { TFile, TFolder, getLinkpath, parseYaml } from "obsidian";
import type HomelabViewsPlugin from "./main";
import { NoteRef, isArchivePath, isPrivatePath, noteRef } from "./model/index";
import { ALBUM_KEY, AlbumTrack, PERSONA_KEY, Release, TrackCandidate, albumTracks, findCodeBlocks, findLyrics, parseAlbum, parsePersona, parseSuno, sameBlock, wikiValue } from "./model/song";
import { SONG_KEY, SongCard, archivedVersions, parseSongCard, revisionList } from "./model/songcard";
import { el } from "./render/dom";
import { splitLyricsBlock } from "./model/lyricsblock";
import { LyricsView, PersonaRef, PromptNotes, SongCardContext, renderSuno } from "./render/song";
import { parseLyricsNotes } from "./model/annotations";
import { lyricsEditor } from "./lyrics-edit";

const PROMPT_VIEW_KEY = "homelab-views:prompt-view";
function promptView(): Partial<LyricsView> {
	try {
		const v = JSON.parse(window.localStorage.getItem(PROMPT_VIEW_KEY) ?? "{}") as Partial<LyricsView>;
		return { anmerkungen: v.anmerkungen === true };
	} catch {
		return {};
	}
}

/** The parts of a note the song cards need. */
export interface SongTexts {
	/** Source of the first suno block. */
	suno?: string;
	/** Text of the first lyrics block. */
	lyrics?: string;
}

export function songTexts(note: string): SongTexts {
	const lyrics = findLyrics(note);
	return { suno: findCodeBlocks(note, "suno")[0], lyrics: lyrics === undefined ? undefined : splitLyricsBlock(lyrics).text };
}

/** Path of the note whose lyrics a suno block uses (its own, or the one in `lyrics:`), null when the link is broken. */
export function sunoLyricsPath(plugin: HomelabViewsPlugin, source: string, sourcePath: string): string | null {
	try {
		const { block } = parseSuno(source.trim() ? parseYaml(source) : null);
		if (!block.lyrics) return sourcePath;
		return plugin.app.metadataCache.getFirstLinkpathDest(block.lyrics, sourcePath)?.path ?? null;
	} catch {
		return sourcePath;
	}
}

/** Name and picture of the persona note a suno block links to. */
export function personaRef(plugin: HomelabViewsPlugin, link: string | undefined, sourcePath: string, watch?: (path: string) => void): PersonaRef | undefined {
	if (!link) return undefined;
	const { metadataCache } = plugin.app;
	const file = metadataCache.getFirstLinkpathDest(link, sourcePath);
	if (!file || isPrivatePath(file.path)) return { name: link };
	watch?.(file.path);
	const parsed = parsePersona(metadataCache.getFileCache(file)?.frontmatter?.[PERSONA_KEY]);
	const env = plugin.env(file.path);
	const name = parsed.persona && parsed.persona.name !== "Persona" ? parsed.persona.name : file.basename;
	const thumb = parsed.persona?.bild ? env.image?.(parsed.persona.bild) : undefined;
	return { name, target: noteRef(file.path), thumb };
}

/** Renders the suno card of `source`; `textsOf` gives the song texts of a note, undefined while unread. */
export function renderSunoSource(
	plugin: HomelabViewsPlugin,
	target: HTMLElement,
	source: string,
	sourcePath: string,
	textsOf: (path: string) => SongTexts | undefined,
	watch?: (path: string) => void,
): void {
	let raw: unknown = null;
	try {
		raw = source.trim() ? parseYaml(source) : null;
	} catch (e) {
		el(target, "div", { cls: "hv-root hv-notice is-error", text: `Der suno-Block ist kein gültiges YAML: ${(e as Error).message}` });
		return;
	}
	const { block, issues } = parseSuno(raw);
	let lyrics: { text?: string; from?: NoteRef; problem?: string; own?: boolean } = {};
	let prompt: PromptNotes | undefined;
	if (block.text) {
		// Since 1.28.0 the prompt is the suno block's own text, with its own comments and suggestions.
		lyrics = { text: block.text, own: true };
		const own = textsOf(sourcePath)?.suno;
		const first = own !== undefined && sameBlock(own, source);
		const anm = raw && typeof raw === "object" ? (raw as Record<string, unknown>).anmerkungen : undefined;
		const { notes, issues: noteIssues } = parseLyricsNotes(anm !== undefined ? { anmerkungen: anm } : null);
		prompt = {
			notes,
			issues: noteIssues,
			edit: first ? lyricsEditor(plugin.app, sourcePath, block.text, { kind: "prompt" }) : undefined,
			view: promptView(),
			onView: (v) => {
				try {
					window.localStorage.setItem(PROMPT_VIEW_KEY, JSON.stringify({ anmerkungen: v.anmerkungen }));
				} catch {
					// Storage unavailable: the choice only holds until the next redraw.
				}
			},
		};
	} else if (block.lyrics) {
		const file = plugin.app.metadataCache.getFirstLinkpathDest(block.lyrics, sourcePath);
		if (!file || isPrivatePath(file.path)) lyrics = { problem: `Notiz „${block.lyrics}“ aus lyrics: nicht gefunden.` };
		else {
			watch?.(file.path);
			const found = textsOf(file.path)?.lyrics;
			lyrics = found !== undefined ? { text: found, from: noteRef(file.path) } : { problem: `Kein lyrics-Block in „${file.basename}“.`, from: noteRef(file.path) };
		}
	} else {
		const found = textsOf(sourcePath)?.lyrics;
		lyrics = found !== undefined ? { text: found } : { problem: "Kein lyrics-Block in dieser Notiz. Den Songtext mit Metatags als Codeblock lyrics einfügen." };
	}
	let referenz: { target?: NoteRef; url?: string } | undefined;
	if (block.referenz) {
		if (/^https?:\/\//i.test(block.referenz)) referenz = { url: block.referenz };
		else {
			const link = wikiValue(block.referenz).link ?? block.referenz;
			const f = plugin.app.metadataCache.getFirstLinkpathDest(link, sourcePath);
			referenz = f && !isPrivatePath(f.path) ? { target: noteRef(f.path) } : {};
		}
	}
	renderSuno(target, block, issues, noteRef(sourcePath).name, lyrics, plugin.env(sourcePath), personaRef(plugin, block.persona, sourcePath, watch), prompt, referenz);
}

/** Songs in the album note's folder whose `album` names it, in track order. */
export function collectAlbumTracks(plugin: HomelabViewsPlugin, file: TFile, titel: string): AlbumTrack[] {
	const { metadataCache } = plugin.app;
	const candidates: TrackCandidate[] = [];
	for (const child of file.parent?.children ?? []) {
		if (!(child instanceof TFile) || child.extension !== "md" || child.path === file.path || isPrivatePath(child.path)) continue;
		const fm = metadataCache.getFileCache(child)?.frontmatter;
		if (!fm) continue;
		candidates.push({ path: child.path, name: child.basename, album: fm.album, track: fm.track, version: fm.version, status: fm.status });
	}
	const links = (metadataCache.getFileCache(file)?.links ?? []).map((l) => (getLinkpath(l.link).split("/").pop() ?? "").trim());
	return albumTracks(titel, file.basename, candidates, links);
}

/** Every note with a valid `albumkarte` (outside private and archive folders), with its song count. */
export function collectReleases(plugin: HomelabViewsPlugin): Release[] {
	const { metadataCache, vault } = plugin.app;
	const out: Release[] = [];
	for (const file of vault.getMarkdownFiles()) {
		if (isPrivatePath(file.path) || isArchivePath(file.path)) continue;
		const raw = metadataCache.getFileCache(file)?.frontmatter?.[ALBUM_KEY];
		if (raw === undefined) continue;
		const { album } = parseAlbum(raw);
		if (!album) continue;
		const interpretPath = album.interpret?.link ? metadataCache.getFirstLinkpathDest(album.interpret.link, file.path)?.path : undefined;
		out.push({ path: file.path, name: file.basename, album, interpretPath, songs: collectAlbumTracks(plugin, file, album.titel).length });
	}
	return out;
}

/**
 * Everything the song card (frontmatter songkarte) shows besides its own block: state from
 * the note, album note, persona of the suno block, version files, and the connections in
 * both directions (songs whose card names this one).
 */
export function songCardContext(plugin: HomelabViewsPlugin, file: TFile, card: SongCard, sunoSource: string | undefined): SongCardContext {
	const { metadataCache, vault } = plugin.app;
	const fm = metadataCache.getFileCache(file)?.frontmatter ?? {};
	const env = plugin.env(file.path);
	const str = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : String(v));
	const resolve = (link: string | undefined) => {
		if (!link) return undefined;
		const f = metadataCache.getFirstLinkpathDest(link, file.path);
		return f && !isPrivatePath(f.path) ? noteRef(f.path) : undefined;
	};
	// Album: link in `album`, else the note with that albumkarte titel in this folder or above.
	let album: SongCardContext["album"];
	const albumText = str(fm.album);
	if (albumText) {
		const w = wikiValue(albumText);
		let target = resolve(w.link);
		for (let dir = file.parent; !target && !w.link && dir; dir = dir.parent) {
			for (const child of dir.children) {
				if (!(child instanceof TFile) || child.extension !== "md") continue;
				const raw = metadataCache.getFileCache(child)?.frontmatter?.[ALBUM_KEY];
				if (raw !== undefined && parseAlbum(raw).album?.titel === w.text) target = noteRef(child.path);
			}
			if (dir.isRoot()) break;
		}
		album = { text: w.text, target };
	}
	let interpret: PersonaRef | undefined;
	if (sunoSource !== undefined)
		try {
			interpret = personaRef(plugin, parseSuno(sunoSource.trim() ? parseYaml(sunoSource) : null).block.persona, file.path);
		} catch {
			// The suno block shows its own error.
		}
	// Version files `<Titel> (vN).md` next to the note and in its _archive folder.
	const near: string[] = [];
	for (const child of file.parent?.children ?? []) {
		if (child instanceof TFile) near.push(child.path);
		else if (/^_archiv(e)?$/i.test(child.name)) for (const c of (child as TFolder).children) if (c instanceof TFile) near.push(c.path);
	}
	const revisions = revisionList(str(fm.version), card.revisionen, archivedVersions(file.basename, near)).map((r) => ({
		...r,
		target: r.path ? noteRef(r.path) : resolve(r.link),
	}));
	const out = card.verbindungen.map((conn) => ({ conn, target: resolve(conn.song.link ?? conn.song.text) }));
	const incoming: SongCardContext["in"] = [];
	for (const other of vault.getMarkdownFiles()) {
		if (other.path === file.path || isPrivatePath(other.path) || isArchivePath(other.path)) continue;
		const raw = metadataCache.getFileCache(other)?.frontmatter?.[SONG_KEY];
		if (raw === undefined) continue;
		const { card: oc } = parseSongCard(raw);
		for (const c of oc?.verbindungen ?? []) {
			const f = metadataCache.getFirstLinkpathDest(c.song.link ?? c.song.text, other.path);
			if (f?.path === file.path) incoming.push({ from: noteRef(other.path), title: oc?.titel ?? other.basename, art: c.art, notiz: c.notiz });
		}
	}
	return {
		title: file.basename,
		version: str(fm.version),
		status: str(fm.status),
		track: str(fm.track),
		album,
		interpret,
		image: card.bild ? env.image?.(card.bild) : undefined,
		revisions,
		out,
		in: incoming,
	};
}
