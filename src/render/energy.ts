/**
 * Energy devices (`energy` frontmatter): one card per device in the note card, and the
 * table `homelab-energy` with all devices, their ratings, access paths and addresses.
 * The address comes from the network-flow device of the same name.
 */
import { EnergyEntry, HomelabIndex, NoteRef, attachedDevices, energyAddressEntry, errorCount } from "../model/index";
import { EnergyBlock, EnergyProtocol, EnergyRating, lastVerified } from "../model/energy";
import type { Address } from "../model/network";
import { addressSortKey, compareKeys } from "../model/ip";
import { el, txt } from "./dom";
import type { RenderEnv, ViewState } from "./env";
import { copyable, emptyState, externalLink, icon, issueMarker, issuesView, problemsSection } from "./common";
import { ENERGY_ACCESS_LABEL, ENERGY_KIND_ICON, ENERGY_KIND_LABEL, ENERGY_PROTOCOL_LABEL, ENERGY_STATUS_LABEL, plural } from "./labels";
import type { EnergyOptions } from "./options";
import { Column, sortableTable } from "./table";

const NUM = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });

const CHEMISTRY_LABEL: Record<string, string> = {
	"li-ion": "Li-Ion",
	lfp: "LFP",
	lifepo4: "LiFePO₄",
	"lead-acid": "Blei",
	nmc: "NMC",
};

function protocolFamily(type: string): string {
	if (type.startsWith("modbus")) return "modbus";
	if (type === "http" || type === "https") return "web";
	return type === "speedwire" ? "speedwire" : "other";
}

/** Rating as chips: value + unit. */
function ratingParts(r: EnergyRating | undefined): [string, string][] {
	if (!r) return [];
	const out: [string, string][] = [];
	if (r.acKw !== undefined) out.push([NUM.format(r.acKw), "kW AC"]);
	if (r.dcKwp !== undefined) out.push([NUM.format(r.dcKwp), "kWp DC"]);
	if (r.phases !== undefined) out.push([String(r.phases), r.phases === 1 ? "Phase" : "Phasen"]);
	if (r.mppt !== undefined) out.push([String(r.mppt), "MPPT"]);
	if (r.capacityKwh !== undefined) out.push([NUM.format(r.capacityKwh), "kWh"]);
	if (r.chemistry) out.push([CHEMISTRY_LABEL[r.chemistry.toLowerCase()] ?? r.chemistry, ""]);
	return out;
}

function ratingChips(parent: HTMLElement, r: EnergyRating | undefined): void {
	const wrap = el(parent, "div", "hv-chips");
	for (const [v, k] of ratingParts(r)) {
		const chip = el(wrap, "span", "hv-chip");
		el(chip, "span", { cls: "hv-chip-v", text: v });
		if (k) el(chip, "span", { cls: "hv-chip-k", text: k });
	}
}

function statusBadge(parent: HTMLElement, b: EnergyBlock): void {
	if (!b.status || b.status === "active") return;
	el(parent, "span", { cls: `hv-badge hv-badge-status is-${b.status}`, text: ENERGY_STATUS_LABEL[b.status] ?? b.status });
}

function kindLabel(b: EnergyBlock): string {
	return b.kind ? ENERGY_KIND_LABEL[b.kind] ?? b.kind : "Gerät";
}

/** First address of the network-flow device with the device's name (lowest IP). */
function addressOf(index: HomelabIndex, b: EnergyBlock): { address?: Address; note?: NoteRef } {
	if (!b.name) return {};
	const entry = energyAddressEntry(index, b.name);
	if (!entry) return {};
	const sorted = [...(entry.res.addresses ?? [])].sort((x, y) => compareKeys(addressSortKey(x.ip), addressSortKey(y.ip)));
	return { address: sorted[0], note: entry.note };
}

/** Link to the note of an energy device by name, or plain text when it is in the current note. */
function deviceRef(parent: HTMLElement, name: string, index: HomelabIndex, env: RenderEnv, current?: NoteRef): void {
	const target = index.energyByName.get(name);
	if (target && target.note.path !== current?.path) env.link(parent, target.note, name, "hv-ref");
	else el(parent, "span", { cls: target ? "hv-strong" : "hv-ref is-unresolved", text: name, title: target ? undefined : "Kein Energiegerät mit diesem Namen" });
}

/** App note of a consumer: `app` profile with that name, else a note of that name. */
function consumerRef(parent: HTMLElement, name: string, index: HomelabIndex, env: RenderEnv): void {
	const app = index.apps.find((a) => a.block.name === name);
	const note = app?.note ?? env.resolveName?.(name);
	if (note) env.link(parent, note, name, "hv-ref");
	else el(parent, "span", { cls: "hv-ref is-unresolved", text: name, title: "Keine Notiz gefunden" });
}

