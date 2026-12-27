/**
 * Visual test harness: renders the plugin's views with the fixture notes in a
 * page that imitates Obsidian's reading view. Parameters:
 *   ?view=card-vm|card-app|card-pbs|card-firewall|card-switch|card-error|card-energy|card-ha|card-ha-scripts|card-ha-registry|
 *         backups|schedule|network|energy|ha|ha-matrix|ha-deviations|tree|tree-error|flow|firewall (&file=<fixture>)|
 *         learning|learning-plain (&file=<fixture>; plain: the tables as Obsidian shows them)|
 *         tables|table-<kind> (toc, facts, fields, tools, parts, versions, steps, compare, decisions, problems, commands)
 *   &theme=light|dark   &now=2026-11-26T15:00:00+01:00
 */
import { buildIndex, NoteRecord, noteRef } from "../src/core";
import { CardOptions, renderNoteCard } from "../src/render/card";
import { renderBackups } from "../src/render/backups";
import { renderSchedule } from "../src/render/schedule";
import { renderTasks } from "../src/render/tasks";
import { renderNetwork } from "../src/render/network";
import { renderEnergy } from "../src/render/energy";
import { renderHa } from "../src/render/ha";
import { renderMonitoring } from "../src/render/monitoring";
import { backupsOptions, energyOptions, haOptions, monitoringOptions, networkOptions, scheduleOptions, tasksOptions } from "../src/render/options";
import type { RenderEnv } from "../src/render/env";
import { el } from "../src/render/dom";
import { renderTree } from "../src/render/tree";
import { parseTree, splitTreeSource, treeOptions } from "../src/model/tree";
import { renderFlow } from "../src/render/flow";
import { flowOptions, parseFlow } from "../src/model/flow";
import { optionNotice } from "../src/render/common";
import yaml from "js-yaml";
import { FwBlockRecord, collectFirewall, findFirewallBlocks, firewallOptions, hasFirewallRules, parseFirewall, splitFirewallSource } from "../src/model/firewall";
import { renderFirewallBlock, renderFirewallView } from "../src/render/firewall";
import { parseNav, sortSets } from "../src/nav/model";
import { renderNavPanel, expandTo, NavState } from "../src/nav/render";
import { parseTable, tableKind, tableOptions } from "../src/model/tables";
import { decorateLearningTable } from "../src/render/learning";
import { renderTable } from "../src/render/tables";
import { ALBUM_KEY, PERSONA_KEY, Release, albumTracks, discography, findCodeBlocks, findLyrics, parseAlbum, parseImagePrompt, parsePersona, parseSuno, parseTracklist, toggleRc } from "../src/model/song";
import { renderSongCard, renderAlbum, renderAnnotationsBlock, renderDiscography, renderImagePrompt, renderLyrics, renderPersona, renderSuno, renderTracklist } from "../src/render/song";
import { parseLyricsNotes } from "../src/model/annotations";
import { archivedVersions, parseSongCard, revisionList } from "../src/model/songcard";

declare const __RECORDS__: NoteRecord[];
declare const __TREES__: { path: string; source: string }[];
declare const __FLOWS__: { path: string; source: string }[];
declare const __TEXTS__: { path: string; text: string }[];
declare const __NAVS__: { path: string; text: string }[];
declare const __TABLES__: { path: string; lang: string; source: string; heading?: string }[];
declare const __LEARNING__: { path: string; text: string }[];
declare const __SONGS__: { path: string; text: string }[];

