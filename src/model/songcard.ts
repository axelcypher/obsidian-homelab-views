/**
 * `songkarte`: the profile of one song (frontmatter of the song note). Fixed fields for
 * what every song has (kind, description, revisions, connections to other songs) and
 * free ones: every other key becomes a row, `abschnitte` free text sections.
 */
import { Checker, Issue, Raw, isObject, show } from "./check";
import { PersonaLine, wikiValue } from "./song";

export const SONG_KEY = "songkarte";

export interface SongRevision {
	version: string;
	datum?: string;
	notiz?: string;
	/** Note of that version (link target), if named or found */
	link?: string;
}

export interface SongConnection {
	/** Link target or plain title */
	song: { text: string; link?: string };
	/** Übergang, Callback, Reprise, Gegenstück … */
	art?: string;
	notiz?: string;
}

export interface SongCard {
	titel?: string;
	/** Kind of song: Ballade, Interlude, Opener … (one or more) */
	art: string[];
	kurz?: string;
	beschreibung?: string;
	/** Link target of a picture (storyboard, cover …) */
	bild?: string;
	revisionen: SongRevision[];
	verbindungen: SongConnection[];
	notizen: string[];
	abschnitte: PersonaLine[];
	/** Free rows: `weitere` and every key the card does not know, in the order written */
	zeilen: PersonaLine[];
}

const KNOWN = ["titel", "art", "kurz", "beschreibung", "bild", "revisionen", "verbindungen", "notizen", "abschnitte", "weitere"];

const scalar = (v: unknown): string | undefined =>
	v === null || v === undefined
		? undefined
		: v instanceof Date && !isNaN(v.getTime())
			? v.toISOString().slice(0, 10)
			: typeof v === "string" || typeof v === "number" || typeof v === "boolean"
				? String(v).trim() || undefined
				: undefined;

/** „tempo“ → „Tempo“, „klang-profil“ → „Klang-profil“. */
function label(key: string): string {
	return key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ");
}

/** A value of a free row: text, a list (joined with ·) or a small map (key: value, …). */
function freeText(v: unknown): string | undefined {
	const s = scalar(v);
	if (s !== undefined) return s;
	if (Array.isArray(v)) return v.map(freeText).filter(Boolean).join(" · ") || undefined;
	if (isObject(v))
		return (
			Object.entries(v)
				.map(([k, x]) => (freeText(x) ? `${k}: ${freeText(x)}` : undefined))
				.filter(Boolean)
				.join(" · ") || undefined
		);
	return undefined;
}

function textList(c: Checker, key: string, v: unknown): string[] {
	if (v === undefined || v === null) return [];
	const s = scalar(v);
	if (s !== undefined) return key === "art" ? s.split(",").map((x) => x.trim()).filter(Boolean) : [s];
	if (Array.isArray(v))
		return v
			.map((x, i) => {
				const t = scalar(x);
				if (t === undefined) c.wrongType(`${key}[${i}]`, "Text", x);
				return t;
			})
			.filter((x): x is string => !!x);
	c.wrongType(key, "Text oder eine Liste", v);
	return [];
}

function pairs(c: Checker, key: string, v: unknown): PersonaLine[] {
	const out: PersonaLine[] = [];
	if (v === undefined || v === null) return out;
	const add = (k: string, x: unknown) => {
		const t = freeText(x);
		if (t) out.push([k, t]);
	};
	if (isObject(v)) for (const [k, x] of Object.entries(v)) add(k, x);
	else if (Array.isArray(v))
		v.forEach((item, i) => {
			if (isObject(item) && typeof item.titel === "string") add(item.titel, item.text);
			else if (isObject(item)) for (const [k, x] of Object.entries(item)) add(k, x);
			else c.error(`${key}[${i}]`, `muss „Titel: Text“ sein, ist ${show(item)}`);
		});
	else c.wrongType(key, "eine Zuordnung Titel: Text", v);
	return out;
}

/** `v2`, `2`, `V2` → `v2`. */
export function versionLabel(v: string): string {
	const t = v.trim();
	return /^\d+(\.\d+)*$/.test(t) ? `v${t}` : /^V\d/.test(t) ? `v${t.slice(1)}` : t;
}

