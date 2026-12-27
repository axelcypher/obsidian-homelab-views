# Homelab Views

> **Private plugin.** Maintained by [axelcypher](https://github.com/axelcypher) for my own use.
> It is not published in the Obsidian community plugin directory.

Renders the frontmatter of my homelab docs as readable cards, tables and a weekly
schedule – without Dataview or Bases – and draws tree and structure views (`homelab-tree`),
flow diagrams (`homelab-flow`), firewall rule tables (`homelab-firewall`) and eleven table cards that replace recurring Markdown tables (`homelab-toc`, `homelab-facts` …, see below). It reads these frontmatter keys:

- **`backup`** – backup blocks, schema 1 (vault note
  `homelab-docs/projects/backup-ui/Frontmatter für Backups.md`)
- **`network-flow`** – documented network state, schema 1 to 6 (vault note
  `homelab-docs/projects/network-flow/Frontmatter für den Doku-Zustand.md`)
- **`tasks`** – scheduled work that is not a backup, schema 1, defined by this plugin (vault note
  `homelab-docs/_agents/karten/Frontmatter für geplante Aufgaben.md`)
- **`app`** – the profile of an app ("App-Steckbrief"), schema 1, defined by this plugin (vault note
  `homelab-docs/_agents/karten/Frontmatter für App-Steckbriefe.md`)
- **`energy`** – devices of the energy system (inverters, batteries, meters, wallboxes) and their
  gateways, schema 1 (vault note `homelab-docs/_agents/karten/Frontmatter für Energiegeräte.md`)
- **`ha`** – Home Assistant configs (automations, scripts, helpers, timers, scenes, groups, blueprints,
  template entities), schema 1, with **`ha-registry`** as the basis for checking them (areas, categories
  per scope, labels; exactly one note) (vault note
  `homelab-docs/_agents/karten/Frontmatter für HA-Configs.md`)
- **`monitoring`**, **`stoerung`**, **`alarmregeln`** – monitoring and alerting, schema 1, defined by this
  plugin (vault note `homelab-docs/_agents/karten/Frontmatter für Monitoring.md`): the catalog of
  severity levels, alert rules, Gatus checks and baseline sets (`alarmregeln`, exactly one note), what
  watches each component (`monitoring`) and the cases of the trouble compendium (`stoerung`)
- **`persona`** – the profile of a singer persona with picture (project Raptured Drum), schema 1, defined
  by this plugin, together with the code blocks `suno` and `lyrics` (vault note
  `Raptured Drum/_agents/karten/Frontmatter für Songs und Personas.md`); unlike the homelab keys
  it works in every folder of the vault

Examples of every card and code block, with invented data, live in the vault under
`homelab-docs/_agents/karten/beispiele/` (start page “Beispiele Homelab Views”: one page per
code block, one note per card); the general blocks (tree, flow, tables) under
`_agents/karten/beispiele/`, persona and song under `Raptured Drum/_agents/karten/beispiele/`.

All schemas are implemented strictly, including their validation: unknown fields, missing
required fields, wrong types and invalid values are shown per block with the field path and the
reason. The plugin only **reads** frontmatter from Obsidian's metadata cache; it never writes to
notes. Folders named `_privat` or `_private` are never read. All UI text is German. The one
exception to "frontmatter only" is `homelab-firewall`: its rules live in code blocks in the note
text, so the collection view reads note text (Obsidian's cached read).

## Note card

Every note with `app`, `energy`, `ha`, `backup`, `network-flow` or `tasks` frontmatter shows a card view of its own data at the
top (or bottom) of the note, in reading view and Live Preview:

- **App profile** (`app`): what the app is for, platform (k3s, Docker, HA add-on, host) and status,
  deployment (Argo CD application, Komodo stack, add-on), repo path (linked to gitops-homelab),
  namespace, databases, data paths, the Vault paths it reads with their key names (a badge when the
  path belongs to another app), links, and a version table with the newest version and the update
  type (patch, minor, major) plus the date of the last check.
- **Energy devices** (`energy`): one card per device under the heading “Energie” with the device count
  and the site: kind (Wechselrichter, Hybrid-Wechselrichter, Batterie, Energiezähler, Wallbox, Gateway)
  with an icon, vendor and model, a status badge unless `active`, the **address** taken from the
  network-flow device of the same name (IP, subnet, link to its note when it lives elsewhere), serial
  number and firmware (click to copy), ratings as chips (kW AC, kWp DC, phases, MPPT, kWh, cell
  chemistry), `attached-to` in both directions (“Hängt an” / “Angeschlossen”), the register table and
  the apps that read the device as links, and the access paths: protocol badge (Modbus TCP, Modbus RTU
  over TCP, RS485, Speedwire, HTTP(S)), port, unit, function code, read or read-write, switched off,
  date of the last read test, note, and an “öffnen” link for HTTP(S) when the address is known.
- **Home Assistant** (`ha`): a section “Home Assistant” with the count per kind and one card per entry: an
  icon per kind, the name as a link to its heading in the note (`section`, else the name) – for
  automations split into **area › trigger@STATE → target@STATE** with the states as small badges –, the
  kind (for helpers also Schalter, Text, Auswahl … from the entity domain), badges for disabled, orphaned,
  planned, `fixed` (“festgelegt”), `hidden` and `legacy-name` (“Altname”), `what`, chips for area (with
  alias), category, labels (colour from `ha-registry`), mode and source, entity and id (click to copy),
  the blueprint (linked to its `kind: blueprint` entry) or package file, **“Verwendet von”** (entries that
  name this one in `uses`, or use this blueprint) and collapsible details: triggers, prerequisites
  (`uses`, linked when documented, dashed when they should be but are not), devices addressed by
  `device_id`, known problems (open by default) and the last change with the Vibecode checkpoint.
  The note with `ha-registry` shows the registry: areas, categories per scope (old ones dashed) and
  labels, each with how many entries use it.

- **Monitoring** (`monitoring`): a section “Überwachung” with the Gatus checks (level from the catalog,
  group, delay), the component's own rules and the baseline sets (“Grundschutz”, folded; by default the
  set of the app's platform: `k3s` → `k3s-app`, `docker` → `docker-app`), each rule with its levels,
  meaning and the case of the compendium it leads to, the way of the levels that can fire (“Meldeweg”:
  push, mail, repeat), the cases that concern the component, dashboards and known gaps (`luecken`).
- **Trouble case** (`stoerung`): a card with title and urgency, symptoms, the alerts and Gatus checks
  that lead here (with the component of each check), the components and the way of the levels.
- **Alert catalog** (`alarmregeln`): the levels with way and repeat and the counts; the lists are the
  code block `homelab-monitoring`.
- **Network:** machines and devices with their addresses (IP, subnet, guest interface, MAC –
  monospace, click to copy), host, cluster, **home subnet** (rule R1 of the vault note
  `Netzwerk-Grundregeln`: lowest-numbered subnet whose role has a card, or `home` when set),
  network cards (schema 3, also cards without an IP, with the matching address), switch port VLANs
  (PVID, untagged, tagged), the **front and back view** (schema 4: rows of connectors with gaps,
  SFP/combo/USB/power drawn differently, PoE ports marked, linked ports highlighted, VLANs and connection on hover),
  web interface, rack and connections; **Zigbee nodes** (schema 5, kind `zigbee`) as one table per note
  with role (coordinator, router, end device), room, IEEE address and coordinator; apps with their hostnames, entry
  badge (Internet / Intern / Internet + intern, Cloudflare), target, Traefik instance, ports and
  `runs-on` linked to the machine's note; clusters, subnets, sites and racks.
- **Backups:** one card per block, coloured by `system`: what, location (`source`, or `on` for
  jobs), schedule in plain German (“täglich 07:15 · 13:15 · 19:15 · 23:15”, “Mi 03:00”,
  “alle 6 h”), the **next run** computed from schedule and `tz` and shown in the display time zone,
  grace, retention chips, `copy-of` links in both directions and a job badge.
- **Exceptions** (`type: ignore`): a dashed card “bewusst ausgenommen” with the location (`source`,
  only `pbs` or `longhorn`) and the reason (`why`). They have no schedule, no retention and no next
  run, and they never appear in the schedule.
- **Scheduled tasks** (`tasks`): one dashed card per task, labelled by who starts it – **Host-Cron**
  (a crontab line on a Proxmox node, VM or bare metal), **k3s-CronJob**, **Komodo** (scheduled
  procedure or action) or **App-intern** (the app's own scheduler) – plus the kind (Neustart, Update,
  Aufräumen, …), schedule, next run, duration and the command.
- Validation problems appear at the bottom of the affected card.
- **Compact rows**: in the position *seitlich* and on phones, backups and tasks show as one line each
  (badge, title, schedule, next run); a click opens the full card in place. Open rows stay open
  when the card refreshes.
- **Secrets and data paths** of an app always start folded, with a one-line summary: secrets as
  “22 Pfade · 2 eigene, 20 von anderen Apps” (or “2 Pfade · 5 Schlüssel”), data as what the paths hold
  (“Uploads, PostgreSQL”, otherwise the last part of each path). A click shows the full list; open
  folds stay open when the card refreshes.
- **Phones**: smaller spacing and text, the card head icon shrinks, interface names in the address
  list are left out, and long paths wrap instead of running out of the card.

**Position *seitlich*** (default): backups and tasks go as compact rows into the margin right of the
readable text, like an infobox; app, energy, network and Home Assistant stay in the card on top. The
column needs a margin of about 350 px (readable line length on, a wide pane, no
`infobox` in the note); otherwise, and always on phones, the compact rows stay in the card on top.

The automatic card can be switched off; a note that contains its own `homelab-card` block gets no
automatic card.

In reading view the card sits in the header section of the note (title and properties). Obsidian
renders a note in sections and detaches those far outside the view, the header included; the plugin
finds the header through the renderer even then, updates the card in place and reports every change
of its height (and of the height of a code block) to the renderer, so scrolling does not jump.

## Code blocks

Options are YAML inside the block; an empty block uses the defaults.

### `homelab-backups`

All backup blocks as a table, one row per block: note, what, schedule, next run, grace, location,
retention. Grouped by system with filter chips; copies are listed directly below their original.
Exceptions (`type: ignore`) follow in a separate table “Bewusst ausgenommen” (note, what, location,
reason).

````markdown
```homelab-backups
system: dumps                 # one system or a list; default: all
path: homelab-docs/docs/apps  # folder filter; may also point outside the root folder
group: true                   # false: one flat table with a System column
jobs: true                    # false: hide prune/verify/gc/sync jobs
```
````

### `homelab-schedule`

The current week (Monday–Sunday) in the display time zone:

- a 00–24 timeline per weekday; each run is drawn from its start to start + grace, jobs hatched,
  identical runs merged, a marker for “now”;
- **overlaps**: a *Kollision* when runs at the same target (repo, datastore, folder, volume)
  overlap and at least one of them is a job (e.g. the daily restic backup and the Sunday prune of
  the same repo); an *Überschneidung* when two runs of the same note overlap. A block and its
  `copy-of`, a sync job and the backups it delivers, and backups sharing a repo are not reported;
- a list of all start times sorted by time of day with a weekday strip;
- interval schedules (`every`) separately – they have no fixed time and are not checked for overlaps.

````markdown
```homelab-schedule
system: [pbs, restic]   # default: all
path: homelab-docs/docs
jobs: true
view: both              # timeline | list | both
tasks: true             # scheduled tasks (tasks frontmatter) next to the backups
runner: [cron, k3s]     # only these task runners; default: all
backups: true           # false: tasks only
```
````

### `homelab-network`

Machines and devices (name, type, host, IP, subnet, MAC, home subnet, web interface), apps one row per
hostname (hostname, entry, target, Traefik, runs on), subnets (with their role) and Zigbee nodes (name, role, room,
IEEE, coordinator). All columns are sortable; IP addresses sort numerically.

Zigbee nodes (schema 5) are checked across notes: an IEEE address may occur only once, a name only once per
coordinator, and each coordinator has at most one block with `role: coordinator`. An unquoted IEEE address is
read by YAML as a number and reported with its own message.

A hostname with `fallback: true` (schema 6) is a fallback target behind Caddy's health check: it may share the hostname
with one main target at another app (no duplicate warning) and shows the badge „Ausweichziel“; a fallback without a main
target at another app is a warning.

````markdown
```homelab-network
show: [machines, apps, subnets, zigbee]   # default: all four
entry: internet                   # only hostnames reachable from the internet (incl. "beide")
runs-on: vm-docker-01             # only apps on this machine or cluster
path: homelab-docs/docs
```
````

### `homelab-tasks`

All scheduled tasks as a table, grouped by who starts them (Host-Cron, k3s-CronJob, Komodo,
App-intern) with filter chips; within a group the next run comes first.

````markdown
```homelab-tasks
runner: cron                  # cron, k3s, komodo, app; one or a list; default: all
kind: [reboot, update]        # reboot, update, cleanup, check, maintenance, other
path: homelab-docs/docs/vm
group: true                   # false: one table with a Herkunft column
```
````

Tasks also appear in `homelab-schedule`, as dashed bars in the colour of their runner and under
their own legend heading “Aufgaben”, so they never read as a backup. A **reboot** that falls into a
backup or job window of the same note is a *Kollision*; other tasks overlapping runs of the same
note are an *Überschneidung*. Options there: `tasks: false` hides them, `runner: […]` filters
them, `backups: false` shows only the tasks.

### `homelab-apps`

All app profiles as a table: app, platform and status, deployment, pending updates
(component, current → newest) and the date of the last check. Sortable.

````markdown
```homelab-apps
platform: [k3s, docker]   # k3s, docker, ha-addon, host; default: all
status: running           # running, stopped, planned, retired
updates: true             # only apps with pending updates
path: homelab-docs/docs/apps
```
````

### `homelab-energy`

All energy devices as a table: device (vendor, model, `attached-to`), kind and status, site (only when
there is more than one), ratings, access paths (protocol, port, unit), address from network-flow and the
date of the last read test. Sortable.

````markdown
```homelab-energy
site: pantheon            # one site or a list; default: all
kind: [inverter, inverter-hybrid, battery]   # inverter, inverter-hybrid, battery, meter, wallbox, gateway, other
status: active            # active, offline, retired, unknown
path: homelab-docs/docs/edge/pantheon
```
````

Checks across notes: a device name occurs only once; `attached-to` names another energy device
(warning otherwise); a device with a TCP/UDP access (Modbus TCP, Modbus RTU over TCP, Speedwire,
HTTP(S), not switched off) needs a network-flow device or machine of the same name (warning otherwise).
Per block: a port is required for TCP/UDP accesses and forbidden for `modbus-rtu`, `unit` is required
for Modbus and forbidden otherwise, `function` must be a read function code (1–4); an unquoted serial
number or `[[link]]` is reported; addresses and credentials get a hint where they belong instead.

### `homelab-tree`

A tree or structure view for the docs: folder and path layouts, Vault KV paths, hierarchies and "who
reads what". It replaces ASCII trees and Mermaid flowcharts for trees (flows: `homelab-flow`). Unlike the other blocks it reads
no frontmatter: options (YAML) come first, then a line `---`, then the tree as an indented list.

````markdown
```homelab-tree
title: Zielbild Vault-KV            # optional heading of the card
mono: true                          # names in monospace (paths, keys); default false
open: 2                             # levels open at the start; default all
readers: Wer liest mit              # heading of the @ chips in the legend (default)
legend: true                        # false: no legend
categories:                         # optional: colour, legend label and icon per area
  kv:     { color: grau, label: "ein KV-Mount", icon: database }
  server: { color: blau, label: "server/ – läuft auf Servern" }
  agent:  { color: grün, label: "von Agents gepflegt", icon: bot }
---
apps | ein KV #kv
  server/ | Docker, k3s, LXC, VM #server
    <app>/
      oauth | `CLIENT_ID`, `CLIENT_SECRET` @authentik
      agent | von Agents gepflegt #agent @Claude @"Castellan auf helen"
  + windows/ | läuft auf helen !geplant
```
````

One line per node: `[- |+ ]Name [| Beschreibung] [#kategorie] [@leser] [!badge]`.

- **Indentation** (spaces or tabs) makes the tree; several roots are fine. A list marker `- ` or `* `
  is ignored, `+ ` starts the branch collapsed. Lines starting with `//` are comments.
- **`| text`** – description, shown muted after the name.
- **`#name`** – a category from `categories` or a colour (`red orange yellow green cyan blue purple
  pink gray` or `rot orange gelb grün türkis blau lila pink grau`). The colour applies to the branch
  below; the category icon only to the line that names it.
- **`@name`** – reader badge (“liest mit”). The legend lists all readers with their count; clicking a
  reader (in the legend or on a badge) highlights every node it reads and opens their branches.
- **`!text`** – free badge, e.g. `!geplant`, `!"bisher kv/agents"`.
- Values with spaces in quotes (`@"Castellan auf helen"`); `\#`, `\@`, `\!`, `\|` keep the
  character. Tokens count only after a space and outside backticks, so `C#`, `user@host` and
  `` `#x` `` stay text.
- `` `code` `` and `[[links]]` (also `[[note|alias]]`) work in names and descriptions.

Branches open and close by clicking the row or the icon; “aufklappen”/“zuklappen” in the head act on
all. Folders without their own icon show an open or closed folder. Problems (unknown options, colours,
an indentation between two levels, a line without a name, `#word` that is no category) appear in the
card with the line number inside the block. `scripts/validate-vault.mjs` checks every `homelab-tree`
block as well.

### `homelab-flow`

A flow diagram for the docs: data flows, request paths, topologies – everything with cross-links that
is no tree. It replaces Mermaid flowcharts and ASCII arrow sketches. Options (YAML) come first, then a
line `---`, then node lines and connection lines in any order. The layout is computed (ELK, layered,
orthogonal edges); the drawing uses the theme's colours, fonts and Lucide icons.

````markdown
```homelab-flow
title: Zigbee und MQTT              # optional heading of the card
direction: auto                     # auto (default) | right (rechts) | down (unten)
mono: false                         # node names in monospace
legend: true                        # false: no legend
dashed: gelegentlich oder optional  # meaning of dashed connections in the legend (default); false hides it
categories:                         # colour, legend label and icon per area (as in homelab-tree)
  dev:    { color: orange, label: Geräte, icon: cpu }
  broker: { color: grau, label: Broker, icon: radio }
  use:    { color: blau, label: Abnehmer, icon: monitor }
---
SLZB-MR3U | `10.3.0.4` | Wandschrank #dev
Mosquitto | `10.2.0.3:1883` #broker
HA (mqtt) #use
network-flow #use
OPNsense | WAN (PPPoE)
  wg1 WGpantheon | subnet pantheon
  wg2 WGneon

SLZB-MR3U -> Zigbee2MQTT -> Mosquitto
Tasmota & HASS.Agent -> Mosquitto
Mosquitto -> HA (mqtt) & network-flow | nur lesen
Gatus ..> Mosquitto | Health-Check
FRITZ!Box <-> wg1 WGpantheon
```
````

- **Node line** – `Name [| Beschreibung [| weitere Zeile]] [#kategorie] [@leser] [!badge]`, the same
  tokens as `homelab-tree`. Every further ` | ` starts a new description line. Lines indented below a
  node make it a **group**: a labelled box around its members (groups can nest). The colour of a
  group applies to its members unless they name their own. A connection to the group's name
  (`Gateway -> mcp-stack`) ends at the box; a group whose members have no connections of their own
  is packed as a compact grid instead of one long row.
- **Connection line** – names joined by arrows with spaces around them: `->` solid, `..>` dashed
  (occasional or optional), `<->` / `<..>` both ways (`-->`, `-.->`, `<-->`, `→`, `↔` work as well).
  `A & B -> C` connects several names at once, chains `A -> B -> C` are fine. `| text` labels the
  connection, `#kategorie` colours it. Connection lines don't change the grouping.
- Names used only in connections become plain nodes; a node is the same node wherever its name
  appears. Lines starting with `//` are comments, list markers `- ` / `* ` are ignored.
- `` `code` `` and `[[links]]` (also `[[note|alias]]`) work in names, descriptions and labels.

`auto` lays the flow out left to right while it fits the width (shrunk to at most 90 %), otherwise top
to bottom; it re-checks when the pane is resized. A drawing still too wide at 80 % scrolls sideways
(a flow to the right starts at its beginning, top to bottom in the middle). Hovering a node highlights its connections, clicking pins that.
Problems (unknown options, `#word` that is no category, an arrow with an empty side, a declared node
without any connection, a group connected to its own member, @/! on a connection) appear in the card
with the line number inside the block. `scripts/validate-vault.mjs` checks every `homelab-flow` block
as well.

### `homelab-firewall`

OPNsense filter rules, documented where they belong: in the section of the app or infrastructure note
the rule serves (for example „Netz und Firewall“), not in the frontmatter and not in the note card. A
block **with rule lines** defines rules and shows them there as a table; a block **without rule lines**
is a view that collects the rules of all notes (the master list in the firewall docs) or only those that
name an alias, address or network.

````markdown
```homelab-firewall
title: Von außen erreichbar         # optional heading
interface: WAN                      # interfaces for lines without own interface
---
329 | TCP | PASS | any > svc_minecraft:tcp_minecraft @JAVA
341 | UDP | PASS | any > svc_minecraft:udp_minecraft_bedrock @BEDROCK | Bedrock-Clients
127 | TCP | PASS | Firewall > 10.8.0.15:25565 @GAME | alter Weg !aus
LANcarbon,LANlithium 11 | UDP | PASS | any > 224.0.0.251:5353 @mDNS
LANberyllium,LANcarbon 111 | ANY | PASS | any > !net_local via WAN_PPPOE @INTERNET !log
* 1 | ANY | PASS | 10.6.0.40 > any via VPNJAPAN_EXIT_VPNV4 @PIA_JAPAN !aus
650 | TCP | NAT | any > WAN-IP:tcp_minecraft => svc_minecraft @JAVA | Port-Forward
```
````

Per line, like the OPNsense description scheme `PROTO | PASS | Quelle > Ziel@ZWECK` but with the real
values of the rule: `[Interfaces] Seq | Proto | Aktion | Quelle > Ziel[:Port] [via Gateway] [@ZWECK] [| Notiz]`.

- **Interfaces** comma-separated before the sequence (OPNsense description names: `WAN`, `LANoxygen`,
  `LANservers` …); `*` is a floating rule without interface. Several interfaces or none make a floating
  rule, one interface listed in the view option `groups` a group rule, else an interface rule – the
  three evaluation stages of OPNsense.
- **Proto** `ANY`, `TCP`, `UDP`, `TCP/UDP`, `ICMP`, `ICMPv6`, `IGMP`, `ESP`, `AH`, `GRE`, …;
  **Aktion** `PASS`, `BLOCK`, `REJECT`, or `NAT` for a port forward (destination NAT, also `RDR`).
- **Port forwards** name the target after `=>`: `any > WAN-IP:tcp_minecraft => svc_minecraft[:Port]`
  (one address or alias, at most one port; without a port the port stays). `WAN-IP` (generally
  `<Interface>-IP`) is the address of an interface. Marker `!reflexion` for NAT reflection. They form
  their own stage „Port-Forwards (NAT)“, evaluated before the filter rules; the WAN filter rule that
  lets the traffic in is a separate line.
- **Quelle/Ziel** `any`, `Firewall` (this firewall), an interface name for its net (`LANfluorite`), an
  alias (`vm_docker`, `net_oxygen`), an address or a network; several comma-separated, `!` in front
  negates (`!net_local`). Ports after `:` – number, range `51825-51826`, service name (`domain`, `https`,
  shown as number) or port alias; only with TCP/UDP. IPv6 with port in brackets.
- **Markers** at the end: `!aus` disabled (row dimmed), `!log`, `!v6`, `!v46` (default IPv4), `!reflexion` (NAT only).
  `// …` lines are comments; `\|` and `\!` keep the character.
- Addresses and networks are resolved through `network-flow`: `10.3.0.4` shows the device that has the
  address (linked to its note), `net_<name>` and interface names show the subnet in the tooltip. Alias
  contents are not repeated.

The view takes YAML options only (no `---` needed):

```yaml
groups: [LANservers]   # interface groups (single-interface rules on them are group rules)
group: stage           # stage (default: port forwards, Floating, groups, each interface) | interface | note | none
touches: vm_homeassistant   # only rules whose source, destination or port names one of these
interface: [WAN]       # only rules on these interfaces (floating rules without interface count)
action: [block]        # only these actions
disabled: true         # false hides disabled rules
path: homelab-docs/docs     # folder filter
```

The view has filter chips (action, state, stage, interface), a search, counts and a link per rule to the
note and heading where it is defined. Problems per line (unknown protocol, port with ICMP, missing
`@ZWECK` as warning, the same rule documented twice) appear below the table and in
`scripts/validate-vault.mjs`, which checks every `homelab-firewall` block.

### `homelab-ha`

All `ha` entries as a table: name (linked to its heading) with entity, kind, area, category, labels,
status, note and last change; sortable and grouped. Above it filter chips for kind, area, category and
label (with counts; several chips of one row = or, rows combined = and) and a search over name, entity, id
and `what`.

````markdown
```homelab-ha
kind: [automation, script]       # default: all kinds
area: [wohnzimmer, Küche]        # area id, name or alias
category: Wohnzimmer
label: [beleuchtung, prasenz_automation]
label-mode: any                  # any (at least one label) | all
state: [active, disabled]        # default: everything except orphaned
fixed: true                      # only fixed behaviour
deviations: true                 # only entries with warnings, with a column "Warum"
group: kind                      # kind (default) | category | area | label | note | none
show: [matrix, table]            # matrix: areas × labels, cells = automations; default [table]
path: homelab-docs/docs/smarthome/home-assistant
```
````

The matrix counts automations per area and label (respecting the other filters); clicking a cell filters
the table to it. `deviations: true` replaces a hand-written list of naming deviations.

Checks per entry: required fields by kind (`entity` except for blueprints, `id` for automations and
scripts, the own path in `blueprint` for `kind: blueprint`), the entity domain fits the kind, an unquoted
numeric `id`, `mode`/`triggers`/`blueprint` only where they exist, `source: package` needs `file`, unknown
fields with hints (`alias` → name, `description` → what, `actions` → the YAML block belongs in the text).
Warnings: the naming scheme `Bereich/Auslöser@ZUSTAND >> Ziel@ZUSTAND` for automations (single `>`,
missing spaces around `>>`, more than one `>>`, spaces at the ends, a state not in capitals) and
`Bereich/Name` for helpers, timers and groups, unless `legacy-name: true`; an automation without labels.
With exactly one `ha-registry`: area, category (in the scope of the kind) and labels must exist there, an
old category (`<scope>-legacy`) is reported, **Raum vor Funktion** (a room area takes its room category; a
room category needs that room as area) and the area comes first in automation names. Across notes:
duplicate entity, duplicate id per kind, duplicate blueprint path (errors); `uses` naming an automation,
script, scene, timer, group or helper without an `ha` entry, a used blueprint without an entry, and a
missing heading (warnings). Orphaned entries are not checked for naming. Warnings about the live state of
Home Assistant (naming, old category, Raum vor Funktion, no labels) are marked as deviations:
`scripts/validate-vault.mjs` lists them as `ABWEICHUNG` and does not count them as issues.

### `homelab-card`

The card view placed by hand, for the current note or another one:

````markdown
```homelab-card
note: "[[vm-docker-01]]"   # default: this note
show: [app, energy, ha, network, backup, tasks]   # default: all
compact: true   # backups and tasks as compact rows; default: only on phones
```
````

### Table cards

Eleven code blocks replace the kinds of Markdown tables that recur in the homelab docs. They show
the same content as the table, as cards that also read well on a phone, and read no frontmatter
(except `homelab-toc`, see below).

| Block | Replaces | Default columns |
| --- | --- | --- |
| `homelab-toc` | table of contents: link and what the note is for | Notiz, Beschreibung |
| `homelab-facts` | key facts of one thing (Eigenschaft \| Wert) | Eigenschaft, Wert |
| `homelab-fields` | schema fields, block options, settings | Feld, Pflicht, Inhalt |
| `homelab-tools` | MCP tool lists with their parameters | Tool, Zugriff, Beschreibung |
| `homelab-parts` | parts of a system, hardware (Teil \| Wo \| …) | Teil, Wo, Beschreibung |
| `homelab-versions` | components with version, update and who manages them | Komponente, Version, Verwaltet von, Hinweis |
| `homelab-steps` | steps of a plan or guide, with status | Schritt, Inhalt |
| `homelab-compare` | two or more options side by side | set with `columns` |
| `homelab-decisions` | open questions with recommendation and decision | Frage, Empfehlung, Entscheidung |
| `homelab-problems` | symptom, cause and fix; also risks | Problem, Ursache, Abhilfe |
| `homelab-commands` | commands with a copy button | Befehl, Wirkung |

Shared syntax: optional YAML options above `---`, below one entry per line with the cells separated
by `|` (a table row without the outer pipes). A `|` inside `code`, inside `[[note|alias]]` or
written as `\|` does not split. Cells take `code`, `[[links]]` (also `[[note#heading]]`),
`[text](https://…)`, `**bold**`, `*italic*` and `<br>`. Trailing `!badge` or `!"two words"`
tokens become badges; known words get a colour (erledigt, offen, läuft, wartet, geplant, kritisch …).
Indented lines are sub-entries (`toc`, `fields`, `parts`, `steps`) or the parameters of a tool
(`Parameter | Typ | Pflicht | Beschreibung`). Lines starting with `//` are comments; a separator
row copied from a table is ignored.

Options of every block: `title` (head line; without it most cards have none) and `columns` (names
of the cells). The first cell is the title, the last the description, cells in between show as
labelled values. Some column names get their own look: Pflicht/Required (badge), Typ/Type,
Standard/Default, Version/Läuft, Neu/Neueste (update type patch/minor/major is computed),
Verwaltet von, Status/Stufe, Hinweis (long text folds), Ursache, Abhilfe/Gegenmittel,
Empfehlung, Entscheidung (open or decided, “Tobias 01.12.: …” shows who and when), Befehl, Wo.
More options: `layout: kacheln|liste` (`toc`, `facts`, `parts`), `auto: false` (`toc`),
`prefix` and `open` (`tools`), `start` (`steps`), `chosen` (`compare`).

````markdown
```homelab-toc
title: VMs
---
[[vm-docker-01]] | Docker-Host mit Komodo Core ([[Docker-Übersicht]])
[[k3s-magi-01]], [[k3s-magi-02]], [[k3s-magi-03]] | Control Planes mit etcd in [[k3s-evangelion]]
[[Setup a new VM]] | eine neue Linux-VM anlegen !Anleitung
```

```homelab-tools
prefix: fritzbox_
---
fritzbox_list_hosts | read | Listet alle Geräte im Netz.
fritzbox_rename_host | write | Benennt ein Gerät um.
  mac | string | ja | MAC-Adresse des Geräts
  name | string | ja | neuer Name
```

```homelab-compare
columns: [Merkmal, VictoriaLogs + Vector, Loki + Alloy]
chosen: VictoriaLogs + Vector
---
Abfrage | LogsQL, volle Textsuche | LogQL, nur über Labels schnell
```
````

`homelab-toc` looks up the first link of each entry: an app shows its platform (and status unless
running), a machine its type and Proxmox host, a cluster, energy device or Home Assistant note a
matching icon and badge. Problems (too many or too few cells, unknown options, a tool access that
is not read/write/destructive) show below the card; `scripts/validate-vault.mjs` checks every
table card and, for `homelab-toc`, that each linked note exists.

### `homelab-monitoring`

Monitoring and alerting from the `monitoring`, `stoerung` and `alarmregeln` blocks, one view per block:

````markdown
```homelab-monitoring
ansicht: komponenten   # komponenten (default), regeln, gatus or stoerungen
luecken: false         # komponenten: only those with known gaps
path: homelab-docs/docs/apps
```
````

- **komponenten:** one row per component: Gatus checks with level, own rules and baseline sets, cases, gaps.
- **regeln:** the catalog: rule, levels, source, meaning, components or baseline sets, case.
- **gatus:** all checks of the catalog grouped by Gatus group (with level and delay), each with its
  component and case.
- **stoerungen:** the compendium: case, urgency, symptoms, alerts and checks, components.

The index checks the blocks against each other: rules, checks and baseline sets must be in the
catalog, a Gatus check belongs to exactly one component, every rule belongs to a component or a
baseline set and (except the watchdog) has a case, every check has a component, and the components of
a case must be notes with a `monitoring` block. `scripts/validate-vault.mjs` with
`HV_GITOPS=<checkout of gitops-homelab>` also compares the catalog with `rules.yaml` of the monitoring
app (names, levels, annotation `doku` = the note of the case) and with the Gatus configuration (names
and groups).

## Learning notes

Ordinary Markdown tables in notes with `cssclasses: [learning]` become open, readable lists in the
reading view; there is no code block and nothing to change in the note. The column headings decide
the layout (`src/model/learning.ts`):

- **Word lists** (`Lesung` or `Beispiel`): the reading moves below the word, the example shows the
  Japanese sentence above its translation (`Japanisch<br>Deutsch`), bold is the practised word.
- **Forms** (`Bedeutung` and at least three other columns): the meaning moves below the verb.
- **Kanji** (first column `Kanji`, with `On`/`Kun`): a list at every width, the character with its strokes
  on the left, meaning, readings and words beside it, one component per line.
- **Pairs** (`Gegenstück`) and all other tables keep their columns.

Where the table has less than 600 px (phones, narrow panes) each row becomes a list entry with the first
column as its title, and empty cells are left out (forms keep a dash that is written there); tables with two columns stay tables. Forms are such a
list below 860 px, so also in a text column of normal width. Japanese text gets `lang="ja"` and a Japanese font. In Live Preview the
tables of the note stay Obsidian's own.

## Songs and personas

For the song texts of the project Raptured Drum (Suno). Nine cards, one lyrics text:

- **`persona`** (frontmatter of the persona note): profile with picture (`bild: "[[….png]]"`), name,
  original spelling, concept, short line, nickname, fans, age, voice (`stimme.clean`, `stimme.scream`, more
  keys allowed), colours (`"Name #hex"`, quoted: unquoted YAML cuts at ` #`; `Name 9a86b8` works too), quote,
  album (wiki link), base Suno style (folded, with copy button), status and free lines (`weitere`). Like
  backups and tasks it goes into the side column right of the text when the margin is wide enough
  (setting "seitlich"); otherwise across the top, image left; on phones as a folded row with a thumbnail.
- **`albumkarte`** (frontmatter of the album note, e.g. `_Album LIGHTSICK.md`): album profile laid out like
  the persona, placed the same way. Keys: `titel` (required), `typ` (`album` default, `ep`, `single`,
  `compilation`, `live`, `remix`, `demo`; shown as badge), `erschienen` (date, e.g. `2026-12-20`), `interpret` (wiki link to the persona note:
  name and picture as a chip), `cover` (square), `kurz`, `konzept`, `status`, `farben`, `links` (label: URL,
  e.g. playlists), `zitat`, `weitere`. The cover is always square and sits inside the card. Below, open
  (folded when the note has its own `trackliste` block), the short track list: the notes in the same folder whose
  `album` names the album (title or link to the album note), without replaced versions (`(vN)`,
  `status: ersetzt`) and `_` notes, ordered by `track`, then by the order the album note links them, then
  by name; each with version and status (other than `entwurf`). The key is not `album`, because song notes
  use `album` for the album title as text.
- **`songkarte`** (frontmatter of the song note): the song's profile, placed like persona and album
  (side column above the Suno card, otherwise on top, folded row on phones). Fixed keys: `titel`, `art`
  (kind, text or list: badges), `kurz`, `beschreibung` (multi-line), `bild`, `verbindungen` (list of
  `"[[Song]]"` or `{song, art, notiz}`: transitions, callbacks, reprises …; songs whose card names this
  one appear too, as „verweist hierher“), `revisionen` (list of `{version, datum, notiz}`; the version
  files `<Titel> (vN).md` next to the note or in its `_archive` are listed and linked by themselves, the
  current `version` of the note on top), `notizen` (text or list), `abschnitte` (title: text, free
  sections) and `weitere`. Every other key becomes a row (`tempo: 78 BPM` → „Tempo“), so the card can be
  shaped freely. Album (linked to the note with that `albumkarte`), track, version and status come from
  the note's own properties, the performer from the suno block.
- **`diskografie`** (code block in the persona note, usually empty): every note with an `albumkarte` whose
  `interpret` links to this note (or names it), outside `_archive`/`_archiv` folders, grouped by `typ` (Alben, EPs, Singles, …), each group by
  `erschienen` (undated last), with cover, date, song count, status and short line. Options:
  `interpret: "[[…]]"` (another persona), `typen: [album, single]` (only these kinds). A single is a
  release note like an album (`typ: single`); its songs are found the same way.
- **`trackliste`** (code block in the album note): the full track list with freely chosen columns. A
  list of songs (`song: "[[…]]"`, optional `nr`, `titel`; every further key is a column, e.g. `Akt`,
  `Rolle`, `Dauer`) and section rows (`abschnitt: "ACT I · …"`, optional `text`). Columns appear in the
  order they first occur, or as listed in `spalten: [Akt, Rolle]` (then the list goes under `tracks:`).
  Songs are numbered unless `nr` is given; a plain `- "[[Song]]"` works too. On narrow panes each song
  becomes a block with its columns as labelled lines.
- **`suno`** (code block, YAML): `style` (required), `exclude`, `model`, `vocal` (female/male),
  `weirdness`, `style-influence`, `audio-influence` (0–100), `title`, `persona` (wiki link: name and
  thumbnail in the header) and `lyrics` (wiki link to another note whose `lyrics` block counts). Copy
  buttons for style and exclude, sliders as chips, character counters against Suno's limits by model
  (v4.5 and newer 1,000 / 5,000, older 200 / 3,000; Suno cuts the rest silently). Below, folded, the
  lyrics with metatags highlighted, with counter and copy button.
  Like the persona it goes into the side column when the margin is wide enough (setting "seitlich",
  first `suno` block of the note); that inline block then shows only a one-line hint. Further `suno`
  blocks (other sound attempts) stay in the text as full cards.
- **`bildprompt`** (code block): a prompt for image generation (avatar, cover, storyboard). Either just
  the prompt text (a former `text` block only needs the new language name), or YAML with `prompt`
  (required), `titel`, `zweck`, `format` (e.g. `"3:2"`, quoted), `werkzeug`, `negativ`, `persona` (wiki
  link: chip with picture), `bilder` (wiki links to the results: thumbnails that open the image) and
  `status`. Prompt and negative prompt with copy buttons and character counts, the rest as chips. Stays
  in the text (a note often holds several drafts).
- **`lyrics`** (code block): the text exactly as it goes into Suno, metatags in `[…]` included. It is
  the only copy of the text: the Suno card of the same note reads it. The card shows it open, without
  metatags (own lines and inside lines; round brackets and capitals stay, the gaps become one stanza
  break), two columns when wide, with a copy button for the clean text. Toggles in the head: **Gliederung**
  shows the section of each stanza (Verse 1, Pre-Chorus, Chorus, Bridge … taken from the first section
  tag before the stanza, the part before ` - `, `:` or `,`), **Metatags** shows the tags where they
  stand (own-line tags above the stanza, inline tags in the line, closing tags like `[End]` at the end),
  **Reim** the rhyme scheme (a letter per line, A, B, C … per stanza, lines with the same ending share a
  coloured letter) and **Silben** the syllable count per line (right). Rhyme and syllables are estimates from the spelling
  (English rules: vowel groups, silent e, -es/-ed, common exceptions); backing vocals in round brackets
  do not count unless the whole line is one. The choices are remembered for all lyrics cards.
  **Anmerkungen** shows annotations: select words of a line (in the reading view) and pick
  *Kommentar* (a note) or *Vorschlag* (a replacement text). Marked passages are underlined (comments
  yellow, suggestions blue with the replacement after them), a counter stands at the line, and the list
  under the text has *Übernehmen* (writes the replacement into the lyrics block; metatags around the
  passage stay, a passage through a tag is refused), *Verwerfen*/*Erledigt* and *Bearbeiten*; done ones
  stay folded as history. With **Gliederung** or **Reim** on, a click on a section label (or the faint
  „+ Teil“ of a stanza without one) or on a rhyme letter sets it by hand („Kein Teil“, „Reimt nicht“,
  „Automatisch“ resets). All of this is stored in the note's **`annotationen`** block, never in the
  metatags; editing works on the note's first `lyrics` block. Entries and fields the card cannot read
  stay in the block as written, the card lists the entries as problems.
- **`annotationen`** (code block, YAML, created under `## Anmerkungen` at the end of the note on the first
  change): `anmerkungen` (list: `id`, `zeile` = the line as the card shows it, `nr` = which occurrence of
  that line, default 1, 0 = the line was struck, `stelle` = marked passage, missing = whole line, `treffer` = which occurrence of
  the passage in the line, `bis` = last line of a Stilmittel over several lines, `bis-nr` = which line with
  that text from `zeile` on, default 1, `art` kommentar/vorschlag/stilmittel, `notiz`, `ersatz`, `status`
  offen/übernommen/erledigt/verworfen, `datum`, `von`), `gliederung` (`zeile` = first line of the stanza,
  `teil`, empty = no section) and `reime` (`zeile`, `reim` = letter or `-`); without `nr` a manual
  setting applies to every occurrence of the line, one with `nr` only to that one (and wins there); a click
  in the card changes the setting that applies to the clicked line. If a line changed, an annotation is found by its
  passage; if that is gone too, the list says so. YAML comments stay, but may move above their key. The block itself shows a short summary.

Both blocks re-render when the note (or the linked lyrics or persona note) changes.

## Doku-Navigation

A side panel like the navigation of an online documentation, instead of the file explorer. Every
note named `_nav.md` in the vault is one **set**; the set switcher at the top picks one. The folder
that holds a `_nav.md` is the set's folder, so the navigation lives next to its docs and moves with
them (`homelab-docs/_nav.md` for the homelab docs). Folders `_privat`/`_private` are never read.

```markdown
---
title: Homelab-Doku      # name in the switcher; else the first H1, else the folder name
icon: server             # Lucide icon (optional)
order: 1                 # position in the switcher (lower first, without order last)
---
# Homelab-Doku

Paragraphs are notes for whoever edits the file; the panel ignores them.

- [[Homelab-Doku|Startseite]]

## Betrieb
- [[Apps-Übersicht|Apps]]
  - Secrets und Anmeldung
    - [[homelab-docs/docs/apps/vault|HashiCorp Vault]]
    - [[authentik]] – Anmeldung für alle Apps
- [GitHub](https://github.com/axelcypher)
```

- **Headings** (from `##`) are sections; the first `#` heading names the file and is no section.
  A line `---` starts a section without a title.
- **List items** make the tree by indentation. An item with a wikilink (or Markdown link) opens that
  note; text after the link separated by ` – `, ` - ` or `: ` becomes the tooltip. Items without a link
  are groups. `[[Note#Heading]]` opens the heading, `[text](https://…)` opens the browser.
- Links resolve like any link from the `_nav.md` (relative to its folder); write ambiguous basenames
  with their path. Links without a note are marked (orange, “Links ohne Notiz” with the line number,
  click opens the `_nav.md`). Code blocks and `%% … %%` comments are skipped. `title`, `icon`, `order`,
  `readonly` may also be written `titel`, `symbol`, `reihenfolge`, `nur-lesen`; other frontmatter keys (except tags, aliases,
  cssclasses) are reported.
- Click opens a note (Ctrl/Cmd or middle click: new tab), hover shows the preview, right click the
  file menu. The open note is highlighted and its branch opened; with “Set folgt der Notiz” a
  visible panel switches to the tab of the set whose folder holds the note when its own set does not
  list it.
  Buttons: show the current note, open/close all, edit the `_nav.md`. The filter shows matching items
  with their branches; Enter opens the first hit.
- The tree uses Obsidian's file-explorer classes, so it looks like the file explorer in every theme.
  Open branches are kept in the workspace layout.

**One tab per set.** Every `_nav.md` gets its own panel, a tab in the left sidebar with the set's
`title` and `icon`. The tabs open once on the first start; ribbon icon and command “Doku-Navigation
öffnen” bring back missing ones and show the tab of the open note's set. A tab you closed stays
closed until then. A new `_nav.md` adds a tab, a deleted one closes its tab (while the navigation is open). A panel that Obsidian left as “plugin
no longer active” placeholder is rebuilt on start. `scripts/validate-vault.mjs` checks every `_nav.md`: lines it cannot read and
links that resolve to no note or to more than one.

**Read-only sets.** `readonly: true` (or `nur-lesen: true`) in the frontmatter of a `_nav.md` keeps the
notes of its folder in reading view, also on mobile and however they are opened (link, search, history,
new tab). The edit button is hidden and the command to switch the mode does nothing. The next note in the
same tab gets back the mode the tab had before. The `_nav.md` itself stays editable, a folder with its own
`_nav.md` follows that one, and the setting only works while the plugin shows the navigation. Notes
outside the folder stay as they are, even if the set links to them. What Obsidian's reading view lets you
change (checkboxes, properties, the title) and the editor of canvas cards are not blocked.

**Shared with Work Cards.** The module `src/nav/` is the same in
[obsidian-work-cards](https://github.com/axelcypher/obsidian-work-cards); change it in one repo and
copy it to the other. Each plugin has its own view type, commands, CSS prefix (`hv-nav-`, `wc-nav-`)
and setting. With both active, only Homelab Views shows the navigation; Work Cards hides its ribbon
icon and commands and shows a hint in its panel. To use the panel of Work Cards instead, switch the
navigation off here. The plugins agree through `docNavActive()` on the plugin and the workspace event
`axlc-doc-nav:changed` (`src/nav/view.ts`).
## Settings

| Setting | Default | |
|---|---|---|
| Wurzelordner | `homelab-docs/docs` | Notes in this folder (with subfolders) make up the central views |
| Kartenansicht in der Notiz | on | Automatic card view in notes with homelab frontmatter |
| Position der Karten | seitlich | *seitlich*: backups and tasks as compact rows beside the text (falls back to compact on top); *oben*: below the properties; *unten*: at the end of the note |
| Zeitzone für die Anzeige | `Europe/Berlin` | IANA zone for next runs and the weekly schedule |
| Doku-Navigation zeigen | on | Side panel from every `_nav.md` (see Doku-Navigation) |
| Set folgt der Notiz | on | Show the tab of the open note's set when the visible set does not list it |

Commands: **Kartenansicht in Notizen ein- oder ausschalten**, **Doku-Navigation öffnen**, **Aktuelle Notiz in der Doku-Navigation zeigen**.

All views update live when frontmatter changes (`metadataCache` `changed`/`resolved`), and once a
minute for the next-run times.

## Time zones

Fixed times are interpreted in the block's `tz` with the Intl API (no bundled tz database). A
time that does not exist because the clock jumps forward (02:30 on the last Sunday of March in
`Europe/Berlin`) runs at 03:30; a time that occurs twice when the clock goes back counts once, at
its first occurrence (the `Temporal` “compatible” rule). Schedules in `UTC` are shown converted
to the display zone, with the original time next to it.

## Development

```bash
npm install
npm run build     # tsc --noEmit + esbuild → main.js
npm test          # unit tests (node --test) on a pre-built bundle of the pure modules
npm run shots     # visual harness: renders all views with the fixtures, light and dark, via Playwright
```

`harness/fixtures/` contains invented notes in the style of the vault's examples
(`homelab-docs/_agents/karten/beispiele/`), among them one with deliberate schema errors. The harness page (`harness/out/index.html`) imitates Obsidian's
default theme variables, so the styles can be checked outside Obsidian. `&phone=1` imitates Obsidian on
a phone (body classes `is-mobile is-phone`, larger UI fonts, compact note cards); the phone shots use it.
`?view=nav` shows the Doku-Navigation with the sets in `harness/nav/`. With `HV_APP_CSS=<Obsidian's app.css>`
at build time and `&app=1`, the page uses Obsidian's own styles instead of the approximation (app.css is
not part of the repo; it is inside `obsidian-<version>.asar`).

Source layout: `src/model` (parsers and validators), `src/schedule` (time zones, next run,
occurrences, overlaps), `src/render` (DOM renderers, no Obsidian dependency), `src/main.ts`,
`src/store.ts`, `src/firewall-store.ts`, `src/inject.ts`, `src/settings.ts` (Obsidian glue), `src/nav` (Doku-Navigation, shared with Work Cards), `styles.css` (Obsidian CSS
variables only).

### Checking the vault

`scripts/validate-vault.mjs` runs every frontmatter block of the vault (network-flow, backup, tasks,
app, energy, ha, ha-registry) and every `homelab-tree`, `homelab-flow` and `homelab-firewall` code block and every `_nav.md` through the
plugin's core and prints all issues (for `ha` it reads the headings of the note as well). It needs `npm ci && npm test` in the plugin
checkout first (that builds `build/test/core.mjs`):

```bash
HV_PLUGIN=<path to obsidian-homelab-views> node scripts/validate-vault.mjs <vault root or homelab-docs/docs> [--overlaps]
```

The last line must show `issues 0`. Deviations of Home Assistant from the naming rules are printed as
`ABWEICHUNG` lines and counted as `ha deviations`, not as issues. `--overlaps` also lists schedule collisions of tasks with other
jobs for one week. Folders `_privat`/`_private` are skipped.

## Installation

Installed and updated by the [Revamp Manager](https://github.com/axelcypher/obsidian-revamp-manager)
once the repo carries the topic `axlc-obsidian-revamp` and has a release. Releases happen on their own:
when a push to `main` carries a new version in `manifest.json`, `.github/workflows/ci.yml` (the shared
Obsidian workflow from [ci-workflows](https://github.com/axelcypher/ci-workflows) with `release-on-main`)
tags it and publishes `main.js`, `manifest.json` and `styles.css`. Pushes to `dev` publish a `dev` pre-release.

## Notes

- The automatic card is placed into Obsidian's view DOM (next to the properties in reading view and
  Live Preview). These class names are not public API; if a future Obsidian version changes them,
  the `homelab-card` block keeps working.
- There is no card in source mode, in hover previews, embeds or PDF export – use a `homelab-card`
  block there.
