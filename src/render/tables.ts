/** Table cards: renders the entries of a `homelab-<kind>` block (see model/tables.ts). */
import type { NoteData, NoteRef } from "../model/index";
import {
	Access,
	ColumnRole,
	ParsedTable,
	RichSeg,
	TABLE_SPECS,
	TableCell,
	TableOptions,
	TableRow,
	accessOf,
	columnRole,
	decisionParts,
	isOpenDecision,
	parseRich,
	richLinks,
	richText,
	statusTone,
	updateKind,
	yesNo,
} from "../model/tables";
import { el, txt } from "./dom";
import type { RenderEnv, ViewState } from "./env";
import { externalLink, icon, issuesView } from "./common";
import { APP_STATUS_LABEL, ENERGY_KIND_LABEL, PLATFORM_LABEL, TYPE_LABEL, plural } from "./labels";

export interface TableContext {
	/** The note the block sits in (target of [[#Heading]]). */
	self?: NoteRef;
	/** Frontmatter data of a linked note (toc: platform, type, status). */
	data?(path: string): NoteData | undefined;
}

export function renderTable(container: HTMLElement, t: ParsedTable, opts: TableOptions, env: RenderEnv, state: ViewState, ctx: TableContext = {}): void {
	const root = el(container, "div", `hv-root hv-view hv-tb hv-tb-k-${t.kind}`);
	if (!t.count) {
		const box = el(root, "div", "hv-card hv-tb-empty");
		el(box, "div", { cls: "hv-faint", text: `Keine Einträge. Unter der Zeile --- je Zeile ein Eintrag: ${(opts.columns.length ? opts.columns : ["…"]).join(" | ")}` });
		issuesView(box, t.issues, "", env);
		return;
	}
	const r = new TableRenderer(root, t, opts, env, state, ctx);
	r.render();
	if (t.issues.length) issuesView(root, t.issues, "", env);
}

type Tone = ReturnType<typeof statusTone>;

class TableRenderer {
	constructor(
		private root: HTMLElement,
		private t: ParsedTable,
		private opts: TableOptions,
		private env: RenderEnv,
		private state: ViewState,
		private ctx: TableContext,
	) {}

	render(): void {
		switch (this.t.kind) {
			case "toc":
				return this.toc();
			case "facts":
				return this.facts();
			case "fields":
				return this.fields();
			case "tools":
				return this.tools();
			case "parts":
				return this.parts();
			case "versions":
				return this.versions();
			case "steps":
				return this.steps();
			case "compare":
				return this.compare();
			case "decisions":
				return this.decisions();
			case "problems":
				return this.problems();
			case "commands":
				return this.commands();
		}
	}

	// -------------------------------------------------------------- helpers

	private rich(parent: HTMLElement, segs: RichSeg[]): void {
		for (const s of segs) {
			if (s.kind === "text") txt(parent, s.text);
			else if (s.kind === "code") el(parent, "code", { cls: "hv-tb-code hv-mono", text: s.text });
			else if (s.kind === "br") el(parent, "br");
			else if (s.kind === "strong") this.rich(el(parent, "strong"), s.segs);
			else if (s.kind === "em") this.rich(el(parent, "em"), s.segs);
			else if (s.kind === "url") externalLink(parent, s.href, s.text, this.env);
			else {
				const target = this.resolve(s.target, s.sub);
				if (target) this.env.link(parent, target, s.text, "hv-tb-link");
				else el(parent, "span", { cls: "hv-ref is-unresolved", text: s.text, title: `Notiz „${s.target || s.sub}“ nicht gefunden` });
			}
		}
	}

	private resolve(target: string, sub?: string): NoteRef | undefined {
		const base = target ? this.env.resolveName?.(target) : this.ctx.self;
		if (!base) return undefined;
		return sub ? { path: `${base.path}#${sub}`, name: base.name } : base;
	}

	private cellText(parent: HTMLElement, c: TableCell | undefined, cls = ""): HTMLElement {
		const span = el(parent, "span", cls);
		if (!c || c.empty) {
			span.classList.add("hv-faint");
			span.textContent = "–";
		} else this.rich(span, c.segs);
		return span;
	}

	private badge(parent: HTMLElement, text: string, extra = ""): HTMLElement {
		const tone = statusTone(text);
		return el(parent, "span", { cls: `hv-badge hv-tb-badge${tone ? ` is-${tone}` : ""}${extra ? ` ${extra}` : ""}`, text });
	}

	private badges(parent: HTMLElement, row: TableRow): void {
		for (const b of row.badges) this.badge(parent, b);
	}

	/** "Label value" chip for a cell in between. */
	private chip(parent: HTMLElement, label: string, c: TableCell, mono = false): void {
		if (c.empty) return;
		const chip = el(parent, "span", "hv-chip hv-tb-chip");
		if (label) el(chip, "span", { cls: "hv-chip-k", text: label });
		const v = el(chip, "span", `hv-tb-chip-v${mono ? " hv-mono" : ""}`);
		this.rich(v, c.segs);
	}

