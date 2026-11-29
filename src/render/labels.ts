/** German labels and colour assignment for the UI. */
import type { BackupSystem, RetentionCount } from "../model/backup";
import type { TaskKind, TaskRunnerKind } from "../model/tasks";

export const SYSTEM_LABEL: Record<BackupSystem, string> = {
	pbs: "PBS",
	"pbs-vm": "PBS-VM",
	restic: "restic",
	dumps: "Dumps",
	longhorn: "Longhorn",
	homeassistant: "Home Assistant",
	opnsense: "OPNsense",
};

/** Obsidian colour variable per system (`--color-<name>`), used only as a calm tint. */
export const SYSTEM_COLOR: Record<BackupSystem, string> = {
	pbs: "blue",
	"pbs-vm": "cyan",
	restic: "green",
	dumps: "purple",
	longhorn: "orange",
	homeassistant: "yellow",
	opnsense: "red",
};

/** Who starts a task; the four kinds stay apart in every view. */
export const RUNNER_LABEL: Record<TaskRunnerKind, string> = {
	cron: "Host-Cron",
	k3s: "k3s-CronJob",
	komodo: "Komodo",
	app: "App-intern",
};

export const RUNNER_HINT: Record<TaskRunnerKind, string> = {
	cron: "Crontab auf einem Host (Proxmox-Node, VM, Bare Metal)",
	k3s: "CronJob im k3s-Cluster",
	komodo: "Zeitplan einer Komodo-Prozedur oder -Aktion",
	app: "eigener Zeitplan der App",
};

export const RUNNER_ICON: Record<TaskRunnerKind, string> = {
	cron: "terminal",
	k3s: "boxes",
	komodo: "workflow",
	app: "app-window",
};

export const TASK_KIND_LABEL: Record<TaskKind, string> = {
	reboot: "Neustart",
	update: "Update",
	cleanup: "Aufräumen",
	check: "Prüfung",
	maintenance: "Wartung",
	other: "Sonstiges",
};

export const JOB_LABEL: Record<string, string> = {
	prune: "Prune",
	verify: "Verify",
	gc: "GC",
	sync: "Sync",
};

export const RETENTION_LABEL: Record<RetentionCount, string> = {
	"keep-last": "letzte",
	"keep-hourly": "stündlich",
	"keep-daily": "täglich",
	"keep-weekly": "wöchentlich",
	"keep-monthly": "monatlich",
	"keep-yearly": "jährlich",
};

export const SOURCE_LABEL: Record<string, string> = {
	pbs: "PBS",
	restic: "restic",
	files: "Dateien",
	longhorn: "Longhorn",
	"pbs-datastore": "PBS-Datastore",
};

export const KIND_LABEL: Record<string, string> = {
	app: "App",
	machine: "Maschine",
	device: "Gerät",
	cluster: "Cluster",
	subnet: "Subnetz",
	site: "Standort",
	rack: "Rack",
	zigbee: "Zigbee",
};

export const KIND_ICON: Record<string, string> = {
	app: "app-window",
	machine: "server",
	device: "hard-drive",
	cluster: "layers",
	subnet: "network",
	site: "map-pin",
	rack: "server",
	zigbee: "radio",
};

export const PLATFORM_LABEL: Record<string, string> = {
	k3s: "k3s",
	docker: "Docker",
	"ha-addon": "HA-Add-on",
	host: "Host",
};

export const APP_STATUS_LABEL: Record<string, string> = {
	running: "läuft",
	stopped: "gestoppt",
	planned: "geplant",
	retired: "stillgelegt",
};

export const DEPLOY_LABEL: Record<string, string> = {
	argocd: "Argo CD",
	komodo: "Komodo",
	addon: "Add-on",
	manual: "von Hand",
};

export const UPDATE_LABEL: Record<string, string> = {
	none: "aktuell",
	patch: "Patch",
	minor: "Minor",
	major: "Major",
};

export const DB_ENGINE_LABEL: Record<string, string> = {
	postgres: "PostgreSQL",
	mariadb: "MariaDB",
	mysql: "MySQL",
	mongo: "MongoDB",
	sqlite: "SQLite",
	redis: "Redis",
	valkey: "Valkey",
	other: "andere",
};