function webUrlOf(p: EnergyProtocol, ip: string | undefined): string | undefined {
	if (!ip || (p.type !== "http" && p.type !== "https") || p.enabled === false) return undefined;
	const host = ip.includes(":") ? `[${ip}]` : ip;
	const std = p.type === "https" ? 443 : 80;
	return `${p.type}://${host}${p.port && p.port !== std ? `:${p.port}` : ""}`;
}

function chip(parent: HTMLElement, k: string, v: string): void {
	const c = el(parent, "span", "hv-chip");
	el(c, "span", { cls: "hv-chip-k", text: k });
	el(c, "span", { cls: "hv-chip-v", text: v });
}

function protocolLine(parent: HTMLElement, p: EnergyProtocol, ip: string | undefined, env: RenderEnv): void {
	const item = el(parent, "div", `hv-energy-proto${p.enabled === false ? " is-disabled" : ""}`);
	const line = el(item, "div", "hv-energy-proto-line");
	el(line, "span", { cls: `hv-badge hv-badge-proto is-${protocolFamily(p.type)}`, text: ENERGY_PROTOCOL_LABEL[p.type] ?? p.type });
	if (p.port !== undefined) chip(line, "Port", String(p.port));
	if (p.unit !== undefined) chip(line, "Unit", String(p.unit));
	if (p.function !== undefined) chip(line, "FC", String(p.function));
	if (p.access === "read-write") el(line, "span", { cls: "hv-badge hv-badge-write", text: ENERGY_ACCESS_LABEL[p.access], title: "Schreiben nur nach ausdrücklicher Freigabe" });
	else if (p.access) el(line, "span", { cls: "hv-faint", text: ENERGY_ACCESS_LABEL[p.access] ?? p.access });
	if (p.enabled === false) el(line, "span", { cls: "hv-badge hv-badge-status", text: "abgeschaltet" });
	if (p.verified) el(line, "span", { cls: "hv-faint", text: `geprüft ${p.verified}`, title: "letzter erfolgreicher Lesetest" });
	const url = webUrlOf(p, ip);
	if (url) externalLink(line, url, "öffnen", env, "hv-open");
	if (p.note) el(item, "div", { cls: "hv-energy-proto-note", text: p.note });
}

function row(dl: HTMLElement, label: string): HTMLElement {
	const r = el(dl, "div", "hv-field");
	el(r, "div", { cls: "hv-field-k", text: label });
	return el(r, "div", "hv-field-v");
}

/** One energy device as a card (used in the note card). */
export function energyCard(parent: HTMLElement, e: EnergyEntry, index: HomelabIndex, env: RenderEnv, opts: { showSite?: boolean; note?: NoteRef } = {}): void {
	const b = e.block;
	const card = el(parent, "div", `hv-card hv-energy${b.status && b.status !== "active" ? ` is-${b.status}` : ""}${errorCount(e.issues) ? " has-errors" : ""}`);
	const head = el(card, "div", "hv-card-head");
	icon(head, env, ENERGY_KIND_ICON[b.kind ?? ""] ?? "zap", "hv-icon hv-card-icon");
	const main = el(head, "div", "hv-card-head-main");
	const titleRow = el(main, "div", "hv-card-title-row");
	el(titleRow, "span", { cls: "hv-card-title", text: b.name ?? "ohne Namen" });
	el(titleRow, "span", { cls: "hv-kind", text: kindLabel(b) });
	statusBadge(titleRow, b);
	const what = [b.vendor, b.model].filter(Boolean).join(" ");
	if (what) el(main, "div", { cls: "hv-card-sub", text: what });

	const body = el(card, "div", "hv-card-body");
	const dl = el(body, "div", "hv-fields");
	if (b.attachedTo) deviceRef(row(dl, "Hängt an"), b.attachedTo, index, env, opts.note);
	const children = b.name ? attachedDevices(index, b.name) : [];
	if (children.length) {
		const v = row(dl, "Angeschlossen");
		children.forEach((c, i) => {
			if (i) txt(v, ", ");
			deviceRef(v, c.block.name ?? "", index, env, opts.note);
		});
	}
	const { address, note } = addressOf(index, b);
	if (address) {
		const v = el(row(dl, "Adresse"), "div", "hv-app-line");
		copyable(v, address.ip, env, "hv-strong");
		if (address.subnet) el(v, "span", { cls: "hv-faint", text: address.subnet });
		if (note && note.path !== opts.note?.path) env.link(v, note, note.name, "hv-ref");
	}
	if (b.serial) copyable(row(dl, "Seriennr."), b.serial, env);
	if (b.firmware) el(row(dl, "Firmware"), "code", { cls: "hv-mono", text: b.firmware });
	if (b.site && opts.showSite !== false) txt(row(dl, "Standort"), b.site);
	if (ratingParts(b.rating).length) ratingChips(row(dl, "Nennwerte"), b.rating);
	if (b.registers) {
		const v = row(dl, "Register");
		const target = env.resolveName?.(b.registers);
		if (target) env.link(v, target, b.registers, "hv-ref");
		else el(v, "span", { cls: "hv-ref is-unresolved", text: b.registers, title: "Keine Notiz gefunden" });
	}
	if (b.consumers?.length) {
		const v = row(dl, "Genutzt von");
		b.consumers.forEach((c, i) => {
			if (i) txt(v, ", ");
			consumerRef(v, c, index, env);
		});
	}
	if (b.note) el(row(dl, "Hinweis"), "span", { cls: "hv-energy-note", text: b.note });
	if (!dl.childElementCount) dl.remove();

	if (b.protocols?.length) {
		const sub = el(body, "div", "hv-subhead");
		el(sub, "span", { text: "Zugänge" });
		const verified = lastVerified(b);
		if (verified) el(sub, "span", { cls: "hv-faint", text: `zuletzt gelesen ${verified}` });
		const list = el(body, "div", "hv-energy-protos");
		for (const p of b.protocols) protocolLine(list, p, address?.ip, env);
	}
	if (!body.childElementCount) body.remove();
	issuesView(card, e.issues, e.field, env);
}