	private head(card: HTMLElement, meta?: (m: HTMLElement) => void, always = false): HTMLElement | null {
		if (!this.opts.title && !always && !meta) return null;
		const spec = TABLE_SPECS[this.t.kind];
		const head = el(card, "div", "hv-tb-head");
		icon(head, this.env, spec.icon, "hv-icon hv-tb-head-icon");
		const main = el(head, "div", "hv-tb-head-main");
		el(main, "span", { cls: "hv-tb-title", text: this.opts.title ?? spec.name });
		if (meta) meta(el(main, "span", "hv-tb-meta"));
		return head;
	}

	private notDocumented(c: TableCell | undefined): boolean {
		if (!c) return false;
		return /^(nicht dokumentiert|unbekannt|offen|noch offen|n\/a|tbd)\b/i.test(c.raw.trim());
	}

	private colName(i: number): string {
		return this.opts.columns[i] ?? "";
	}

	/** Index of the first column with `role`, or undefined. */
	private roleIndex(role: ColumnRole, from = 1): number | undefined {
		for (let i = from; i < this.opts.columns.length; i++) if (columnRole(this.opts.columns[i]) === role) return i;
		return undefined;
	}

	// ------------------------------------------------------------------ toc

	private toc(): void {
		const tiles = this.opts.layout === "kacheln";
		const wrap = tiles ? el(this.root, "div", "hv-tb-frame") : el(this.root, "div", "hv-card hv-tb-card");
		this.head(wrap);
		const list = el(wrap, "div", tiles ? "hv-tb-tiles" : "hv-tb-rows");
		for (const row of this.t.rows) this.tocEntry(list, row, tiles);
	}

	private tocEntry(parent: HTMLElement, row: TableRow, tiles: boolean): void {
		const item = el(parent, "div", tiles ? "hv-tb-tile hv-tb-toc-item" : "hv-tb-row hv-tb-toc-item");
		const links = richLinks(row.cells[0]?.segs ?? []);
		const first = links[0] ? this.resolve(links[0].target, links[0].sub) : undefined;
		const info = this.opts.auto && first && !links[0].sub ? noteInfo(this.ctx.data?.(first.path)) : undefined;

		const top = el(item, "div", "hv-tb-item-top");
		const ib = el(top, "span", `hv-tb-ico hv-tc hv-tc-${info?.color ?? "none"}`);
		icon(ib, this.env, info?.icon ?? (links.length ? "file-text" : "dot"), "hv-icon");
		const titleBox = el(top, "div", "hv-tb-item-title");
		this.cellText(titleBox, row.cells[0], "hv-tb-name");
		const badges = el(titleBox, "span", "hv-tb-badges");
		for (const b of info?.badges ?? []) el(badges, "span", { cls: `hv-badge hv-tb-badge${b.tone ? ` is-${b.tone}` : ""}`, text: b.text, title: b.title ?? "" });
		if (info?.sub) el(badges, "span", { cls: "hv-tb-sub", text: info.sub });
		this.badges(badges, row);
		if (!badges.childNodes.length) badges.remove();

		const body = el(item, "div", "hv-tb-item-body");
		if (row.cells.length > 1) this.cellText(body, row.cells[1], "hv-tb-desc");
		for (let i = 2; i < row.cells.length; i++) {
			if (row.cells[i].empty) continue;
			const extra = el(body, "div", "hv-tb-extra");
			el(extra, "span", { cls: "hv-tb-extra-k", text: this.colName(i) || "Weitere" });
			this.rich(extra, row.cells[i].segs);
		}
		if (!body.childNodes.length) body.remove();
		if (row.children.length) {
			const sub = el(item, "div", "hv-tb-children");
			for (const c of row.children) this.tocEntry(sub, c, false);
		}
	}

	// ---------------------------------------------------------------- facts

	private facts(): void {
		const card = el(this.root, "div", "hv-card hv-tb-card");
		this.head(card);
		const grid = el(card, "div", this.opts.layout === "kacheln" ? "hv-tb-facts is-tiles" : "hv-tb-facts");
		for (const row of this.t.rows) {
			const f = el(grid, "div", "hv-tb-fact");
			const k = el(f, "div", "hv-tb-fact-k");
			const key = richText(row.cells[0]?.segs ?? []);
			const ic = factIcon(key);
			if (ic) icon(k, this.env, ic, "hv-icon hv-icon-xs");
			this.cellText(k, row.cells[0]);
			const v = el(f, "div", "hv-tb-fact-v");
			const val = this.cellText(v, row.cells[1]);
			if (this.notDocumented(row.cells[1])) val.classList.add("is-undocumented");
			this.badges(v, row);
			for (let i = 2; i < row.cells.length; i++) {
				if (row.cells[i].empty) continue;
				const hint = el(v, "div", "hv-tb-fact-hint");
				if (this.opts.ownColumns && this.colName(i)) el(hint, "span", { cls: "hv-tb-extra-k", text: this.colName(i) });
				this.rich(hint, row.cells[i].segs);
			}
		}
	}