export const ENERGY_KIND_LABEL: Record<string, string> = {
	inverter: "Wechselrichter",
	"inverter-hybrid": "Hybrid-Wechselrichter",
	battery: "Batterie",
	meter: "Energiezähler",
	wallbox: "Wallbox",
	gateway: "Gateway",
	other: "Sonstiges",
};

export const ENERGY_KIND_ICON: Record<string, string> = {
	inverter: "sun",
	"inverter-hybrid": "sun",
	battery: "battery-charging",
	meter: "gauge",
	wallbox: "plug-zap",
	gateway: "router",
	other: "zap",
};

export const ENERGY_STATUS_LABEL: Record<string, string> = {
	active: "aktiv",
	offline: "offline",
	retired: "außer Betrieb",
	unknown: "unklar",
};

export const ENERGY_PROTOCOL_LABEL: Record<string, string> = {
	"modbus-tcp": "Modbus TCP",
	"modbus-rtu-over-tcp": "Modbus RTU über TCP",
	"modbus-rtu": "Modbus RTU (RS485)",
	speedwire: "Speedwire",
	http: "HTTP",
	https: "HTTPS",
	other: "anderer Zugang",
};

export const ENERGY_ACCESS_LABEL: Record<string, string> = {
	read: "nur lesen",
	"read-write": "lesen + schreiben",
};

export const ZIGBEE_ROLE_LABEL: Record<string, string> = {
	coordinator: "Koordinator",
	router: "Router",
	"end-device": "Endgerät",
};

export const TYPE_LABEL: Record<string, string> = {
	vm: "VM",
	lxc: "LXC",
	host: "Host",
	switch: "Switch",
	"access-point": "Access Point",
	router: "Router",
	nas: "NAS",
	ups: "USV",
	other: "Sonstiges",
};

export const ROLE_LABEL: Record<string, string> = {
	management: "Management",
	admin: "Admin-Ebene",
	server: "Server",
	iot: "IoT",
	clients: "Endgeräte",
	guest: "Gäste",
	development: "Entwicklung",
	gameserver: "Gameserver",
	storage: "Backup/Storage",
	vpn: "VPN",
};

export const ENTRY_LABEL: Record<string, string> = {
	internet: "Internet",
	intern: "Intern",
	beide: "Internet + intern",
};

export const CONNECTION_LABEL: Record<string, string> = {
	copper: "Kupfer",
	fibre: "Glasfaser",
	usb: "USB",
	power: "Strom",
	wifi: "WLAN",
	virtual: "virtuell",
	vpn: "VPN",
};

export const HA_KIND_LABEL: Record<string, [string, string]> = {
	automation: ["Automation", "Automationen"],
	script: ["Skript", "Skripte"],
	helper: ["Helfer", "Helfer"],
	timer: ["Timer", "Timer"],
	scene: ["Szene", "Szenen"],
	group: ["Gruppe", "Gruppen"],
	blueprint: ["Blueprint", "Blueprints"],
	template: ["Template", "Templates"],
};

export const HA_KIND_ICON: Record<string, string> = {
	automation: "bot",
	script: "scroll-text",
	helper: "toggle-left",
	timer: "timer",
	scene: "palette",
	group: "group",
	blueprint: "drafting-compass",
	template: "braces",
};

/** Kind of helper by entity domain. */
export const HA_HELPER_LABEL: Record<string, string> = {
	input_boolean: "Schalter",
	input_number: "Zahl",
	input_text: "Text",
	input_select: "Auswahl",
	input_datetime: "Datum/Uhrzeit",
	input_button: "Taste",
	counter: "Zähler",
	schedule: "Zeitplan",
};

export const HA_STATE_LABEL: Record<string, string> = {
	active: "aktiv",
	disabled: "deaktiviert",
	orphaned: "verwaist",
	planned: "geplant",
};

export const HA_MODE_LABEL: Record<string, string> = {
	single: "einzeln",
	restart: "Neustart",
	queued: "Warteschlange",
	parallel: "parallel",
};

export const HA_SOURCE_LABEL: Record<string, string> = {
	ui: "UI",
	package: "Package",
	alarmo: "Alarmo",
};

export function plural(n: number, one: string, many: string): string {
	return `${n} ${n === 1 ? one : many}`;
}
