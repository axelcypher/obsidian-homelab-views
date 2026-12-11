---
app:
  schema: 1
  name: beispiel-app
  what: Erfundene Beispiel-App mit Weboberfläche und Datenbank
  platform: docker
  deploy: {komodo: beispiel-app}
  repo: apps/docker/beispiel-app
  versions:
    - {name: example/beispiel-app, version: 2.4.1, latest: 3.0.0, update: major, source: "https://example.invalid/releases"}
    - {name: postgres, version: "16", latest: "16", update: none}
  checked: 2026-11-27
  secrets:
    - {path: kv/docker-secrets/beispiel-app, keys: [DB_PASSWORD, ADMIN_TOKEN]}
    - {path: kv/docker-secrets/persistent-data-backup, keys: [BACKUP_PASSWORD], from: backup}
  storage:
    - {path: /data/persistent/beispiel-app, what: Uploads}
    - {path: /data/db/beispiel-app, what: PostgreSQL}
  databases:
    - {engine: postgres, name: beispiel}
  links:
    - {title: Doku, url: "https://example.invalid/docs"}
network-flow:
  - schema: 1
    kind: app
    name: beispiel-app
    runs-on: [beispiel-vm]
    hostnames:
      - name: beispiel.k8s.example.invalid
        entry: intern
        target: 10.20.0.99:443
        traefik: traefik-02
backup:
  - schema: 1
    id: beispiel-app-dump
    system: dumps
    engine: postgres
    format: dump
    source: {restic: "10.50.0.101:/backup/docker/dumps/99", host: docker-99, tag: dumps, path: /dumps/beispiel-app}
    schedule: {times: ["07:15", "13:15", "19:15", "23:15"]}
    tz: Europe/Berlin
    grace: 1h
    retention: {keep-last: 4, keep-daily: 7, keep-weekly: 4}
  - schema: 1
    id: beispiel-app-dump-nas
    system: dumps
    copy-of: beispiel-app-dump
    engine: postgres
    format: dump
    source: {files: "10.30.0.5:/volume1/backup/database/docker-99/beispiel-app", pattern: "*/*.gz"}
    schedule: {weekdays: [sun], times: ["23:15"]}
    tz: Europe/Berlin
    grace: 2h
    retention: {keep-weekly: 3, keep-monthly: 3}
monitoring:
  schema: 1
  gatus: ["Beispiel-App"]
  regeln: ["DockerBackupFehler"]
  dashboards:
    - {title: "Hardware 1 Überblick", url: "https://grafana.example.invalid/d/hw-01-ueberblick"}
  luecken: ["Login wird nicht eigens geprüft"]
---
# Beispiel-App

Erfundene Beispieldaten für die Homelab Views.

## Netz und Firewall

Von außen über die Firewall, intern nur aus dem Servernetz.

```homelab-firewall
title: Regeln für Beispiel-App
---
WAN 310 | TCP | PASS | cloudflare_ips > 10.20.0.99:443 @HTTPS | nur über Cloudflare
LANservers 320 | TCP | PASS | vm_beispiel > 10.20.0.99:5432 @POSTGRES
LANlan 330 | TCP | PASS | net_lan > svc_beispiel_app:tcp_beispiel @API !log
LANlan 340 | UDP | PASS | 10.20.0.98 > 10.20.0.99:8125 @STATSD | alter Weg !aus
```

Port-Forward dazu (vor den Filterregeln ausgewertet):

```homelab-firewall
WAN 300 | TCP | NAT | cloudflare_ips > WAN-IP:443 => 10.20.0.99 @HTTPS | Reverse Proxy !reflexion
```