	// --------------------------------------------------------------- fields

	private fields(): void {
		const card = el(this.root, "div", "hv-card hv-tb-card");
		this.head(card);
		const list = el(card, "div", "hv-tb-fields");
		const names: { name: string; depth: number }[] = [];
		const walk = (rows: TableRow[], depth: number) => {
			for (const row of rows) {
				const full = stripTicks(row.cells[0]?.raw ?? "");
				// Nesting from the name: `hostnames[].name` below `hostnames`
				let d = depth;
				let label = full;
				if (depth === 0) {
					let best: { name: string; depth: number } | undefined;
					for (const p of names) if ((full.startsWith(`${p.name}.`) || full.startsWith(`${p.name}[].`)) && (!best || p.name.length > best.name.length)) best = p;
					if (best) {
						d = best.depth + 1;
						label = full.slice(best.name.length);
					}
					names.push({ name: full, depth: d });
				}
				this.field(list, row, d, label);
				walk(row.children, d + 1);
			}
		};
		walk(this.t.rows, 0);
	}

	private field(list: HTMLElement, row: TableRow, depth: number, label: string): void {
		const item = el(list, "div", `hv-tb-field${depth ? " is-nested" : ""}`);
		item.style.setProperty("--hv-depth", String(depth));
		const line = el(item, "div", "hv-tb-field-line");
		const nameEl = el(line, "code", "hv-tb-field-name hv-mono");
		const pm = /^(\[\]\.|\.)(.+)$/.exec(label);
		if (pm) {
			el(nameEl, "span", { cls: "hv-tb-field-sep", text: pm[1] });
			txt(nameEl, pm[2]);
		} else nameEl.textContent = label || "–";
		if (label !== stripTicks(row.cells[0]?.raw ?? "")) nameEl.title = stripTicks(row.cells[0]?.raw ?? "");
		const n = row.cells.length;
		const last = n > 1 ? n - 1 : -1;
		for (let i = 1; i < n; i++) {
			if (i === last) continue;
			const c = row.cells[i];
			if (c.empty) continue;
			const role = columnRole(this.colName(i));
			if (role === "required") {
				const yn = yesNo(c.raw);
				if (yn === true) el(line, "span", { cls: "hv-badge hv-tb-badge is-required", text: "Pflicht" });
				else if (yn === false) el(line, "span", { cls: "hv-badge hv-tb-badge is-optional", text: "optional" });
				else this.chip(line, this.colName(i), c);
			} else if (role === "type") this.chip(line, "", c, true);
			else if (role === "default") this.chip(line, "Standard", c);
			else this.chip(line, this.colName(i), c);
		}
		this.badges(line, row);
		if (last > 0 && !row.cells[last].empty) this.cellText(el(item, "div", "hv-tb-field-desc"), row.cells[last]);
	}

	// ---------------------------------------------------------------- tools

	private tools(): void {
		const st = this.state as { access?: Access | "all"; q?: string };
		st.access ??= "all";
		st.q ??= "";
		const card = el(this.root, "div", "hv-card hv-tb-card");
		const counts: Record<Access, number> = { read: 0, write: 0, destructive: 0 };
		for (const r of this.t.rows) for (const a of accessOf(r.cells[1]?.raw ?? "").kinds) counts[a]++;
		this.head(
			card,
			(m) => {
				const parts = [plural(this.t.count, "Tool", "Tools")];
				if (counts.read) parts.push(`${counts.read} lesend`);
				if (counts.write) parts.push(`${counts.write} schreibend`);
				if (counts.destructive) parts.push(`${counts.destructive} destruktiv`);
				m.textContent = parts.join(" · ");
			},
			true,
		);
		const list = el(card, "div");
		const draw = () => {
			while (list.firstChild) list.removeChild(list.firstChild);
			const q = (st.q ?? "").trim().toLowerCase();
			const shown = this.t.rows.filter((r) => {
				if (st.access !== "all" && !accessOf(r.cells[1]?.raw ?? "").kinds.includes(st.access as Access)) return false;
				if (!q) return true;
				return [r, ...r.children].some((x) => x.cells.some((c) => c.raw.toLowerCase().includes(q)));
			});
			if (!shown.length) el(list, "div", { cls: "hv-faint hv-tb-none", text: "Kein Tool passt zum Filter." });
			const box = el(list, "div", "hv-tb-tools");
			for (const r of shown) this.tool(box, r);
		};
		if (this.t.count >= 8) {
			const bar = el(card, "div", "hv-tb-filter");
			const chips = el(bar, "div", "hv-tb-filter-chips");
			const options: [Access | "all", string, number][] = [
				["all", "Alle", this.t.count],
				["read", "lesend", counts.read],
				["write", "schreibend", counts.write],
				["destructive", "destruktiv", counts.destructive],
			];
			for (const [key, text, n] of options) {
				if (key !== "all" && !n) continue;
				const b = el(chips, "button", { cls: `hv-tb-filter-chip${key === "all" ? "" : ` is-${key}`}${st.access === key ? " is-active" : ""}`, text: `${text} ${n}`, attr: { type: "button" } });
				b.addEventListener("click", () => {
					st.access = key;
					chips.querySelectorAll(".hv-tb-filter-chip").forEach((c) => c.classList.toggle("is-active", c === b));
					draw();
				});
			}
			const input = el(bar, "input", { cls: "hv-tb-search", attr: { type: "search", placeholder: "Tool oder Parameter suchen", value: st.q ?? "" } });
			input.value = st.q ?? "";
			input.addEventListener("input", () => {
				st.q = input.value;
				draw();
			});
		}
		card.appendChild(list);
		draw();
	}

