// Prüft alle Frontmatter-Blöcke (network-flow, backup, tasks, app, energy, ha, ha-registry, monitoring, stoerung, alarmregeln) im Vault mit dem Kern
// des Plugins Homelab Views, dazu alle Codeblöcke homelab-tree, homelab-flow, homelab-firewall und die Tabellenkarten
// (homelab-toc, -facts, -fields, -tools, -parts, -versions, -steps, -compare, -decisions, -problems, -commands) und jede _nav.md. Aufruf:
//   HV_PLUGIN=<Pfad zum Checkout von obsidian-homelab-views> node validate_vault.mjs <vault-root oder homelab-docs/docs> [--overlaps]
// Voraussetzung im Plugin-Checkout: npm ci && npm test (erzeugt build/test/core.mjs).
// Mit HV_GITOPS=<Pfad zum Checkout von gitops-homelab> zusätzlich: Alarmregeln-Katalog gegen rules.yaml der App monitoring
// (Namen, Stufen, Annotation doku = Notiz des Störungsfalls) und gegen die Gatus-Checks (Name und Gruppe).
// Letzte Zeile muss "issues 0" zeigen. Ordner _privat/_private werden übersprungen.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const plugin = path.resolve(process.env.HV_PLUGIN ?? "obsidian-homelab-views");
const { default: yaml } = await import(pathToFileURL(path.join(plugin, "node_modules/js-yaml/dist/js-yaml.mjs")).href);
const core = await import(pathToFileURL(path.join(plugin, "build/test/core.mjs")).href);
function headingsOf(text) {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/, "");
  const out = []; let fence = null;
  for (const line of body.split(/\r?\n/)) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) { if (!fence) fence = f[1]; else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; continue; }
    if (fence) continue;
    const h = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (h && h[1]) out.push(h[1]);
  }
  return out;
}
const arg = process.argv[2];
if (!arg) { console.error("Aufruf: HV_PLUGIN=<plugin> node validate_vault.mjs <vault-root|homelab-docs/docs> [--overlaps]"); process.exit(2); }
const docs = arg.endsWith("homelab-docs/docs") ? arg : path.join(arg, "homelab-docs/docs");
const root = path.resolve(docs, "../..");
const recs = [];
let issues = 0;
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  if (e.name.startsWith("_priv")) continue;
  const p = path.join(d, e.name);
  if (e.isDirectory()) walk(p); else if (e.name.endsWith(".md")) {
    const t = fs.readFileSync(p, "utf8"); const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(t);
    let fm = null; try { fm = m ? yaml.load(m[1]) : null; } catch (err) { issues++; console.log("YAML", p, err.message); }
    // ha-Einträge verlinken auf Überschriften der Notiz (wie im metadataCache: außerhalb von Codeblöcken)
    recs.push({ path: path.relative(root, p), frontmatter: fm, ...(fm && fm.ha !== undefined ? { headings: headingsOf(t) } : {}) });
  } } };