/** Section of the note card: head with counts, then one card per device. */
export function energySection(parent: HTMLElement, entries: EnergyEntry[], index: HomelabIndex, env: RenderEnv, note?: NoteRef): void {
	const section = el(parent, "div", "hv-section hv-section-energy");
	const head = el(section, "div", "hv-section-head");
	icon(head, env, "zap", "hv-icon");
	el(head, "span", { cls: "hv-section-title", text: "Energie" });
	const sites = [...new Set(entries.map((e) => e.block.site).filter((s): s is string => !!s))];
	const inactive = entries.filter((e) => e.block.status && e.block.status !== "active").length;
	const meta = [
		plural(entries.length, "Gerät", "Geräte"),
		sites.length === 1 ? `Standort ${sites[0]}` : "",
		inactive ? `${inactive} nicht aktiv` : "",
	].filter(Boolean);
	el(head, "span", { cls: "hv-section-meta", text: meta.join(" · ") });
	const grid = el(section, "div", "hv-bk-grid hv-energy-grid");
	for (const e of entries) energyCard(grid, e, index, env, { showSite: sites.length > 1, note });
}

/** Short protocol names for the table. */
const PROTOCOL_SHORT: Record<string, string> = {
	"modbus-tcp": "Modbus TCP",
	"modbus-rtu-over-tcp": "RTU über TCP",
	"modbus-rtu": "RS485",
	speedwire: "Speedwire",
	http: "HTTP",
	https: "HTTPS",
	other: "anderer",
};

/** „Modbus TCP :502“, „Unit 3“: parts that wrap only between each other. */
function protocolSummary(p: EnergyProtocol): string[] {
	const parts = [`${PROTOCOL_SHORT[p.type] ?? p.type}${p.port !== undefined ? ` :${p.port}` : ""}`];
	if (p.unit !== undefined) parts.push(`Unit ${p.unit}`);
	return parts;
}

/** Rating in short parts for the table: „10 kW“, „3-phasig“, „2 MPPT“, „7,68 kWh“. */
function ratingShort(r: EnergyRating | undefined): string[] {
	if (!r) return [];
	const out: string[] = [];
	if (r.acKw !== undefined) out.push(`${NUM.format(r.acKw)} kW`);
	if (r.dcKwp !== undefined) out.push(`${NUM.format(r.dcKwp)} kWp`);
	if (r.phases !== undefined) out.push(`${r.phases}-phasig`);
	if (r.mppt !== undefined) out.push(`${r.mppt} MPPT`);
	if (r.capacityKwh !== undefined) out.push(`${NUM.format(r.capacityKwh)} kWh`);
	if (r.chemistry) out.push(CHEMISTRY_LABEL[r.chemistry.toLowerCase()] ?? r.chemistry);
	return out;
}