	private tool(parent: HTMLElement, r: TableRow): void {
		const hasParams = r.children.length > 0;
		const item = hasParams ? el(parent, "details", "hv-tb-tool") : el(parent, "div", "hv-tb-tool");
		if (hasParams && this.opts.open) (item as HTMLDetailsElement).open = true;
		const sum = hasParams ? el(item, "summary", "hv-tb-tool-sum") : el(item, "div", "hv-tb-tool-sum");
		const chev = el(sum, "span", "hv-tb-chev");
		if (hasParams) icon(chev, this.env, "chevron-right", "hv-icon hv-icon-xs");
		const main = el(sum, "div", "hv-tb-tool-main");
		const line = el(main, "div", "hv-tb-tool-line");
		const name = el(line, "code", "hv-tb-tool-name hv-mono");
		const full = stripTicks(r.cells[0]?.raw ?? "");
		const prefix = this.opts.prefix;
		if (prefix && full.startsWith(prefix)) {
			el(name, "span", { cls: "hv-tb-prefix", text: prefix });
			txt(name, full.slice(prefix.length));
		} else name.textContent = full;
		for (const a of accessOf(r.cells[1]?.raw ?? "").kinds) el(line, "span", { cls: `hv-badge hv-tb-access is-${a}`, text: ACCESS_LABEL[a] });
		if (r.cells[1] && !r.cells[1].empty && !accessOf(r.cells[1].raw).known) el(line, "span", { cls: "hv-badge hv-tb-badge", text: r.cells[1].raw });
		this.badges(line, r);
		if (hasParams) el(line, "span", { cls: "hv-tb-count", text: plural(r.children.length, "Parameter", "Parameter") });
		if (r.cells[2] && !r.cells[2].empty) this.cellText(main, r.cells[2], "hv-tb-tool-desc");
		if (!hasParams) return;
		const params = el(item, "div", "hv-tb-params");
		for (const p of r.children) {
			const row = el(params, "div", "hv-tb-param");
			const k = el(row, "div", "hv-tb-param-k");
			el(k, "code", { cls: "hv-mono hv-tb-param-name", text: stripTicks(p.cells[0]?.raw ?? "") });
			if (p.cells[2] && yesNo(p.cells[2].raw) === true) el(k, "span", { cls: "hv-tb-req", text: "Pflicht", title: "Pflichtparameter" });
			if (p.cells[1] && !p.cells[1].empty) el(k, "span", { cls: "hv-tb-type hv-mono", text: stripTicks(p.cells[1].raw) });
			const v = el(row, "div", "hv-tb-param-v");
			if (p.cells[3] && !p.cells[3].empty) this.rich(v, p.cells[3].segs);
			else v.classList.add("hv-faint");
			this.badges(v, p);
		}
	}

	// ---------------------------------------------------------------- parts

	private parts(): void {
		const tiles = this.opts.layout === "kacheln";
		const wrap = tiles ? el(this.root, "div", "hv-tb-frame") : el(this.root, "div", "hv-card hv-tb-card");
		this.head(wrap);
		const list = el(wrap, "div", tiles ? "hv-tb-tiles is-parts" : "hv-tb-rows");
		for (const row of this.t.rows) this.part(list, row, tiles);
	}

	private part(parent: HTMLElement, row: TableRow, tiles: boolean): void {
		const item = el(parent, "div", tiles ? "hv-tb-tile hv-tb-part" : "hv-tb-row hv-tb-part");
		const top = el(item, "div", "hv-tb-item-top");
		const titleBox = el(top, "div", "hv-tb-item-title");
		this.cellText(titleBox, row.cells[0], "hv-tb-name");
		const badges = el(titleBox, "span", "hv-tb-badges");
		this.badges(badges, row);
		if (!badges.childNodes.length) badges.remove();
		const n = row.cells.length;
		const last = n > 2 ? n - 1 : n === 2 ? 1 : -1;
		const body = el(item, "div", "hv-tb-item-body");
		const chips = el(body, "div", "hv-chips hv-tb-chips");
		for (let i = 1; i < n; i++) {
			if (i === last || row.cells[i].empty) continue;
			const role = columnRole(this.colName(i));
			if (role === "location" || (i === 1 && !this.opts.ownColumns)) {
				const loc = el(body, "div", "hv-tb-loc");
				icon(loc, this.env, "map-pin", "hv-icon hv-icon-xs");
				this.rich(el(loc, "span"), row.cells[i].segs);
				body.insertBefore(loc, chips);
			} else this.chip(chips, this.colName(i), row.cells[i]);
		}
		if (!chips.childNodes.length) chips.remove();
		if (last > 0 && !row.cells[last].empty) this.cellText(body, row.cells[last], "hv-tb-desc");
		if (!body.childNodes.length) body.remove();
		if (row.children.length) {
			const sub = el(item, "div", "hv-tb-children");
			for (const c of row.children) this.part(sub, c, false);
		}
	}