// Simplified Lucide icons (24×24, stroke), as Obsidian's setIcon would render them.
const ICONS: Record<string, string> = {
	list: '<path d="M3 12h.01" /><path d="M3 18h.01" /><path d="M3 6h.01" /><path d="M8 12h13" /><path d="M8 18h13" /><path d="M8 6h13" />',
	info: '<circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" />',
	"list-tree": '<path d="M21 12h-8" /><path d="M21 6H8" /><path d="M21 18h-8" /><path d="M3 6v4c0 1.1.9 2 2 2h3" /><path d="M3 10v6c0 1.1.9 2 2 2h3" />',
	wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />',
	component: '<path d="M15.536 11.293a1 1 0 0 0 0 1.414l2.376 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z" /><path d="M2.297 11.293a1 1 0 0 0 0 1.414l2.377 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414L6.088 8.916a1 1 0 0 0-1.414 0z" /><path d="M8.916 17.912a1 1 0 0 0 0 1.415l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.415l-2.377-2.376a1 1 0 0 0-1.414 0z" /><path d="M8.916 4.674a1 1 0 0 0 0 1.414l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z" />',
	package: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" /><path d="M12 22V12" /><path d="m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7" /><path d="m7.5 4.27 9 5.15" />',
	"list-ordered": '<path d="M10 12h11" /><path d="M10 18h11" /><path d="M10 6h11" /><path d="M4 10h2" /><path d="M4 6h1v4" /><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />',
	"columns-3": '<rect width="18" height="18" x="3" y="3" rx="2" /><path d="M9 3v18" /><path d="M15 3v18" />',
	"circle-help": '<circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" />',
	"circle-check": '<circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" />',
	"file-text": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M10 9H8" /><path d="M16 13H8" /><path d="M16 17H8" />',
	dot: '<circle cx="12.1" cy="12.1" r="1" />',
	container: '<path d="M22 7.7c0-.6-.4-1.2-.8-1.5l-6.3-3.9a1.72 1.72 0 0 0-1.7 0l-10.3 6c-.5.2-.9.8-.9 1.4v6.6c0 .5.4 1.2.8 1.5l6.3 3.9a1.72 1.72 0 0 0 1.7 0l10.3-6c.5-.3.9-1 .9-1.5Z" /><path d="M10 21.9V14L2.1 9.1" /><path d="m10 14 11.9-6.9" /><path d="M14 19.8v-8.1" /><path d="M18 17.5V9.4" />',
	target: '<circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />',
	"git-branch": '<line x1="6" x2="6" y1="3" y2="15" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M18 9a9 9 0 0 1-9 9" />',
	code: '<polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" />',
	scale: '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" /><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" /><path d="M7 21h10" /><path d="M12 3v18" /><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />',
	tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" /><circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />',
	activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" />',
	"key-round": '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" /><circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />',
	archive: '<rect width="20" height="5" x="2" y="3" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" /><path d="M10 12h4" />',
	settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" />',
	cpu: '<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/>',
	puzzle: '<path d="M15.39 4.39a1 1 0 0 0 1.68-.47 2.5 2.5 0 1 1 3.01 3.01 1 1 0 0 0-.47 1.68l1.68 1.68a2.41 2.41 0 0 1 0 3.42l-1.68 1.68a1 1 0 0 1-1.68-.47 2.5 2.5 0 1 0-3.01 3.01 1 1 0 0 1 .47 1.68l-1.68 1.68a2.41 2.41 0 0 1-3.42 0L8.61 19.6a1 1 0 0 0-1.68.47 2.5 2.5 0 1 1-3.01-3.01 1 1 0 0 0 .47-1.68L2.7 13.7a2.41 2.41 0 0 1 0-3.42L4.39 8.6a1 1 0 0 1 1.68.47 2.5 2.5 0 1 0 3.01-3.01 1 1 0 0 1-.47-1.68L10.3 2.7a2.41 2.41 0 0 1 3.42 0z"/>',
	radio: '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/>',
	shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
	server:
		'<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
	"app-window": '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>',
	"hard-drive":
		'<line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/>',
	layers:
		'<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
	network:
		'<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>',
	"map-pin": '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
	database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
	"alert-triangle":
		'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
	check: '<path d="M20 6 9 17l-5-5"/>',
	clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
	copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
	"external-link": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
	cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
	globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
	lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
	"corner-down-right": '<polyline points="15 10 20 15 15 20"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>',
	"calendar-clock":
		'<path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h5"/><path d="M17.5 17.5 16 16.3V14"/><circle cx="16" cy="16" r="6"/>',
	terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
	boxes:
		'<path d="M7.97 4.42A2 2 0 0 0 7 6.13v4.37l5 3 5-3V6.13a2 2 0 0 0-.97-1.71l-3-1.8a2 2 0 0 0-2.06 0z"/><path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3z"/><path d="M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5z"/>',
	workflow: '<rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/>',
	zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
	sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
	"battery-charging": '<path d="M15 7h1a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-2"/><path d="M6 7H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h1"/><path d="m11 7-3 5h4l-3 5"/><line x1="22" x2="22" y1="11" y2="13"/>',
	gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
	"plug-zap": '<path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z"/><path d="m2 22 3-3"/><path d="M7.5 13.5 10 11"/><path d="M10.5 16.5 13 14"/><path d="m18 3-4 4h6l-4 4"/>',
	router: '<rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6.01 18H6"/><path d="M10.01 18H10"/><path d="M15 10v4"/><path d="M17.84 7.17a4 4 0 0 0-5.66 0"/><path d="M20.66 4.34a8 8 0 0 0-11.31 0"/>',
	folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
	"folder-open": '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
	"folder-tree":
		'<path d="M20 10a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2.5a1 1 0 0 1-.8-.4l-.9-1.2A1 1 0 0 0 15 3h-2a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1Z"/><path d="M20 21a1 1 0 0 0 1-1v-3a1 1 0 0 0-1-1h-2.9a1 1 0 0 1-.88-.55l-.42-.85a1 1 0 0 0-.92-.6H13a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1Z"/><path d="M3 5a2 2 0 0 0 2 2h3"/><path d="M3 3v13a2 2 0 0 0 2 2h3"/>',
	"chevron-down": '<path d="m6 9 6 6 6-6"/>',
	"chevron-right": '<path d="m9 18 6-6-6-6"/>',
	"chevrons-up-down": '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
	"chevrons-down-up": '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>',
	"right-triangle": '<path d="M3 8L12 17L21 8" fill="none"/>',
	"locate-fixed": '<line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/>',
	pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
	"book-open": '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
	eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
	bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
	monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
	home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
	"scroll-text": '<path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>',
	"toggle-left": '<rect width="20" height="12" x="2" y="6" rx="6" ry="6"/><circle cx="8" cy="12" r="2"/>',
	timer: '<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>',
	palette: '<circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
	group: '<path d="M3 7V5c0-1.1.9-2 2-2h2"/><path d="M17 3h2c1.1 0 2 .9 2 2v2"/><path d="M21 17v2c0 1.1-.9 2-2 2h-2"/><path d="M7 21H5c-1.1 0-2-.9-2-2v-2"/><rect width="7" height="5" x="7" y="7" rx="1"/><rect width="7" height="5" x="10" y="12" rx="1"/>',
	"drafting-compass": '<path d="m12.99 6.74 1.93 3.44"/><path d="M19.136 12a10 10 0 0 1-14.271 0"/><path d="m21 21-2.16-3.84"/><path d="m3 21 8.02-14.26"/><circle cx="12" cy="5" r="2"/>',
	braces: '<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1"/><path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>',
	image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
	"list-music": '<path d="M21 15V6"/><path d="M18.5 18a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/><path d="M12 12H3"/><path d="M16 6H3"/><path d="M12 18H3"/>',
	library: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
	"arrow-right": '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
	"arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
	music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
	"message-square-text": '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M13 8H7"/><path d="M17 12H7"/>',
	"disc-3": '<circle cx="12" cy="12" r="10"/><path d="M6 12c0-1.7.7-3.2 1.8-4.2"/><circle cx="12" cy="12" r="2"/><path d="M18 12c0 1.7-.7 3.2-1.8 4.2"/>',
	"audio-waveform": '<path d="M2 13a2 2 0 0 0 2-2V7a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0V4a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0v-4a2 2 0 0 1 2-2"/>',
	"mic-vocal": '<path d="m11 7.601-5.994 8.19a1 1 0 0 0 .1 1.298l.817.818a1 1 0 0 0 1.314.087L15.09 12"/><path d="M16.5 21.174C15.5 20.5 14.372 20 13 20c-2.058 0-3.928 2.356-6 2-2.072-.356-2.775-3.369-1.5-4.5"/><circle cx="16" cy="7" r="5"/>',
	"align-left": '<path d="M15 12H3"/><path d="M17 18H3"/><path d="M21 6H3"/>',
	"user-round": '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
	"list-checks": '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
};

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "card-vm";
const theme = params.get("theme") ?? "light";
const now = Date.parse(params.get("now") ?? "2026-11-26T15:00:00+01:00");
document.body.classList.add(theme === "dark" ? "theme-dark" : "theme-light");
// &app=1: Obsidian's own app.css (copied by HV_APP_CSS at build time) instead of the approximation.
if (params.get("app") === "1") document.querySelector<HTMLLinkElement>('link[href="obsidian.css"]')?.setAttribute("href", "obsidian-app.css");
/** &phone=1: like Obsidian on a phone (body classes, larger UI fonts, note cards compact as Platform.isPhone makes them). */
const phone = params.get("phone") === "1";
if (phone) document.body.classList.add("is-mobile", "is-phone");

const env: RenderEnv = {
	now,
	displayTz: "Europe/Berlin",
	link(parent, target, text, cls) {
		return el(parent, "a", { cls: `hv-link ${cls ?? ""}`.trim(), text: text ?? target.name, attr: { href: "#" } });
	},
	bindOpen(e) {
		e.classList.add("is-clickable");
	},
	icon(parent, name) {
		const ns = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(ns, "svg");
		for (const [k, v] of Object.entries({
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "2",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			class: "svg-icon",
		}))
			svg.setAttribute(k, v);
		// Static icon markup from this file, not user data.
		svg.innerHTML = ICONS[name] ?? '<circle cx="12" cy="12" r="9"/>';
		parent.appendChild(svg);
	},
	copy: () => Promise.resolve(),
	resolveName: (name) => (__RECORDS__.some((r) => r.path === `${name}.md`) ? noteRef(`${name}.md`) : undefined),
	image: (link) => ({ src: link, target: noteRef(link) }),
};