/** `homelab-energy`: all energy devices, one row per device. */
export function renderEnergy(parent: HTMLElement, entries: EnergyEntry[], index: HomelabIndex, env: RenderEnv, opts: EnergyOptions, state: ViewState): void {
	const root = el(parent, "div", "hv-root hv-view hv-energy-view");
	let list = entries;
	if (opts.site) list = list.filter((e) => e.block.site && opts.site?.includes(e.block.site));
	if (opts.kind) list = list.filter((e) => e.block.kind && opts.kind?.includes(e.block.kind));
	if (opts.status) list = list.filter((e) => e.block.status && opts.status?.includes(e.block.status));
	if (!list.length) return void emptyState(root, "Keine Energiegeräte gefunden.");

	const sites = [...new Set(list.map((e) => e.block.site).filter((x): x is string => !!x))];
	const inactive = list.filter((e) => e.block.status && e.block.status !== "active").length;
	const head = el(root, "div", "hv-subsection-head");
	el(head, "span", { cls: "hv-subsection-title", text: plural(list.length, "Gerät", "Geräte") });
	el(head, "span", {
		cls: "hv-subsection-meta",
		text: [sites.length === 1 ? `Standort ${sites[0]}` : plural(sites.length, "Standort", "Standorte"), inactive ? `${inactive} nicht aktiv` : "alle aktiv"].join(" · "),
	});

	const cols: Column<EnergyEntry>[] = [
		{
			key: "name",
			label: "Gerät",
			render: (td, e) => {
				env.link(el(td, "div", "hv-name-cell"), e.note, e.block.name ?? e.note.name, "hv-note-link hv-strong");
				const what = [e.block.vendor, e.block.model].filter(Boolean).join(" ");
				if (what) el(td, "div", { cls: "hv-faint", text: what });
				if (e.block.attachedTo) {
					const at = el(td, "div", "hv-faint");
					txt(at, "an ");
					deviceRef(at, e.block.attachedTo, index, env);
				}
				issueMarker(td, e.issues, e.field, env);
			},
			sort: (e) => e.block.name ?? e.note.name,
		},
		{
			key: "kind",
			label: "Art",
			render: (td, e) => {
				el(td, "div", { text: kindLabel(e.block) });
				statusBadge(td, e.block);
			},
			sort: (e) => `${e.block.kind ?? ""}/${e.block.status ?? ""}`,
		},
		...(sites.length > 1
			? [{ key: "site", label: "Standort", render: (td: HTMLTableCellElement, e: EnergyEntry) => void (td.textContent = e.block.site ?? "–"), sort: (e: EnergyEntry) => e.block.site ?? "" }]
			: []),
		{
			key: "rating",
			label: "Nennwerte",
			render: (td, e) => {
				const parts = ratingShort(e.block.rating);
				if (!parts.length) return void el(td, "span", { cls: "hv-faint", text: "–" });
				parts.forEach((part, i) => {
					if (i) txt(td, " · ");
					el(td, "span", { cls: "hv-nowrap-part", text: part });
				});
			},
			sort: (e) => -(e.block.rating?.acKw ?? e.block.rating?.capacityKwh ?? 0),
		},
		{
			key: "access",
			label: "Zugänge",
			render: (td, e) => {
				const ps = e.block.protocols ?? [];
				if (!ps.length) return void el(td, "span", { cls: "hv-faint", text: "–" });
				for (const p of ps) {
					const line = el(td, "div", `hv-energy-proto-cell${p.enabled === false ? " hv-faint" : ""}`);
					el(line, "span", { cls: `hv-dot-proto is-${protocolFamily(p.type)}` });
					protocolSummary(p).forEach((part, i) => {
						if (i) txt(line, " · ");
						el(line, "span", { cls: "hv-nowrap-part", text: part });
					});
				}
			},
		},
		{
			key: "address",
			label: "Adresse",
			cls: "hv-nowrap",
			render: (td, e) => {
				const { address } = addressOf(index, e.block);
				if (address) copyable(td, address.ip, env);
				else el(td, "span", { cls: "hv-faint", text: "–" });
			},
			sort: (e) => {
				const ip = addressOf(index, e.block).address?.ip;
				return ip ? addressSortKey(ip) : "";
			},
		},
		{ key: "verified", label: "Geprüft", cls: "hv-nowrap", render: (td, e) => void (td.textContent = lastVerified(e.block) ?? "–"), sort: (e) => lastVerified(e.block) ?? "" },
	];
	sortableTable(root, list, cols, state, "sortEnergy", {
		tableClass: "hv-energy-table",
		initial: { key: sites.length > 1 ? "site" : "name", dir: 1 },
		rowClass: (e) => [errorCount(e.issues) ? "has-errors" : "", e.block.status === "retired" ? "is-retired" : ""].filter(Boolean).join(" "),
		tiebreak: (e) => [e.note.path, e.index],
	});
	problemsSection(
		root,
		list.map((e) => ({ note: e.note, field: e.field, issues: e.issues, label: e.block.name })),
		env,
	);
}