	// ------------------------------------------------------------- versions

	private versions(): void {
		const card = el(this.root, "div", "hv-card hv-tb-card");
		const iv = this.roleIndex("version") ?? 1;
		const il = this.roleIndex("latest");
		const im = this.roleIndex("managed");
		const is = this.roleIndex("status");
		const inote = this.roleIndex("note") ?? (this.opts.columns.length - 1 > Math.max(iv, il ?? 0, im ?? 0, is ?? 0) ? this.opts.columns.length - 1 : undefined);
		let updates = 0;
		if (il !== undefined)
			for (const r of this.t.rows) {
				const k = updateKind(r.cells[iv]?.raw ?? "", r.cells[il]?.raw ?? "");
				if (k && k !== "none") updates++;
			}
		this.head(card, il !== undefined ? (m) => (m.textContent = `${plural(this.t.count, "Komponente", "Komponenten")} · ${updates ? plural(updates, "Update", "Updates") : "alles aktuell"}`) : undefined);
		const list = el(card, "div", "hv-tb-versions");
		for (const r of this.t.rows) {
			const item = el(list, "div", "hv-tb-ver");
			const line = el(item, "div", "hv-tb-ver-line");
			const left = el(line, "div", "hv-tb-ver-name");
			this.cellText(left, r.cells[0], "hv-tb-name");
			if (is !== undefined && r.cells[is] && !r.cells[is].empty) this.badge(left, richText(r.cells[is].segs));
			this.badges(left, r);
			const right = el(line, "div", "hv-tb-ver-nums");
			const cur = r.cells[iv];
			if (cur && !cur.empty) this.versionPill(right, cur);
			if (il !== undefined && r.cells[il] && !r.cells[il].empty) {
				const k = updateKind(cur?.raw ?? "", r.cells[il].raw);
				if (k !== "none") {
					el(right, "span", { cls: "hv-tb-arrow", text: "→" });
					this.versionPill(right, r.cells[il], "is-new");
					if (k) el(right, "span", { cls: `hv-badge hv-badge-update is-${k}`, text: k });
				} else el(right, "span", { cls: "hv-badge hv-tb-badge is-done", text: "aktuell" });
			}
			const meta = el(item, "div", "hv-tb-ver-meta");
			if (im !== undefined && r.cells[im] && !r.cells[im].empty) {
				const m = el(meta, "span", "hv-tb-managed");
				icon(m, this.env, "settings", "hv-icon hv-icon-xs");
				this.rich(el(m, "span"), r.cells[im].segs);
			}
			for (let i = 1; i < r.cells.length; i++) {
				if ([iv, il, im, is, inote].includes(i)) continue;
				this.chip(meta, this.colName(i), r.cells[i]);
			}
			if (!meta.childNodes.length) meta.remove();
			if (inote !== undefined && r.cells[inote] && !r.cells[inote].empty) this.clamped(item, r.cells[inote]);
		}
	}

	private versionPill(parent: HTMLElement, c: TableCell, cls = ""): void {
		const p = el(parent, "span", `hv-tb-ver-pill ${cls}`.trim());
		if (c.segs.length === 1 && c.segs[0].kind === "code") p.textContent = c.segs[0].text;
		else this.rich(p, c.segs);
	}

	/** Long text, clamped to three lines with a toggle. */
	private clamped(parent: HTMLElement, c: TableCell): void {
		const note = el(parent, "div", "hv-tb-note");
		const text = el(note, "div", "hv-tb-note-text");
		this.rich(text, c.segs);
		if (c.raw.length < 240) return;
		note.classList.add("is-clamped");
		const more = el(note, "button", { cls: "hv-tb-more", text: "mehr", attr: { type: "button" } });
		more.addEventListener("click", () => {
			const open = note.classList.toggle("is-clamped");
			more.textContent = open ? "mehr" : "weniger";
		});
	}

	// ---------------------------------------------------------------- steps

	private steps(): void {
		const card = el(this.root, "div", "hv-card hv-tb-card");
		const all = this.t.rows;
		const done = all.filter((r) => r.badges.some((b) => statusTone(b) === "done")).length;
		const tracked = all.some((r) => r.badges.some((b) => statusTone(b)));
		this.head(
			card,
			tracked
				? (m) => {
						m.textContent = `${done} von ${plural(all.length, "Schritt", "Schritten")} erledigt`;
						const bar = el(m, "span", "hv-tb-progress");
						el(bar, "span", { cls: "hv-tb-progress-fill", attr: { style: `width: ${Math.round((done / Math.max(1, all.length)) * 100)}%` } });
					}
				: undefined,
		);
		this.stepList(card, all, `${""}`, this.opts.start);
	}