/** Headings, paragraphs and tables of a fixture as Obsidian's reading view builds them (cells hold inline HTML). */
function learningNote(name: string, text: string) {
	header(name, [["cssclasses", "learning"]]);
	for (const block of text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)) {
		const h = /^(#{2,3}) (.+)$/.exec(block);
		if (h) el(el(sizer, "div", `el-h${h[1].length}`), h[1].length === 2 ? "h2" : "h3", { text: h[2] });
		else if (block.startsWith("|")) {
			const [head, , ...body] = block.split("\n").map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
			const table = el(el(sizer, "div", "el-table"), "table");
			const tr = el(el(table, "thead"), "tr");
			for (const c of head) el(tr, "th", { text: c });
			const tbody = el(table, "tbody");
			for (const r of body) {
				const row = el(tbody, "tr");
				// Static markup of the fixture, not user data.
				for (const c of r) el(row, "td").innerHTML = c;
			}
		} else if (!block.startsWith("# ")) el(el(sizer, "div", "el-p"), "p", { text: block });
	}
}

const index = buildIndex(__RECORDS__);
const page = document.getElementById("page") as HTMLElement;
const sizer = el(page, "div", "markdown-preview-sizer");
/** Views that render asynchronously (homelab-flow) set this; data-ready waits for it. */
let pending: Promise<unknown> = Promise.resolve();

function header(title: string, props: [string, string][]) {
	const head = el(sizer, "div", "mod-header");
	el(head, "div", { cls: "inline-title", text: title });
	const meta = el(head, "div", "metadata-container");
	for (const [k, v] of props) {
		const row = el(meta, "div", "metadata-row");
		el(row, "span", { cls: "metadata-key", text: k });
		el(row, "span", { cls: "metadata-value", text: v });
	}
	return head;
}

function card(path: string, opts: CardOptions = {}, side = false) {
	if (phone) opts = { compact: true, ...opts };
	const note = noteRef(path);
	const data = index.byNote.get(path);
	const head = header(note.name, [
		["network-flow", "{…}"],
		["backup", `${data?.backups.length ?? 0} Blöcke`],
		["tasks", `${data?.tasks.length ?? 0} Blöcke`],
	]);
	const host = el(head, "div", "hv-auto-card is-top");
	if (data) renderNoteCard(host, { note, ...data }, index, env, side ? { backup: false, tasks: false } : opts);
	if (data && side) {
		// As the injector does it: a zero-height anchor at the top of the header, the column absolute in it.
		const anchor = document.createElement("div");
		anchor.className = "hv-auto-side";
		head.prepend(anchor);
		const col = el(anchor, "div", "hv-side-col");
		col.style.left = `${anchor.getBoundingClientRect().width + 32}px`;
		renderNoteCard(col, { note, ...data }, index, env, { app: false, energy: false, network: false, ha: false, compact: true });
	}
	const p = el(sizer, "div", "markdown-rendered");
	el(p, "p", { text: "Erfundene Beispieldaten für die Homelab Views. Der Text der Notiz folgt unter der Karte." });
	if (side) for (const t of NOTE_TEXT) el(p, t[0], { text: t[1] });
}

const NOTE_TEXT: ["h2" | "p", string][] = [
	["h2", "Zweck"],
	["p", "Docker-Host für die Beispiel-Stacks. Komodo deployt alle Stacks aus dem Repo, die Bind-Mounts liegen unter /srv/docker."],
	["p", "Neustarts laufen aus dem Gast, damit die Dirty-Bitmap für die inkrementellen PBS-Sicherungen erhalten bleibt."],
	["h2", "Wiederherstellung"],
	["p", "Volle VM aus PBS zurückspielen, danach den letzten restic-Stand der Bind-Mounts darüberlegen. Datenbanken kommen aus den Dumps."],
];