export function parseSongCard(raw: unknown): { card?: SongCard; issues: Issue[] } {
	const issues: Issue[] = [];
	const c = new Checker(issues, SONG_KEY);
	if (raw === null || raw === undefined) raw = {};
	if (!isObject(raw)) {
		c.wrongType("", "ein Objekt mit beschreibung, art, verbindungen …", raw);
		return { issues };
	}
	const r = raw as Raw;
	const revisionen: SongRevision[] = [];
	const revs = r.revisionen;
	if (Array.isArray(revs))
		revs.forEach((item, i) => {
			if (isObject(item)) {
				const v = scalar(item.version);
				if (!v) return c.error(`revisionen[${i}].version`, "fehlt");
				const link = scalar(item.link);
				revisionen.push({
					version: versionLabel(v),
					datum: scalar(item.datum),
					notiz: scalar(item.notiz) ?? scalar(item.text),
					link: link ? wikiValue(link).link ?? link : undefined,
				});
			} else {
				const t = scalar(item);
				if (!t) return c.error(`revisionen[${i}]`, `muss ein Eintrag mit version sein, ist ${show(item)}`);
				const w = wikiValue(t);
				const m = /\((v\d+)\)\s*$/.exec(w.link ?? w.text);
				revisionen.push(m ? { version: m[1], link: w.link } : { version: versionLabel(t.split(":")[0]), notiz: t.includes(":") ? t.slice(t.indexOf(":") + 1).trim() : undefined });
			}
		});
	else if (isObject(revs))
		for (const [k, x] of Object.entries(revs)) revisionen.push({ version: versionLabel(k), notiz: freeText(x) });
	else if (revs !== undefined && revs !== null) c.wrongType("revisionen", "eine Liste", revs);

	const verbindungen: SongConnection[] = [];
	const conns = r.verbindungen;
	if (Array.isArray(conns))
		conns.forEach((item, i) => {
			if (isObject(item)) {
				const s = scalar(item.song);
				if (!s) return c.error(`verbindungen[${i}].song`, "fehlt (Wiki-Link auf den Song)");
				verbindungen.push({ song: wikiValue(s), art: scalar(item.art), notiz: scalar(item.notiz) ?? scalar(item.text) });
			} else {
				const s = scalar(item);
				if (!s) return c.error(`verbindungen[${i}]`, `muss ein Wiki-Link oder ein Eintrag mit song sein, ist ${show(item)}`);
				verbindungen.push({ song: wikiValue(s) });
			}
		});
	else if (conns !== undefined && conns !== null) c.wrongType("verbindungen", "eine Liste", conns);

	const zeilen: PersonaLine[] = [];
	for (const [k, v] of Object.entries(r)) {
		if (k === "weitere") zeilen.push(...pairs(c, "weitere", v));
		else if (!KNOWN.includes(k)) {
			const t = freeText(v);
			if (t) zeilen.push([label(k), t]);
		}
	}
	const bild = scalar(r.bild);
	const card: SongCard = {
		titel: scalar(r.titel),
		art: textList(c, "art", r.art),
		kurz: scalar(r.kurz),
		beschreibung: typeof r.beschreibung === "string" ? r.beschreibung.trim() || undefined : scalar(r.beschreibung),
		bild: bild ? wikiValue(bild).link ?? bild : undefined,
		revisionen,
		verbindungen,
		notizen: textList(c, "notizen", r.notizen),
		abschnitte: pairs(c, "abschnitte", r.abschnitte),
		zeilen,
	};
	return { card, issues };
}

/** Version files of a song: `<Titel> (v2).md` next to it or in `_archive`; → version and path. */
export function archivedVersions(title: string, paths: string[]): { version: string; path: string }[] {
	const esc = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const re = new RegExp(`^${esc} \\((v\\d+)\\)\\.md$`, "i");
	const out: { version: string; path: string }[] = [];
	for (const p of paths) {
		const m = re.exec(p.slice(p.lastIndexOf("/") + 1));
		if (m) out.push({ version: m[1].toLowerCase(), path: p });
	}
	return out.sort((a, b) => Number(b.version.slice(1)) - Number(a.version.slice(1)));
}

/**
 * The revision list the card shows: the current version first, then every older version
 * from the entries and the version files, newest first (entries win on notes and dates).
 */
export function revisionList(
	current: string | undefined,
	entries: SongRevision[],
	files: { version: string; path: string }[],
): (SongRevision & { aktuell: boolean; path?: string })[] {
	const byVersion = new Map<string, SongRevision & { aktuell: boolean; path?: string }>();
	const cur = current ? versionLabel(current) : undefined;
	for (const f of files) byVersion.set(f.version, { version: f.version, path: f.path, aktuell: false });
	for (const e of entries) {
		const had = byVersion.get(e.version);
		byVersion.set(e.version, { ...had, ...e, aktuell: false, path: had?.path });
	}
	if (cur) byVersion.set(cur, { ...(byVersion.get(cur) ?? { version: cur }), aktuell: true });
	const num = (v: string) => {
		const m = /(\d+(?:\.\d+)?)/.exec(v);
		return m ? Number(m[1]) : -1;
	};
	return [...byVersion.values()].sort((a, b) => Number(b.aktuell) - Number(a.aktuell) || num(b.version) - num(a.version));
}