	private stepList(parent: HTMLElement, rows: TableRow[], prefix: string, start: number): void {
		const ol = el(parent, "ol", `hv-tb-steps${prefix ? " is-sub" : ""}`);
		rows.forEach((r, i) => {
			const num = `${prefix}${start + i}`;
			const tone = r.badges.map((b) => statusTone(b)).find((t) => t) as Tone;
			const li = el(ol, "li", `hv-tb-step${tone ? ` is-${tone}` : ""}`);
			const mark = el(li, "span", "hv-tb-step-mark");
			if (tone === "done") icon(mark, this.env, "check", "hv-icon hv-icon-xs");
			else mark.textContent = num;
			const body = el(li, "div", "hv-tb-step-body");
			const line = el(body, "div", "hv-tb-step-line");
			this.cellText(line, r.cells[0], "hv-tb-name");
			this.badges(line, r);
			const n = r.cells.length;
			const last = n > 1 ? n - 1 : -1;
			const chips = el(body, "div", "hv-chips hv-tb-chips");
			for (let k = 1; k < n; k++) if (k !== last) this.chip(chips, this.colName(k), r.cells[k]);
			if (!chips.childNodes.length) chips.remove();
			if (last > 0 && !r.cells[last].empty) this.cellText(body, r.cells[last], "hv-tb-desc");
			if (r.children.length) this.stepList(body, r.children, `${num}.`, 1);
		});
	}

	// -------------------------------------------------------------- compare

	private compare(): void {
		const cols = this.opts.columns.slice(1);
		const wrap = el(this.root, "div", "hv-tb-frame");
		this.head(wrap);
		const grid = el(wrap, "div", "hv-tb-compare");
		grid.style.setProperty("--hv-rows", String(this.t.rows.length + 1));
		cols.forEach((name, j) => {
			const chosen = this.opts.chosen === name;
			const card = el(grid, "div", `hv-tb-cmp-col${chosen ? " is-chosen" : ""}`);
			const h = el(card, "div", "hv-tb-cmp-head");
			this.rich(el(h, "span", "hv-tb-cmp-name"), parseRichCached(name));
			if (chosen) {
				const b = el(h, "span", "hv-badge hv-tb-badge is-done");
				icon(b, this.env, "check", "hv-icon hv-icon-xs");
				txt(b, "gewählt");
			}
			for (const r of this.t.rows) {
				const cell = el(card, "div", "hv-tb-cmp-cell");
				const k = el(cell, "div", "hv-tb-cmp-k");
				this.rich(el(k, "span"), r.cells[0]?.segs ?? []);
				if (j === 0) this.badges(k, r);
				this.cellText(el(cell, "div", "hv-tb-cmp-v"), r.cells[j + 1]);
			}
		});
	}

	// ------------------------------------------------------------ decisions

	private decisions(): void {
		const card = el(this.root, "div", "hv-card hv-tb-card");
		const idec = this.roleIndex("decision") ?? (this.opts.columns.length >= 3 ? this.opts.columns.length - 1 : undefined);
		const irec = this.roleIndex("recommendation") ?? (this.opts.columns.length >= 2 && idec !== 1 ? 1 : undefined);
		const open = this.t.rows.filter((r) => idec === undefined || isOpenDecision(r.cells[idec]?.raw ?? "")).length;
		this.head(card, (m) => (m.textContent = [open ? `${open} offen` : "", this.t.count - open ? `${this.t.count - open} entschieden` : ""].filter(Boolean).join(" · ")), true);
		const list = el(card, "div", "hv-tb-decisions");
		for (const r of this.t.rows) {
			const isOpen = idec === undefined || isOpenDecision(r.cells[idec]?.raw ?? "");
			const item = el(list, "div", `hv-tb-dec${isOpen ? " is-open" : " is-decided"}`);
			const ic = el(item, "span", "hv-tb-dec-icon");
			icon(ic, this.env, isOpen ? "circle-help" : "circle-check", "hv-icon");
			const body = el(item, "div", "hv-tb-dec-body");
			const q = el(body, "div", "hv-tb-dec-q");
			this.cellText(q, r.cells[0], "hv-tb-name");
			this.badges(q, r);
			if (irec !== undefined && r.cells[irec] && !r.cells[irec].empty) {
				const rec = el(body, "div", "hv-tb-dec-row");
				el(rec, "span", { cls: "hv-tb-dec-k", text: this.colName(irec) || "Empfehlung" });
				this.rich(el(rec, "span", "hv-tb-dec-v"), r.cells[irec].segs);
			}
			for (let i = 1; i < r.cells.length; i++) {
				if (i === idec || i === irec || r.cells[i].empty) continue;
				const row = el(body, "div", "hv-tb-dec-row");
				el(row, "span", { cls: "hv-tb-dec-k", text: this.colName(i) });
				this.rich(el(row, "span", "hv-tb-dec-v"), r.cells[i].segs);
			}
			const dec = el(body, "div", "hv-tb-dec-row is-decision");
			el(dec, "span", { cls: "hv-tb-dec-k", text: (idec !== undefined && this.colName(idec)) || "Entscheidung" });
			const v = el(dec, "span", "hv-tb-dec-v");
			if (isOpen) el(v, "span", { cls: "hv-badge hv-tb-badge is-open", text: "offen" });
			else {
				const raw = r.cells[idec!]?.raw ?? "";
				const p = decisionParts(raw);
				if (p.who) el(v, "span", { cls: "hv-badge hv-tb-badge is-done hv-tb-who", text: `${p.who} · ${p.date}` });
				this.rich(el(v, "span"), parseRichCached(p.text));
			}
		}
	}