walk(docs);
const idx = core.buildIndex(recs);
// ha: Abweichungen des Live-Stands von den Benennungsregeln (Name, Altkategorie, Raum vor Funktion, ohne Labels)
// stehen als ABWEICHUNG da und zählen nicht als Issue; sie verschwinden, wenn HA korrigiert oder legacy-name gesetzt ist.
let deviations = 0;
for (const e of [...idx.backups, ...idx.network, ...(idx.tasks ?? []), ...(idx.apps ?? []), ...(idx.energy ?? []), ...(idx.ha ?? []), ...(idx.haRegistries ?? []), ...(idx.monitoring ?? []), ...(idx.stoerungen ?? []), ...(idx.alarmregelnAll ?? [])]) for (const i of e.issues) {
  if (i.deviation) { deviations++; console.log("ABWEICHUNG", e.note.path, i.field, i.message ?? ""); continue; }
  issues++; console.log("ISSUE", e.note.path, i.field, i.message ?? "");
}
// Ohne Prüfgrundlage werden Bereich, Kategorie und Labels der ha-Einträge nicht geprüft (Hinweis, kein Issue).
if ((idx.ha ?? []).length && !idx.haRegistry && !(idx.haRegistries ?? []).length) console.log("HINWEIS keine Notiz mit ha-registry: Bereich, Kategorie und Labels der ha-Einträge ungeprüft");
for (const i of (idx.issues ?? [])) { issues++; console.log("ISSUE", JSON.stringify(i)); }
// Abgleich mit gitops-homelab (nur mit HV_GITOPS): Regeln und Gatus-Checks wie im Repo, doku zeigt auf den Fall.
let gitopsRules = 0;
if (process.env.HV_GITOPS && idx.alarmregeln) {
  const g = path.resolve(process.env.HV_GITOPS);
  const reg = idx.alarmregeln; const at = reg.note.path;
  const bad = (field, msg) => { issues++; console.log("ISSUE", at, field, msg); };
  const live = new Map();
  for (const doc of yaml.loadAll(fs.readFileSync(path.join(g, "apps/k3s/monitoring/manifests/rules.yaml"), "utf8"))) {
    for (const text of Object.values(doc?.data ?? {})) {
      for (const grp of yaml.load(text)?.groups ?? []) for (const r of grp.rules ?? []) {
        if (!r.alert) continue;
        const e = live.get(r.alert) ?? { stufen: new Set(), doku: new Set() };
        if (r.labels?.severity) e.stufen.add(r.labels.severity);
        e.doku.add(r.annotations?.doku ?? "");
        live.set(r.alert, e);
      }
    }
  }
  gitopsRules = live.size;
  const faelle = new Map(idx.stoerungen.map((s) => [s.note.path.replace(/\.md$/, ""), s]));
  reg.block.regeln.forEach((r, i) => {
    const e = live.get(r.name);
    if (!e) { if (r.quelle !== "extern") bad(`alarmregeln.regeln[${i}]`, `Regel ${r.name} fehlt in rules.yaml`); return; }
    const want = [...e.stufen].sort().join(", "); const have = [...r.stufen].sort().join(", ");
    if (want !== have) bad(`alarmregeln.regeln[${i}].stufen`, `${r.name}: rules.yaml hat ${want}, Katalog ${have}`);
    for (const d of e.doku) {
      if (!d) { bad(`alarmregeln.regeln[${i}]`, `${r.name}: Annotation doku fehlt in rules.yaml`); continue; }
      const s = faelle.get(d);
      if (!s) bad(`alarmregeln.regeln[${i}]`, `${r.name}: doku ${d} ist kein Störungsfall`);
      else if (!(s.block.alarme ?? []).includes(r.name)) bad(`alarmregeln.regeln[${i}]`, `${r.name}: doku ${d} nennt die Regel nicht unter alarme`);
    }
  });
  const known = new Set(reg.block.regeln.map((r) => r.name));
  for (const name of live.keys()) if (!known.has(name)) bad("alarmregeln.regeln", `Regel ${name} aus rules.yaml fehlt im Katalog`);
  const gatus = yaml.load(fs.readFileSync(path.join(g, "apps/k3s/gatus/manifests/config.yaml"), "utf8"));
  const groupOf = new Map((gatus?.endpoints ?? []).map((e) => [e.name, e.group]));
  for (const [name, group] of groupOf) {
    const k = idx.gatusGruppe.get(name);
    if (!k) bad("alarmregeln.gatus", `Gatus-Check „${name}“ (${group}) fehlt im Katalog`);
    else if (k.gruppe !== group) bad("alarmregeln.gatus", `Gatus-Check „${name}“: Gruppe in Gatus ${group}, im Katalog ${k.gruppe}`);
  }
  for (const name of idx.gatusGruppe.keys()) if (!groupOf.has(name)) bad("alarmregeln.gatus", `Gatus-Check „${name}“ gibt es in Gatus nicht`);
}
// homelab-tree und homelab-flow: Optionen und Inhalt jedes Codeblocks (Zeilen relativ zum Block).
let trees = 0;
let flows = 0;
let tables = 0;
// Notiznamen des ganzen Vaults (ohne _privat/_private) für die Links der Inhaltsverzeichnisse
const noteNames = new Set();
const nameWalk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  if (e.name.startsWith("_priv") || e.name.startsWith(".")) continue;
  const p = path.join(d, e.name);
  if (e.isDirectory()) nameWalk(p); else if (/\.(md|canvas|base)$/.test(e.name)) {
    const rel = path.relative(root, p).replace(/\\/g, "/");
    noteNames.add(rel.toLowerCase()); noteNames.add(rel.replace(/\.md$/, "").toLowerCase()); noteNames.add(e.name.replace(/\.md$/, "").toLowerCase());
  } } };