function block(title: string, lang: string, render: (c: HTMLElement) => void) {
	header(title, [["tags", "homelab, übersicht"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "p", { text: "Aus dem Frontmatter aller Notizen gerendert; nichts davon ist hier von Hand gepflegt." });
	const c = el(md, "div", `block-language-${lang}`);
	render(c);
}

const cards: Record<string, string> = {
	"card-vm": "Beispiel-VM.md",
	"card-app": "Beispiel-App.md",
	"card-pbs": "Beispiel-PBS.md",
	"card-firewall": "Beispiel-Firewall.md",
	"card-switch": "Beispiel-Switch.md",
	"card-gallery": "Beispiel-Galerie.md",
	"card-error": "Beispiel-Fehler.md",
	"card-game": "Beispiel-Gameserver.md",
	"card-cluster": "Beispiel-Cluster.md",
	"card-zigbee": "Beispiel-Zigbee.md",
	"card-energy": "Beispiel-PV-Anlage.md",
	"card-ha": "Beispiel-HA-Automationen.md",
	"card-ha-scripts": "Beispiel-HA-Skripte.md",
	"card-ha-registry": "Beispiel-HA-Benennung.md",
	"card-stoerung": "Beispiel-Stoerung.md",
	"card-alarmregeln": "Beispiel-Alarmregeln.md",
};

if (cards[view]) card(cards[view]);
else if (view.startsWith("monitoring-")) {
	const { opts } = monitoringOptions({ ansicht: view.slice("monitoring-".length) });
	block("Monitoring", "homelab-monitoring", (c) => renderMonitoring(c, index, env, opts, {}));
} else if (view === "card-vm-compact") card("Beispiel-VM.md", { compact: true });
else if (view === "card-vm-open") {
	card("Beispiel-VM.md", { compact: true });
	page.querySelectorAll<HTMLDetailsElement>("details.hv-row")[1].open = true;
} else if (view === "card-vm-side") card("Beispiel-VM.md", {}, true);
else if (view === "card-sso" || view === "card-sso-open") {
	card("Beispiel-SSO.md");
	if (view === "card-sso-open") page.querySelectorAll<HTMLDetailsElement>("details.hv-fold").forEach((d) => (d.open = true));
}
else if (view === "backups")
	block("Backup-Übersicht", "homelab-backups", (c) => renderBackups(c, index.backups, env, backupsOptions(null).opts, {}));
else if (view === "backups-flat")
	block("Backup-Übersicht", "homelab-backups", (c) =>
		renderBackups(c, index.backups, env, backupsOptions({ group: false }).opts, {}),
	);
else if (view === "schedule")
	block("Zeitplan", "homelab-schedule", (c) => renderSchedule(c, index.backups, env, scheduleOptions(null).opts, {}, index.tasks));
else if (view === "tasks")
	block("Geplante Aufgaben", "homelab-tasks", (c) => renderTasks(c, index.tasks, env, tasksOptions(null).opts, {}));
else if (view === "network")
	block("Netzwerk", "homelab-network", (c) => renderNetwork(c, index.network, index, env, networkOptions(null).opts, {}));
else if (view === "tree" || view === "tree-error") {
	const file = view === "tree" ? "Beispiel-Baum.md" : "Beispiel-Baum-Fehler.md";
	header(file.replace(/\.md$/, ""), [["tags", "beispiel"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "p", { text: "Baumansicht aus dem Codeblock homelab-tree; Einrückung ergibt den Baum, #/@/! setzen Farbe, Leser und Badges." });
	const params2 = new URLSearchParams(location.search);
	for (const t of __TREES__.filter((t) => t.path === file)) {
		const c = el(md, "div", "block-language-homelab-tree");
		const { header: head, body, bodyLine } = splitTreeSource(t.source);
		const { opts, problems } = treeOptions(head ? yaml.load(head) : null);
		optionNotice(c, problems, env);
		const state: Record<string, unknown> = {};
		if (params2.get("reader")) state.reader = params2.get("reader");
		if (params2.get("collapsed")) state.open = { "0": false };
		renderTree(c, parseTree(body, opts, bodyLine), opts, env, state);
	}
} else if (view === "flow" || view === "flow-error") {
	const file = params.get("file") ?? (view === "flow" ? "Beispiel-Fluss.md" : "Beispiel-Fluss-Fehler.md");
	header(file.replace(/\.md$/, ""), [["tags", "beispiel"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "p", { text: "Flussansicht aus dem Codeblock homelab-flow; Knoten je Zeile, Verbindungen mit ->, Gruppen durch Einrückung." });
	const jobs: Promise<void>[] = [];
	for (const f of __FLOWS__.filter((f) => f.path === file)) {
		const c = el(md, "div", "block-language-homelab-flow");
		const { header: head, body, bodyLine } = splitTreeSource(f.source);
		const { opts, problems } = flowOptions(head ? yaml.load(head) : null);
		optionNotice(c, problems, env);
		const state: Record<string, unknown> = {};
		if (params.get("focus")) state.focus = params.get("focus");
		jobs.push(renderFlow(c, parseFlow(body, opts, bodyLine), opts, env, state));
	}
	pending = Promise.all(jobs);
} else if (view === "learning" || view === "learning-plain") {
	const note = __LEARNING__.find((n) => n.path === (params.get("file") ?? "Beispiel-Lernen.md"))!;
	page.classList.add("learning");
	learningNote(note.path.replace(/\.md$/, ""), note.text);
	if (view === "learning") sizer.querySelectorAll<HTMLElement>("table").forEach((t) => decorateLearningTable(t));
} else if (view === "ha")
	block("Home Assistant", "homelab-ha", (c) => renderHa(c, index.ha, index, env, haOptions(null).opts, {}));
else if (view === "ha-matrix")
	block("Home Assistant", "homelab-ha", (c) => renderHa(c, index.ha, index, env, haOptions({ show: ["matrix", "table"], group: "category", kind: "automation" }).opts, {}));
else if (view === "ha-deviations")
	block("Abweichungen", "homelab-ha", (c) => renderHa(c, index.ha, index, env, haOptions({ deviations: true, group: "none" }).opts, {}));
else if (view === "firewall" || view === "firewall-app") {
	const file = params.get("file") ?? (view === "firewall" ? "Beispiel-Firewall-Regeln.md" : "Beispiel-App.md");
	header(file.replace(/\.md$/, ""), [["tags", "beispiel"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "p", { text: "Firewall-Regeln aus Codeblöcken homelab-firewall: mit Regelzeilen die Regeln dieser Stelle, ohne die Sammelkarte." });
	const records: FwBlockRecord[] = [];
	for (const t of __TEXTS__)
		for (const b of findFirewallBlocks(t.text)) {
			const { header: head, body, bodyLine } = splitFirewallSource(b.source);
			if (!hasFirewallRules(body)) continue;
			const { opts, problems } = firewallOptions(head ? yaml.load(head) : null, false);
			records.push({ path: t.path, line: b.line, heading: b.heading, opts, problems, parsed: parseFirewall(body, opts, bodyLine) });
		}
	const collection = collectFirewall(records);
	const own = __TEXTS__.find((t) => t.path === file);
	for (const b of own ? findFirewallBlocks(own.text) : []) {
		if (b.heading) el(md, "h2", { text: b.heading });
		const c = el(md, "div", "block-language-homelab-firewall");
		const { header: head, body, bodyLine } = splitFirewallSource(b.source);
		const isView = !hasFirewallRules(body);
		const { opts, problems } = firewallOptions(head ? yaml.load(head) : null, isView);
		optionNotice(c, problems, env);
		if (isView) renderFirewallView(c, collection, index, env, opts, {});
		else {
			const parsed = parseFirewall(body, opts, bodyLine);
			renderFirewallBlock(c, parsed.rules, parsed.issues, index, env, opts, {});
		}
	}
} else if (view === "tables" || view.startsWith("table-")) {
	const only = view === "tables" ? undefined : `homelab-${view.slice("table-".length)}`;
	const file = params.get("file") ?? "Beispiel-Tabellen.md";
	header(file.replace(/\.md$/, ""), [["tags", "beispiel"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "p", { text: "Tabellenkarten: je Zeile ein Eintrag, Zellen mit | getrennt; ersetzen wiederkehrende Tabellen der Doku." });
	for (const t of __TABLES__.filter((t) => t.path === file && (!only || t.lang === only))) {
		const kind = tableKind(t.lang)!;
		if (t.heading) el(md, "h2", { text: t.heading });
		const c = el(md, "div", `block-language-${t.lang}`);
		const { header: head, body, bodyLine } = splitTreeSource(t.source);
		const { opts, problems } = tableOptions(kind, head ? yaml.load(head) : null);
		optionNotice(c, problems, env);
		const state: Record<string, unknown> = {};
		if (params.get("access")) state.access = params.get("access");
		renderTable(c, parseTable(kind, body, opts, bodyLine), opts, env, state, { self: noteRef(file), data: (p) => index.byNote.get(p) });
	}
	if (params.get("open")) page.querySelectorAll<HTMLDetailsElement>("details.hv-tb-tool").forEach((d, i) => (d.open = i < Number(params.get("open"))));
} else if (view === "energy")
	block("Energiegeräte", "homelab-energy", (c) => renderEnergy(c, index.energy, index, env, energyOptions(null).opts, {}));

else if (view === "nav") {
	// Doku-Navigation in a side panel; links named "… (fehlt)" do not resolve, the active note is authentik.
	const leaf = el(page, "div", "workspace-leaf-content hv-harness-leaf");
	const content = el(leaf, "div", "view-content hv-nav-view");
	const sets = sortSets(__NAVS__.map((n) => parseNav(n.text, n.path)));
	const state: NavState = { filter: params.get("filter") ?? "" };
	const resolve = (t: string) => (t.includes("(fehlt)") ? undefined : t);
	const navEnv = {
		prefix: "hv",
		icon: env.icon,
		resolve: (l: { target: string }) => resolve(l.target),
		open: () => {},
		edit: () => {},
	};
	expandTo(sets[0], "authentik", state, (l) => resolve(l.target));
	expandTo(sets[0], "k3s-Update von Hand", state, (l) => resolve(l.target));
	const draw = () => renderNavPanel(content, { sets, activePath: "authentik" }, state, navEnv, () => {});
	draw();
}
else if (view === "bildprompt") {
	// Two bildprompt blocks as SongBlock renders them: YAML with fields and result, then plain text.
	header("Beispiel-Persona", [["tags", "musik · persona · beispiel"], ["status", "entwurf"]]);
	const md = el(sizer, "div", "markdown-rendered");
	const pRec = __RECORDS__.find((r) => r.path === "Beispiel-Persona.md");
	const p = pRec ? parsePersona(pRec.frontmatter?.[PERSONA_KEY]).persona : undefined;
	const personaRef = p ? { name: p.name, target: noteRef(pRec!.path), thumb: p.bild ? env.image!(p.bild) : undefined } : undefined;
	el(md, "h2", { text: "Avatar · Entwurf 2" });
	const yamlSrc = `titel: Avatar Entwurf 2
zweck: Avatar
format: "3:2"
werkzeug: ChatGPT
status: gewählt
persona: "[[Beispiel-Persona]]"
prompt: |-
  Original anime VTuber reference sheet for the radio singer Rin Aokaze, age 22. Landscape 3:2, plain charcoal grey studio backdrop. Exactly two matching illustrations of the same character: left a complete front view with margin around head and shoes, right a larger close-up from waist to head. Teal bob with rust streaks, headphones with a small antenna, oversized petrol jacket with a rust signal stripe.
negativ: lettering, labels, watermark, extra limbs
bilder:
  - "[[Beispiel-Persona.svg]]"
  - "[[Beispiel-Album.svg]]"`;
	const a = parseImagePrompt(yaml.load(yamlSrc), yamlSrc);
	renderImagePrompt(el(md, "div", "block-language-bildprompt"), a.block, a.issues, "Beispiel-Persona", env, personaRef, a.block.bilder.map((link) => ({ link, img: env.image!(link) })));
	el(md, "h2", { text: "Avatar · Entwurf 1" });
	const plainSrc = "Create a polished original anime-style character sheet for the radio singer Rin Aokaze. Landscape 3:2, plain flat dark charcoal grey background. Exactly TWO matched drawings of the same young woman side by side.";
	const b = parseImagePrompt(undefined, plainSrc);
	renderImagePrompt(el(md, "div", "block-language-bildprompt"), b.block, b.issues, "Beispiel-Persona", env);
}
else if (view === "diskografie") {
	// The diskografie block in the persona note: releases from notes with albumkarte (here invented).
	header("Beispiel-Persona", [["tags", "musik · persona · beispiel"], ["persona", "{…}"], ["status", "entwurf"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "h2", { text: "Diskografie" });
	const albumRec = __RECORDS__.find((r) => r.path === "Beispiel-Album.md")!;
	const rel = (path: string, raw: Record<string, unknown>, songs: number): Release => ({
		path,
		name: path.replace(/\.md$/, ""),
		album: parseAlbum(raw).album!,
		interpretPath: "Beispiel-Persona.md",
		songs,
	});
	const releases = [
		rel("Beispiel-Album.md", { ...(albumRec.frontmatter?.[ALBUM_KEY] as Record<string, unknown>), erschienen: "2027-03-01" }, 5),
		rel("_EP Between Stations.md", { titel: "Between Stations", typ: "ep", interpret: "[[Beispiel-Persona]]", erschienen: "2026-10-04", kurz: "Vier Songs zwischen zwei Sendern, bevor das Album kam." }, 4),
		rel("_Single Night Frequency.md", { titel: "Night Frequency", typ: "single", interpret: "[[Beispiel-Persona]]", cover: "[[Beispiel-Persona.svg]]", erschienen: "2026-11-20", status: "fertig" }, 1),
		rel("_Single Sign-Off.md", { titel: "Sign-Off", typ: "single", interpret: "[[Beispiel-Persona]]", status: "entwurf" }, 1),
	];
	const groups = discography("Beispiel-Persona.md", "Rin Aokaze", releases);
	renderDiscography(
		el(md, "div", "block-language-diskografie"),
		"Rin Aokaze",
		groups,
		(path) => {
			const r = releases.find((x) => x.path === path);
			return { target: noteRef(path), cover: r?.album.cover ? env.image!(r.album.cover) : undefined };
		},
		[],
		env,
	);
	el(md, "p", { text: "Die Karte sammelt jede Notiz mit albumkarte, deren interpret auf diese Persona zeigt, und ordnet sie nach typ." });
}
else if (view === "trackliste") {
	header("_Album STATIC BLOOM", [["tags", "musik · album · beispiel"], ["albumkarte", "{…}"], ["status", "entwurf"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "h2", { text: "Trackliste" });
	const src = `spalten: [Akt, Rolle]
tracks:
  - abschnitt: "ACT I · ON AIR"
  - song: "[[Between Stations]]"
    Akt: I
    Rolle: "Rauschen zwischen zwei Sendern, „Is anyone there?“"
  - song: "[[Beispiel-Song]]"
    Akt: I
    Rolle: Die erste klare Stimme
  - abschnitt: "ACT II · DEAD CHANNEL"
    text: Der Sender verstummt
  - song: "[[Night Frequency]]"
    Akt: II
    Rolle: Sie sendet selbst
  - song: "[[Dead Channel]]"
    Akt: II
  - song: "[[Sign-Off]]"
    titel: "Sign-Off (Outro)"
    Akt: II
    Rolle: Sendeschluss, die Schleife beginnt von vorn`;
	const { list, issues } = parseTracklist(yaml.load(src));
	const known = new Set(["Beispiel-Song", "Between Stations", "Night Frequency", "Dead Channel"]);
	const status = new Map<string, string>([["Beispiel-Song.md", "rc"], ["Between Stations.md", "entwurf"]]);
	const box = el(md, "div", "block-language-trackliste");
	const draw = () => {
		box.replaceChildren();
		renderTracklist(box, list, "STATIC BLOOM", (l) => (known.has(l) ? noteRef(`${l}.md`) : undefined), issues, env, {
			status: (t) => status.get(t.path),
			toggle: (t) => {
				const fm: Record<string, unknown> = { status: status.get(t.path) };
				status.set(t.path, toggleRc(fm));
				draw();
			},
		});
	};
	draw();
	el(md, "p", { text: "Spalten frei wählbar: jede weitere Angabe am Song wird eine Spalte, spalten legt Reihenfolge und Auswahl fest." });
}
else if (view.startsWith("songkarte-")) {
	// songkarte-side (wide window, suno card below), songkarte-top, songkarte-row (phone, folded), songkarte-row-open.
	const { card, issues } = parseSongCard(
		yaml.load(`
art: [Opener, Ballade]
kurz: Ein Sender, den nur sie hören kann.
beschreibung: |-
  Der Song eröffnet das Album: leise, fast nur Stimme und Rauschen. Der Refrain kippt in den Scream,
  das Rauschen bleibt bis in den nächsten Track stehen.
tempo: 78 BPM
tonart: d-Moll
dauer: "3:42"
vorgänger: "[[Beispiel-Song (v2)|Fassung v2]]"
analyse: [[Nirgendwo]]
quelle: Skizze aus https://example.org/notiz, Album [[Beispiel-Album|STATIC BLOOM]]
verbindungen:
  - song: "[[Between Stations]]"
    art: Übergang
    notiz: Rauschen läuft durch, kein Schnitt
  - song: "[[Sign-Off]]"
    art: Callback
    notiz: gleiche Zeile „Is this thing on?“ am Albumende
revisionen:
  - version: 2
    datum: 2026-12-17
    notiz: Bridge gekürzt, Countdown statt Strophe
  - version: 1
    datum: 2026-12-10
    notiz: erste Fassung
notizen:
  - Scream erst im zweiten Chorus
  - Live-Fassung mit Akustikgitarre denkbar
abschnitte:
  Idee: Radio als Bild für jemanden, der nur nachts erreichbar ist.
`),
	);
	const head = header("Beispiel-Song", [["tags", "musik · lyrics · suno · beispiel"], ["album", "STATIC BLOOM"], ["track", "1"], ["version", "3"], ["status", "entwurf"], ["songkarte", "{…}"]]);
	const pRec = __RECORDS__.find((r) => r.path === "Beispiel-Persona.md");
	const p = pRec ? parsePersona(pRec.frontmatter?.[PERSONA_KEY]).persona : undefined;
	const interpret = p ? { name: p.name, target: noteRef(pRec!.path), thumb: p.bild ? env.image!(p.bild) : undefined } : undefined;
	const ctx = {
		title: "Beispiel-Song",
		version: "3",
		status: "entwurf",
		track: "1",
		album: { text: "STATIC BLOOM", target: noteRef("Beispiel-Album.md") },
		interpret,
		revisions: revisionList("3", card!.revisionen, archivedVersions("Beispiel-Song", ["_archive/Beispiel-Song (v2).md", "_archive/Beispiel-Song (v1).md"])).map((r) => ({ ...r, target: r.path ? noteRef(r.path) : undefined })),
		out: card!.verbindungen.map((conn) => ({ conn, target: conn.song.link === "Sign-Off" ? noteRef("Sign-Off.md") : noteRef(`${conn.song.link}.md`) })),
		in: [{ from: noteRef("Dead Channel.md"), title: "Dead Channel", art: "Reprise", notiz: "greift den Refrain auf" }],
	};
	if (card && view === "songkarte-side") {
		const anchor = document.createElement("div");
		anchor.className = "hv-auto-side";
		head.prepend(anchor);
		const col = el(anchor, "div", "hv-side-col");
		col.style.left = `${anchor.getBoundingClientRect().width + 32}px`;
		renderSongCard(col, card, issues, env, "side", ctx);
	} else if (card) {
		const host = el(head, "div", "hv-auto-card is-top");
		renderSongCard(host, card, issues, env, view.startsWith("songkarte-row") ? "row" : "top", ctx);
		if (view === "songkarte-row-open") page.querySelectorAll<HTMLDetailsElement>("details.hv-pe").forEach((d) => (d.open = true));
	}
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "p", { text: "Erfundener Beispiel-Song. Der Steckbrief steht im Frontmatter unter songkarte; Album, Track, Version und Status kommen aus den Eigenschaften der Notiz." });
	el(md, "h2", { text: "Lyrics" });
	el(md, "p", { text: "(lyrics- und suno-Block)" });
}
else if (view.startsWith("album-")) {
	// album-side (wide window), album-top, album-row (phone, folded), album-row-open.
	const rec = __RECORDS__.find((r) => r.path === "Beispiel-Album.md")!;
	const { album, issues } = parseAlbum(rec.frontmatter?.[ALBUM_KEY]);
	const head = header("_Album STATIC BLOOM", [["tags", "musik · album · beispiel"], ["albumkarte", "{…}"], ["status", "entwurf"]]);
	const cover = album?.cover ? env.image!(album.cover) : undefined;
	const pRec = __RECORDS__.find((r) => r.path === "Beispiel-Persona.md");
	const p = pRec ? parsePersona(pRec.frontmatter?.[PERSONA_KEY]).persona : undefined;
	const interpret = p ? { name: p.name, target: noteRef(pRec!.path), thumb: p.bild ? env.image!(p.bild) : undefined } : undefined;
	// As CardInjector does with the notes next to the album note (invented songs).
	const song = (name: string, fm: Record<string, unknown>) => ({ path: `${name}.md`, name, album: "STATIC BLOOM", ...fm });
	const tracks = albumTracks(
		album?.titel ?? "",
		"_Album STATIC BLOOM",
		[
			song("Beispiel-Song", { version: 2 }),
			song("Between Stations", { version: 1 }),
			song("Night Frequency", { version: 3, status: "fertig" }),
			song("Night Frequency (v2)", { status: "ersetzt" }),
			song("Dead Channel", { version: 1 }),
			song("Sign-Off", { version: 1 }),
		],
		["Between Stations", "Beispiel-Song", "Night Frequency", "Dead Channel", "Sign-Off"],
	);
	if (album && view === "album-side") {
		const anchor = document.createElement("div");
		anchor.className = "hv-auto-side";
		head.prepend(anchor);
		const col = el(anchor, "div", "hv-side-col");
		col.style.left = `${anchor.getBoundingClientRect().width + 32}px`;
		renderAlbum(col, album, issues, env, "side", tracks, cover, interpret);
	} else if (album) {
		const host = el(head, "div", "hv-auto-card is-top");
		renderAlbum(host, album, issues, env, view.startsWith("album-row") ? "row" : "top", tracks, cover, interpret);
		if (view === "album-row-open") page.querySelectorAll<HTMLDetailsElement>("details.hv-pe").forEach((d) => (d.open = true));
	}
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "p", { text: "Erfundenes Beispiel-Album. Die Albumkarte steht im Frontmatter unter albumkarte, die Trackliste kommt aus den Songnotizen im selben Ordner." });
	el(md, "h2", { text: "Trackliste und Bogen" });
	el(md, "p", { text: "Hier bleibt die ausführliche Tabelle mit Akten, Rollen im Bogen und Hörfassungen, wie sie die Albumnotizen heute haben." });
}
else if (view.startsWith("persona-")) {
	// persona-side (wide window), persona-top, persona-row (phone, folded), persona-row-open.
	const rec = __RECORDS__.find((r) => r.path === "Beispiel-Persona.md")!;
	const { persona, issues } = parsePersona(rec.frontmatter?.[PERSONA_KEY]);
	const head = header("Beispiel-Persona", [["tags", "musik · persona · beispiel"], ["persona", "{…}"], ["status", "entwurf"]]);
	const img = persona?.bild ? env.image!(persona.bild) : undefined;
	if (persona && view === "persona-side") {
		const anchor = document.createElement("div");
		anchor.className = "hv-auto-side";
		head.prepend(anchor);
		const col = el(anchor, "div", "hv-side-col");
		col.style.left = `${anchor.getBoundingClientRect().width + 32}px`;
		renderPersona(col, persona, issues, env, "side", img);
	} else if (persona) {
		const host = el(head, "div", "hv-auto-card is-top");
		renderPersona(host, persona, issues, env, view.startsWith("persona-row") ? "row" : "top", img);
		if (view === "persona-row-open") page.querySelectorAll<HTMLDetailsElement>("details.hv-pe").forEach((d) => (d.open = true));
	}
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "p", { text: "Erfundene Beispiel-Persona. Der Steckbrief steht im Frontmatter unter persona." });
	el(md, "h2", { text: "Kernidee" });
	el(md, "p", { text: "Rin sendet auf einer Frequenz, die es offiziell nicht gibt. Wer sie hört, ist schon zu nah dran. Jede Strophe ist ein Sender, den man nur nachts empfängt; der Refrain ist das Rauschen dazwischen." });
	el(md, "h2", { text: "Bildwelt" });
	el(md, "p", { text: "Radios, Antennen, Rückkopplung, Senderwechsel, Störgeräusche, leere Autobahnen bei Nacht." });
} else if (view === "lyrics-analyse") {
	// The lyrics card with rhyme scheme and syllables switched on.
	const note = __SONGS__.find((s) => s.path === "Beispiel-Song.md")!;
	header("Beispiel-Song", [["tags", "musik · lyrics · suno · beispiel"], ["status", "entwurf"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "h2", { text: "Lyrics" });
	renderLyrics(el(md, "div", "block-language-lyrics"), findLyrics(note.text) ?? "", "Beispiel-Song", env, "Rin Aokaze", { gliederung: true, metatags: true, reim: true, silben: true, anmerkungen: false, klang: false, betonung: false });
} else if (view === "lyrics-klang" || view === "lyrics-tags" || view === "lyrics-betonung") {
	// Analysis layers (impure rhyme, sound groups, stilmittel, stress) and direction tags inside a stanza.
	header("Nachtfahrt", [["tags", "musik · lyrics · beispiel"], ["status", "entwurf"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "h2", { text: "Lyrics" });
	const text = `[Intro - rain, synth pad]

[Instrumental - bass enters]

[Verse 1 - close, dry]

I drive until the engine's tired
I wait until the radio dies
[Drums enter]
Every TV shows the same
Every mirror tells me lies

[Whisper]

Stay.

[Explosive scream]

I TURN THE KEY AND LEAVE IT ON

[Hook]

Not a single car is passing
Not a single light is on
Somebody look
Somebody see me
Somebody tell me I'm not gone

[End]`;
	const { notes } = parseLyricsNotes(
		yaml.load(`
anmerkungen:
  - id: a1
    zeile: Not a single car is passing
    bis: Not a single light is on
    art: stilmittel
    typ: Anapher
    notiz: „Not a single“ zweimal am Zeilenanfang
  - id: a2
    zeile: Somebody look
    bis: Somebody tell me I'm not gone
    art: stilmittel
    typ: Steigerung
    notiz: look → see me → tell me
    von: claude
  - id: a3
    zeile: Not a single car is passing
    stelle: single car
    art: stilmittel
    typ: Alliteration
klang:
  - id: k1
    art: Assonanz
    laut: /aɪ/
    stellen:
      - { zeile: I drive until the engine's tired, stelle: drive }
      - { zeile: I drive until the engine's tired, stelle: tired }
      - { zeile: I wait until the radio dies, stelle: dies }
      - { zeile: Every mirror tells me lies, stelle: lies }
  - id: k2
    art: Binnenreim
    stellen:
      - { zeile: I drive until the engine's tired, stelle: drive }
      - { zeile: I wait until the radio dies, stelle: wait }
  - id: k3
    art: Lautfolge
    laut: /ɪŋ/
    stellen:
      - { zeile: Not a single car is passing, stelle: ing, treffer: 2 }
      - { zeile: Not a single car is passing, stelle: ing }
  - id: k4
    art: Alliteration
    laut: /s/
    stellen:
      - { zeile: Not a single car is passing, stelle: single }
      - { zeile: Somebody see me, stelle: S }
      - { zeile: Somebody see me, stelle: s, treffer: 1 }
betonung:
  - { zeile: Every TV shows the same, silben: [T|V] }
`),
	);
	const log = (...a: unknown[]) => console.log("[edit]", ...a);
	const edit = { annotate: log, edit: log, accept: log, setStatus: log, remove: log, section: log, rhyme: log, connect: log, sound: log, stress: log, syllables: log };
	const tags = view === "lyrics-tags";
	const onlyStress = view === "lyrics-betonung";
	renderLyrics(el(md, "div", "block-language-lyrics"), text, "Nachtfahrt", env, "Rin Aokaze", { gliederung: true, metatags: false, reim: true, silben: false, anmerkungen: !tags && !onlyStress, klang: !tags && !onlyStress, betonung: !tags }, undefined, tags ? undefined : notes, edit);
} else if (view === "lyrics-gesungen" || view === "suno-prompt") {
	// 1.28.0: sung version (LRC times, take, differences to the prompt) and the prompt in the Suno card.
	header("Nachtfahrt", [["tags", "musik · lyrics · beispiel"], ["status", "entwurf"]]);
	const md = el(sizer, "div", "markdown-rendered");
	const promptText = `[Verse 1 - close, dry]
I drive until the engine's tired
I wait until the radio dies
[Whisper]
Stay.

[Hook]
Not a single car is passing
Not a single light is on
Somebody look`;
	const sung = `[00:12.40] I drive until the engine's tired
[00:15.90] I wait until the radio dies
[00:19.20] Stay.
[00:21.00] (stay, stay)

[00:24.10] Not a single car is passing
[00:27.30] Not a single light is on
[00:30.00] Not a single light is on`;
	const log = (...a: unknown[]) => console.log("[edit]", ...a);
	const edit = { annotate: log, edit: log, accept: log, setStatus: log, remove: log, section: log, rhyme: log, connect: log, sound: log, stress: log, syllables: log };
	if (view === "lyrics-gesungen") {
		el(md, "h2", { text: "Lyrics" });
		const actions = { fromPrompt: log, toPrompt: log, importLrc: log, exportLrc: log, newTake: log, saveTimes: log };
		renderLyrics(el(md, "div", "block-language-lyrics"), sung, "Nachtfahrt", env, "Rin Aokaze", { gliederung: false, metatags: false, reim: true, zeiten: true, abweichungen: true }, undefined, undefined, edit, [], {
			prompt: promptText,
			take: "a1b2",
			chosenTake: "c3d4",
			actions,
			audioUrl: "data:audio/mpeg;base64,",
			audioName: "Nachtfahrt take 2.mp3",
		});
	} else {
		const { notes } = parseLyricsNotes(
			yaml.load(`
anmerkungen:
  - id: a1
    zeile: Somebody look
    stelle: look
    art: vorschlag
    ersatz: look at me
    status: offen
`),
		);
		const { block, issues } = parseSuno({ style: "dark synth-pop, close female vocals", exclude: "male vocals", model: "v5", text: promptText, "text-stand": "generiert", "voice-id": "rin-v2", "take-id": "c3d4", referenz: "https://suno.com/song/c3d4", voice: "f29c2330-e517-4afb", "takes-b": "[[Beispiel-Song]], siehe https://suno.com/song/b9ad" });
		const box = el(md, "div", "block-language-suno");
		renderSuno(box, block, issues, "Nachtfahrt", { text: promptText, own: true }, env, { name: "Rin Aokaze" }, { notes, issues: [], edit, view: { anmerkungen: true } }, { url: "https://suno.com/song/c3d4" });
		box.querySelectorAll<HTMLDetailsElement>("details.hv-sg-lyrics").forEach((x) => (x.open = true));
	}
} else if (view === "lyrics-anmerkungen") {
	// The lyrics card with annotations, a manual section and manual rhymes, editable.
	const note = __SONGS__.find((s) => s.path === "Beispiel-Song.md")!;
	header("Beispiel-Song", [["tags", "musik · lyrics · suno · beispiel"], ["status", "entwurf"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "h2", { text: "Lyrics" });
	const { notes } = parseLyricsNotes(
		yaml.load(`
anmerkungen:
  - id: a1
    zeile: That nobody sells
    stelle: nobody sells
    art: vorschlag
    ersatz: no one can sell
    notiz: klingt runder
    status: offen
    datum: 2026-12-18
  - id: a2
    zeile: Between the weather report
    art: kommentar
    notiz: Silben zu viel für die Melodie
    status: offen
  - id: a3
    zeile: Why do you stay?
    stelle: stay
    art: vorschlag
    ersatz: stay awake
    status: offen
    von: claude
  - id: a4
    zeile: Good night.
    art: kommentar
    notiz: lieber flüstern
    status: erledigt
gliederung:
  - zeile: Nine, eight, seven
    teil: Countdown
reime:
  - zeile: Lost the signal
    reim: "-"
`),
	);
	const log = (...a: unknown[]) => console.log("[edit]", ...a);
	const edit = { annotate: log, edit: log, accept: log, setStatus: log, remove: log, section: log, rhyme: log, connect: log, sound: log, stress: log, syllables: log };
	renderLyrics(el(md, "div", "block-language-lyrics"), findLyrics(note.text) ?? "", "Beispiel-Song", env, "Rin Aokaze", { gliederung: true, metatags: false, reim: true, silben: false, anmerkungen: true, klang: false, betonung: false }, undefined, notes, edit);
	el(md, "h2", { text: "Anmerkungen" });
	renderAnnotationsBlock(el(md, "div", "block-language-annotationen"), notes, [], true, env);
} else if (view === "song" || view === "song-open" || view === "song-side") {
	// suno and lyrics blocks of Beispiel-Song.md, as the plugin's SongBlock renders them.
	const note = __SONGS__.find((s) => s.path === "Beispiel-Song.md")!;
	const songHead = header("Beispiel-Song", [["tags", "musik · lyrics · suno · beispiel"], ["status", "entwurf"]]);
	const md = el(sizer, "div", "markdown-rendered");
	el(md, "p", { text: "Erfundener Beispiel-Song. Suno- und Lyrics-Karte lesen denselben lyrics-Block." });
	const sunoSrc = findCodeBlocks(note.text, "suno")[0];
	const { block, issues } = parseSuno(yaml.load(sunoSrc));
	const lyrics = findLyrics(note.text);
	const rec = __RECORDS__.find((r) => r.path === `${block.persona}.md`);
	const p = rec ? parsePersona(rec.frontmatter?.[PERSONA_KEY]).persona : undefined;
	const personaRef = p ? { name: p.name, target: noteRef(rec!.path), thumb: p.bild ? env.image!(p.bild) : undefined } : undefined;
	el(md, "h2", { text: "Suno" });
	// As SongBlock does: only the note's first suno block carries hv-sg-first.
	const inline = el(md, "div", "block-language-suno hv-sg-first");
	el(inline, "div", { cls: "hv-root hv-sg-aside", text: "Suno-Prompt: rechts neben dem Text." });
	renderSuno(inline, block, issues, "Beispiel-Song", { text: lyrics }, env, personaRef);
	if (view === "song-side") {
		// As CardInjector does: the card in the side column, the inline block only a hint.
		page.classList.add("hv-suno-aside");
		const anchor = document.createElement("div");
		anchor.className = "hv-auto-side";
		songHead.prepend(anchor);
		const col = el(anchor, "div", "hv-side-col");
		col.style.left = `${anchor.getBoundingClientRect().width + 32}px`;
		renderSuno(el(col, "div", "hv-side-suno"), block, issues, "Beispiel-Song", { text: lyrics }, env, personaRef);
	}
	el(md, "h2", { text: "Lyrics" });
	renderLyrics(el(md, "div", "block-language-lyrics"), lyrics ?? "", "Beispiel-Song", env, personaRef?.name);
	if (view === "song-side") {
		// A second suno block stays in the text (only the first moves to the side column).
		el(md, "h2", { text: "Zweiter Klangversuch" });
		renderSuno(el(md, "div", "block-language-suno"), { ...block, title: "Beispiel-Song (zweiter Versuch)" }, issues, "Beispiel-Song", { text: lyrics }, env, personaRef);
	}
	if (view === "song-open") page.querySelectorAll<HTMLDetailsElement>("details.hv-sg-lyrics").forEach((d) => (d.open = true));
	el(md, "h2", { text: "Notizen" });
	el(md, "p", { text: "Der Refrain kommt zweimal; Suno wiederholt ihn auch ohne zweiten Block." });
}
void pending.then(() => document.body.setAttribute("data-ready", "1"));