	// ------------------------------------------------------------- problems

	private problems(): void {
		const card = el(this.root, "div", "hv-tb-frame");
		this.head(card);
		const n = this.opts.columns.length;
		const ifix = this.roleIndex("fix") ?? n - 1;
		const icause = this.roleIndex("cause") ?? (n >= 3 && ifix !== 1 ? 1 : undefined);
		const list = el(card, "div", "hv-tb-problems");
		for (const r of this.t.rows) {
			const item = el(list, "div", "hv-tb-prob");
			const head = el(item, "div", "hv-tb-prob-head");
			icon(head, this.env, "alert-triangle", "hv-icon hv-icon-xs hv-tb-prob-icon");
			this.cellText(head, r.cells[0], "hv-tb-name");
			this.badges(head, r);
			const rows: [number | undefined, string, string][] = [
				[icause, "hv-tb-prob-cause", "corner-down-right"],
				[ifix, "hv-tb-prob-fix", "wrench"],
			];
			for (let i = 1; i < r.cells.length; i++) if (i !== icause && i !== ifix) rows.splice(rows.length - 1, 0, [i, "hv-tb-prob-other", "dot"]);
			for (const [i, cls, ic] of rows) {
				if (i === undefined || !r.cells[i] || r.cells[i].empty || i === 0) continue;
				const line = el(item, "div", `hv-tb-prob-row ${cls}`);
				const k = el(line, "span", "hv-tb-prob-k");
				icon(k, this.env, ic, "hv-icon hv-icon-xs");
				el(k, "span", { text: this.colName(i) });
				this.rich(el(line, "span", "hv-tb-prob-v"), r.cells[i].segs);
			}
		}
	}

	// ------------------------------------------------------------- commands

	private commands(): void {
		const card = el(this.root, "div", "hv-card hv-tb-card");
		this.head(card);
		const icmd = this.roleIndex("command", 0) ?? 0;
		const list = el(card, "div", "hv-tb-commands");
		for (const r of this.t.rows) {
			const item = el(list, "div", "hv-tb-cmd");
			const others = r.cells.map((_, i) => i).filter((i) => i !== icmd);
			const label = icmd !== 0 ? others.shift() : undefined;
			if (label !== undefined && r.cells[label] && !r.cells[label].empty) {
				const l = el(item, "div", "hv-tb-cmd-label");
				this.rich(el(l, "span"), r.cells[label].segs);
				this.badges(l, r);
			}
			const c = r.cells[icmd];
			if (c && !c.empty) this.commandBox(item, c);
			const desc = el(item, "div", "hv-tb-cmd-desc");
			for (const i of others) {
				if (r.cells[i].empty) continue;
				const part = el(desc, "div");
				if (others.length > 1 && this.colName(i)) el(part, "span", { cls: "hv-tb-extra-k", text: this.colName(i) });
				this.rich(part, r.cells[i].segs);
			}
			if (label === undefined) this.badges(desc, r);
			if (!desc.childNodes.length) desc.remove();
		}
	}

	private commandBox(parent: HTMLElement, c: TableCell): void {
		const box = el(parent, "div", "hv-tb-cmd-box");
		const codes = c.segs.filter((s) => s.kind === "code");
		const plain = codes.length === 1 && c.segs.every((s) => s.kind === "code" || (s.kind === "text" && !s.text.trim()));
		const value = plain ? (codes[0] as { text: string }).text : richText(c.segs);
		const code = el(box, "code", "hv-tb-cmd-code hv-mono");
		if (plain || !codes.length) code.textContent = value;
		else this.rich(code, c.segs);
		const btn = el(box, "button", { cls: "hv-tb-copy", attr: { type: "button", "aria-label": "Befehl kopieren", title: "Kopieren" } });
		icon(btn, this.env, "copy", "hv-icon hv-icon-xs");
		btn.addEventListener("click", (e) => {
			e.preventDefault();
			void this.env.copy(value).then(() => {
				btn.classList.add("is-copied");
				const win = btn.ownerDocument.defaultView;
				win?.setTimeout(() => btn.classList.remove("is-copied"), 1200);
			});
		});
	}
}