const TABLE_RE = /^homelab-(toc|facts|fields|tools|parts|versions|steps|compare|decisions|problems|commands)$/;
let fwRules = 0;
const fwRecords = [];
if (core.parseTree) {
  const treeWalk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith("_priv") || e.name.startsWith(".")) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) treeWalk(p); else if (e.name.endsWith(".md")) {
      const t = fs.readFileSync(p, "utf8");
      // homelab-firewall: Regelzeilen jedes Blocks, Dubletten über alle Notizen (unten)
      if (core.findFirewallBlocks && t.includes("homelab-firewall")) {
        const rel = path.relative(root, p);
        for (const b of core.findFirewallBlocks(t)) {
          const src = core.splitFirewallSource(b.source);
          const isView = !core.hasFirewallRules(src.body);
          let raw = null; const problems = [];
          try { raw = src.header && src.header.trim() ? yaml.load(src.header) : null; } catch (err) { problems.push(`Optionen kein YAML: ${err.message}`); }
          const o = core.firewallOptions(raw, isView);
          problems.push(...o.problems);
          if (isView) { for (const msg of problems) { issues++; console.log("ISSUE", rel, "homelab-firewall", `Zeile ${b.line}`, msg); } continue; }
          fwRecords.push({ path: rel, line: b.line, heading: b.heading, opts: o.opts, problems, parsed: core.parseFirewall(src.body, o.opts, src.bodyLine) });
        }
      }
      // Tabellenkarten: Optionen, Zellen je Zeile, im Inhaltsverzeichnis auch die Links (Zeilen absolut in der Notiz)
      const fences = t.includes("homelab-") ? core.findFencedBlocks(t) : [];
      const tableBlocks = core.parseTable ? fences.filter((b) => TABLE_RE.test(b.lang)) : [];
      if (tableBlocks.length) {
        if (!noteNames.size) nameWalk(root);
        const rel = path.relative(root, p);
        for (const b of tableBlocks) {
          tables++;
          const block = b.lang; const kind = TABLE_RE.exec(block)[1];
          const fence = b.line;
          const src = core.splitTreeSource(b.source);
          let raw = null;
          try { raw = src.header && src.header.trim() ? yaml.load(src.header) : null; } catch (err) { issues++; console.log("ISSUE", rel, block, `Zeile ${fence}`, "Optionen kein YAML:", err.message); continue; }
          const { opts, problems } = core.tableOptions(kind, raw);
          for (const msg of problems) { issues++; console.log("ISSUE", rel, block, `Zeile ${fence}`, msg); }
          const tb = core.parseTable(kind, src.body, opts, src.bodyLine);
          if (!tb.count) { issues++; console.log("ISSUE", rel, block, `Zeile ${fence}`, "keine Einträge"); }
          const at = (f) => { const n = /^Zeile (\d+)$/.exec(f); return n ? `Zeile ${fence + Number(n[1])}` : f; };
          for (const i of tb.issues) { issues++; console.log("ISSUE", rel, block, at(i.field), i.message); }
          if (kind === "toc") {
            const walkRows = (rows) => { for (const r of rows) {
              for (const c of r.cells) for (const l of core.richLinks(c.segs)) {
                if (!l.target || l.target.startsWith("<")) continue; // Platzhalter in Vorlagen: [[<Notiz>]]
                const k = l.target.toLowerCase();
                if (!noteNames.has(k) && !noteNames.has(k.split("/").pop())) { issues++; console.log("ISSUE", rel, block, `Zeile ${fence + r.line}`, `Notiz „${l.target}“ nicht gefunden`); }
              }
              walkRows(r.children);
            } };
            walkRows(tb.rows);
          }
        }
      }
      for (const b of fences) {
        const kind = b.lang;
        if (kind !== "homelab-tree" && (kind !== "homelab-flow" || !core.parseFlow)) continue;
        if (kind === "homelab-tree") trees++; else flows++;
        const rel = path.relative(root, p);
        const src = core.splitTreeSource(b.source);
        let raw = null;
        try { raw = src.header && src.header.trim() ? yaml.load(src.header) : null; } catch (err) { issues++; console.log("ISSUE", rel, kind, "Optionen kein YAML:", err.message); continue; }
        if (kind === "homelab-tree") {
          const { opts, problems } = core.treeOptions(raw);
          for (const msg of problems) { issues++; console.log("ISSUE", rel, kind, msg); }
          const tr = core.parseTree(src.body, opts, src.bodyLine);
          if (!tr.count) { issues++; console.log("ISSUE", rel, kind, "leerer Baum"); }
          for (const i of tr.issues) { issues++; console.log("ISSUE", rel, kind, i.field, i.message); }
        } else {
          const { opts, problems } = core.flowOptions(raw);
          for (const msg of problems) { issues++; console.log("ISSUE", rel, kind, msg); }
          const fl = core.parseFlow(src.body, opts, src.bodyLine);
          if (!fl.edges.length) { issues++; console.log("ISSUE", rel, kind, "keine Verbindung"); }
          for (const i of fl.issues) { issues++; console.log("ISSUE", rel, kind, i.field, i.message); }
        }
      }
    } } };
  treeWalk(path.resolve(docs, ".."));
}
// Firewall-Regeln: Warnungen (z. B. fehlender @ZWECK) zählen wie bei den Frontmatter-Blöcken als Issue.
if (core.collectFirewall) {
  const fw = core.collectFirewall(fwRecords);
  fwRules = fw.entries.length;
  for (const pr of fw.problems) for (const i of pr.issues) {
    issues++;
    const line = /^Zeile (\d+)$/.exec(i.field);
    console.log("ISSUE", pr.path, "homelab-firewall", line ? `Zeile ${pr.line + Number(line[1])}` : `Block Zeile ${pr.line}`, i.message);
  }
}
// Doku-Navigation: jede _nav.md im Vault; Links müssen eindeutig auf eine Notiz zeigen (wie Obsidians Linkauflösung,
// mehrdeutige Basenamen mit Pfad schreiben).
let navSets = 0;
if (core.parseNav) {
  const files = []; const navs = [];
  const all = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith("_priv") || e.name.startsWith(".") || e.name === "node_modules") continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) all(p); else { const rel = path.relative(root, p).split(path.sep).join("/"); files.push(rel); if (e.name === "_nav.md") navs.push(rel); }
  } };
  all(root);
  const byPath = new Map(files.map((f) => [f.toLowerCase(), f]));
  const byBase = new Map();
  for (const f of files) { const b = f.split("/").pop().toLowerCase(); byBase.set(b, [...(byBase.get(b) ?? []), f]); }
  const withExt = (t) => (/\.[a-z0-9]{1,5}$/i.test(t.split("/").pop()) ? t : t + ".md");
  const resolveNav = (target, from) => {
    const t = withExt(target).toLowerCase();
    if (t.includes("/")) {
      const rel = path.posix.normalize(path.posix.join(path.posix.dirname(from).toLowerCase(), t));
      if (byPath.has(rel)) return { ok: true };
      if (byPath.has(t)) return { ok: true };
      const hits = files.filter((f) => f.toLowerCase().endsWith("/" + t));
      return hits.length === 1 ? { ok: true } : hits.length ? { ok: false, why: `mehrdeutig (${hits.length} Treffer)` } : { ok: false, why: "nicht gefunden" };
    }
    const hits = byBase.get(t) ?? [];
    return hits.length === 1 ? { ok: true } : hits.length ? { ok: false, why: `mehrdeutig: ${hits.join(", ")}` } : { ok: false, why: "nicht gefunden" };
  };
  for (const rel of navs) {
    navSets++;
    const set = core.parseNav(fs.readFileSync(path.join(root, rel), "utf8"), rel);
    for (const i of set.issues) { issues++; console.log("ISSUE", rel, "_nav.md", `Zeile ${i.line}`, i.message); }
    core.walkItems(set, (it) => {
      if (it.link?.kind !== "note") return;
      const r = resolveNav(it.link.target, rel);
      if (!r.ok) { issues++; console.log("ISSUE", rel, "_nav.md", `Zeile ${it.line}`, `[[${it.link.target}]]`, r.why); }
    });
  }
}
console.log("backup blocks", idx.backups.length, "network blocks", idx.network.length, "task blocks", (idx.tasks ?? []).length, "app blocks", (idx.apps ?? []).length, "energy blocks", (idx.energy ?? []).length, "ha entries", (idx.ha ?? []).length, "ha-registry", (idx.haRegistries ?? []).length, "ha deviations", deviations, "monitoring blocks", (idx.monitoring ?? []).length, "stoerung blocks", (idx.stoerungen ?? []).length, ...(process.env.HV_GITOPS ? ["gitops rules", gitopsRules] : []), "tree blocks", trees, "flow blocks", flows, "table blocks", tables, "firewall rules", fwRules, "nav sets", navSets, "issues", issues);
if (process.argv[3] === "--overlaps") {
  const blocks = [];
  for (const e of idx.tasks) { const b = e.block; if (b.schedule?.kind === "times" && b.tz) blocks.push({ key: e.key, id: b.id, notePath: e.note.path, type: "task", taskKind: b.kind, graceMs: b.durationMs, schedule: b.schedule, tz: b.tz }); }
  for (const e of idx.backups) { const b = e.block; if (b.type !== "ignore" && b.schedule?.kind === "times" && b.tz) blocks.push({ key: e.key, id: b.id, notePath: e.note.path, type: b.type, job: b.job, target: e.target, copyOf: b.copyOf, graceMs: b.graceMs, schedule: b.schedule, tz: b.tz }); }
  const from = core.zonedToInstant({ year: 2026, month: 11, day: 30 }, 0, 0, "Europe/Berlin");
  for (const o of core.findOverlaps(core.runsBetween(blocks, from, from + 7 * 86400000))) {
    if (o.a.type !== "task" && o.b.type !== "task") continue;
    const w = o.windows.map((x) => new Date(x.from).toLocaleString("de-DE", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit" }) + "–" + new Date(x.to).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })).join(", ");
    console.log("OVERLAP", o.level, o.a.id, "<>", o.b.id, w);
  }
}