const ACCESS_LABEL: Record<Access, string> = { read: "lesend", write: "schreibend", destructive: "destruktiv" };

function stripTicks(s: string): string {
	const t = s.trim();
	return /^`[^`]*`$/.test(t) ? t.slice(1, -1) : t;
}

const richCache = new Map<string, RichSeg[]>();
function parseRichCached(s: string): RichSeg[] {
	let v = richCache.get(s);
	if (!v) {
		v = parseRich(s);
		if (richCache.size > 500) richCache.clear();
		richCache.set(s, v);
	}
	return v;
}

interface NoteInfo {
	icon: string;
	color: string;
	badges: { text: string; tone?: Tone; title?: string }[];
	/** Faint text after the badges, e.g. the Proxmox host. */
	sub?: string;
}

const PLATFORM_ICON: Record<string, [string, string]> = {
	k3s: ["layers", "blue"],
	docker: ["container", "cyan"],
	"ha-addon": ["home", "yellow"],
	host: ["server", "gray"],
};

const STATUS_TONE: Record<string, Tone> = { stopped: "blocked", planned: "planned", retired: "danger" };

/** Icon, colour and badges of a linked note from its frontmatter (app, network-flow, energy, ha). */
function noteInfo(d: NoteData | undefined): NoteInfo | undefined {
	if (!d) return undefined;
	const app = d.apps[0]?.block;
	if (app) {
		const p = app.platform ?? "";
		const [ic, color] = PLATFORM_ICON[p] ?? ["app-window", "none"];
		const badges: NoteInfo["badges"] = [];
		if (p) badges.push({ text: PLATFORM_LABEL[p] ?? p, title: "Plattform laut app-Frontmatter" });
		if (app.status && app.status !== "running") badges.push({ text: APP_STATUS_LABEL[app.status] ?? app.status, tone: STATUS_TONE[app.status] });
		return { icon: ic, color, badges };
	}
	const nets = d.network.map((n) => n.res);
	const net = nets.find((n) => n.kind === "machine" || n.kind === "cluster");
	if (net) {
		const type = (net as { type?: string }).type;
		const host = (net as { host?: string }).host;
		if (net.kind === "cluster") return { icon: "layers", color: "blue", badges: [{ text: "Cluster" }] };
		return {
			icon: type === "host" ? "server" : "monitor",
			color: type === "host" ? "orange" : "purple",
			badges: type ? [{ text: TYPE_LABEL[type] ?? type, title: "Typ laut network-flow" }] : [],
			sub: host ? `auf ${host}` : undefined,
		};
	}
	const energy = d.energy[0]?.block;
	if (energy) return { icon: "zap", color: "yellow", badges: [{ text: ENERGY_KIND_LABEL[energy.kind ?? ""] ?? "Energie" }] };
	if (d.ha.length || d.haRegistry) return { icon: "home", color: "yellow", badges: [{ text: "Home Assistant" }] };
	const dev = nets.find((n) => n.kind === "device");
	if (dev) {
		const type = (dev as { type?: string }).type;
		return { icon: type === "router" ? "router" : type === "nas" ? "hard-drive" : "network", color: "green", badges: type ? [{ text: TYPE_LABEL[type] ?? type }] : [] };
	}
	return undefined;
}

const FACT_ICONS: [RegExp, string][] = [
	[/^(maschine|vm|gerät|hardware|host)\b/i, "server"],
	[/^(rolle|role|zweck|aufgabe|type|typ)\b/i, "target"],
	[/^(ressourcen|cpu|ram|resources)/i, "cpu"],
	[/^(betriebssystem|os|system|proxmox|firmware|kernel)\b/i, "monitor"],
	[/^(platten|disks?|speicher|storage)\b/i, "hard-drive"],
	[/^(netz|netzwerk|network|adressen?)\b/i, "network"],
	[/^(cloud-init)\b/i, "cloud"],
	[/^(repo|repository|quelle|source)\b/i, "git-branch"],
	[/^(sprache|language|stack)/i, "code"],
	[/^(lizenz|license)\b/i, "scale"],
	[/^(version|release|stand)\b/i, "tag"],
	[/^(status|zustand)\b/i, "activity"],
	[/^(ort|standort|rack)\b/i, "map-pin"],
	[/^(zugang|login|anmeldung|auth|sso)/i, "key-round"],
	[/^(url|adresse|hostname|domain|web)/i, "globe"],
	[/^(daten|datenbank|database)/i, "database"],
	[/^(backup|sicherung)/i, "archive"],
	[/^(zeitplan|schedule|cron)/i, "calendar-clock"],
	[/^(platforms?|plattform)/i, "layers"],
	[/^(modell|model|hersteller)/i, "cpu"],
	[/^(dienste?|services?)/i, "boxes"],
];

function factIcon(key: string): string | undefined {
	for (const [re, ic] of FACT_ICONS) if (re.test(key.trim())) return ic;
	return undefined;
}
