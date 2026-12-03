# Beispiel-Tabellen

Erfundene Beispiele für die Tabellenkarten. Jede Karte ersetzt eine wiederkehrende Tabellenart der Doku.

## Inhaltsverzeichnis

```homelab-toc
[[Beispiel-VM]] | Docker-Host für die Beispiel-Stacks mit Komodo Core ([[Beispiel-Komodo]])
[[Beispiel-PBS]] | Proxmox Backup Server und NFS-Ziel der restic-Repos
[[Beispiel-Cluster]] | Cluster mit drei Control Planes und zwei Workern
[[Beispiel-App]], [[Beispiel-SSO]] | Beispiel-App mit Datenbank und Anmeldung über SSO
[[Beispiel-Switch]] | 24-Port-Switch im Rack, Uplink zur Firewall
[[Beispiel-PV-Anlage]] | Wechselrichter, Batterie und Zähler, dokumentiert im Kapitel [[Beispiel-HA-Automationen]]
[[Beispiel-Anleitung]] | eine neue VM anlegen: Platten, Netzwerkkarten, Cloud-Init !Anleitung
```

## Inhaltsverzeichnis als Liste

```homelab-toc
title: Anleitungen
layout: liste
columns: [Anleitung, Wofür, Siehe auch]
---
[[Beispiel-VM#Wiederherstellung]] | volle VM aus PBS zurückspielen, danach restic darüberlegen
[[Beispiel-App]] | Image-Tag in `prod.env` anheben und den Stack neu ausrollen | [[Beispiel-Komodo]]
[[Beispiel-Cluster]] | Updates und Neustart eines Nodes, immer nur einer zur Zeit
```

## Eckdaten

```homelab-facts
Maschine | VM 106 auf [[Beispiel-PBS]]
Rolle | k3s-Server (control-plane, etcd), eine von drei etcd-Instanzen
Ressourcen | nicht dokumentiert
Betriebssystem | Debian 12, Kernel `6.1.0-56`, k3s `v1.36.6+k3s1`
Platten | `scsi0` 32 GB auf `local-zfs`, `scsi1` 200 GB für Longhorn
Netz | Adressen und Karten: Karte oben
Cloud-Init | `beispiel-user-data`, `beispiel-network-config` aus `cluster-snippets`
```

## Felder

```homelab-fields
title: Block app
---
`schema` | ja | `1`
`runs-on` | ja | Liste der Maschinen oder ein Cluster, z. B. `[vm-docker-01]` oder `k3s-evangelion`
`hostnames` | nein | Liste der Hostnamen, je Eintrag:
`hostnames[].name` | ja | vollständiger Hostname, z. B. `app.beispiel.invalid`
`hostnames[].entry` | ja | `internet`, `intern` oder `beide`
`hostnames[].cloudflare` | nein | `true`, wenn der Name über den Cloudflare-Proxy läuft; Standard `false`
`ports` | nein | weitere veröffentlichte Ports, je Eintrag `port` und `protocol`
```

## Optionen

```homelab-fields
columns: [Option, Standard, Bedeutung]
---
`title` | – | Überschrift der Karte
`open` | alle | Ebenen, die anfangs offen sind (1 = nur die Wurzeln zeigen ihre Kinder)
`mono` | `false` | Namen in Festbreitenschrift (Pfade, Schlüssel)
```

## MCP-Tools

```homelab-tools
prefix: beispiel_
---
beispiel_list_hosts | read | Listet alle Geräte im Netz mit Name, IP und MAC.
beispiel_get_info | read | Zeigt Modell, Firmware und Laufzeit des Geräts.
beispiel_get_log | read | Liest das Ereignisprotokoll.
  limit | integer | nein | höchstens so viele Zeilen, Standard 100
  since | string | nein | nur Zeilen ab diesem Zeitpunkt (ISO 8601)
beispiel_rename_host | write | Benennt ein Gerät um.
  mac | string | ja | MAC-Adresse des Geräts
  name | string | ja | neuer Name
beispiel_set_static_ip | write | Gibt einem Gerät eine feste Adresse.
  mac | string | ja | MAC-Adresse des Geräts
  ip | string | ja | neue Adresse, z. B. `10.99.0.20`
beispiel_delete_host | write und destructive | Entfernt ein Gerät aus der Liste.
  mac | string | ja | MAC-Adresse des Geräts
beispiel_reboot | write und destructive | Startet das Gerät neu.
beispiel_ping | read | Prüft, ob das Gerät antwortet.
```

## Aufbau

```homelab-parts
Windows-Runner je Repo | Geplante Aufgabe bei der Anmeldung, Ordner `F:\ghr\<repo>` | 5 × Runner.Listener, zusammen ~105 MB privat
ARC-Controller | k3d-Cluster `beispiel-ghost`, Namespace `arc-systems` | ~28 MiB
ARC-Scale-Set je Repo | Namespace `arc-runners-<repo>`, `minRunners: 0` | Listener ~10 MiB je Repo, keine Runner-Pods
Werkzeugordner | `F:\ghr\_tools` | `dotnet`, `pwsh`, je Repo eine eigene Rust-Toolchain
```

## Hardware

```homelab-parts
title: Platten
layout: liste
columns: [Gerät, Modell, Größe, Seriennummer, Verwendung]
---
`nvme0n1` | Beispiel NVMe 1TB | 1 TB | `S6XNNS0T123456` | ZFS-Pool `rpool`, Systemplatten der VMs
`sda` | Beispiel SSD 2TB | 2 TB | `2203E5F1A2B3` | durchgereicht an [[Beispiel-VM]] (Longhorn)
```

## Komponenten

```homelab-versions
columns: [Komponente, Version, Neu, Verwaltet von, Hinweis]
---
Argo CD | `v3.6.3` | `v3.6.3` | Argo CD selbst (App `argocd`) | App of Apps, Tracking per Label
Traefik | `v3.6.15` | `v3.7.1` | Argo CD (`traefik`, `traefik-crds`) | 2 Replikas mit je 96 Mi Speicher-Request, TLSStore `default` mit den Wildcard-Zertifikaten. Vorher Helm-Release, als App in Rancher verwaltet; die CRDs stehen seit einem Update auf OutOfSync und warten auf einen Sync von Hand, weil Argo CD sie nicht automatisch anwendet.
cert-manager | `v1.21.3` | `v1.21.4` | Argo CD (`cert-manager`) | DNS-01 über Cloudflare
Longhorn | `v1.12.2` | `v2.0.0` | Argo CD (`longhorn`, Helm-Chart) | je 2 Replikate auf SSD !wartet
```

## Ablauf

```homelab-steps
title: Umzug auf CloudNativePG
columns: [Schritt, Weg, Inhalt]
---
Cluster anlegen | PR in gitops-homelab | CNPG-Cluster `beispiel-pg` mit zwei Instanzen, Daten noch leer !erledigt
Daten übernehmen | Job im Cluster | Dump der alten Datenbank einspielen und Zeilen zählen !erledigt
App umstellen | PR in gitops-homelab | Verbindung auf den neuen Service, alte Datenbank bleibt stehen !läuft
  Wartungsfenster ansagen | Tobias | –
  Stack neu ausrollen | Argo CD | –
Alte Datenbank abbauen | Freigabekarte | erst nach einer Woche ohne Fehler !wartet
```

## Gegenüberstellung

```homelab-compare
columns: [Merkmal, VictoriaLogs + Vector, Loki + Alloy]
chosen: VictoriaLogs + Vector
---
Speicher je Tag | etwa 0,4 GB | etwa 1,1 GB
Abfrage | LogsQL, volle Textsuche | LogQL, nur über Labels schnell
Betrieb | eine Binärdatei, ein Volume | mehrere Dienste, Objektspeicher empfohlen
MCP-Anbindung | vorhanden | fehlt
```

## Entscheidungen

```homelab-decisions
Was übernimmt Castellan von HASS.Agent? | Meldungen mit Knöpfen und die Sprachansagen, denn beide laufen heute in drei Automationen | Tobias 01.12.: beides, Castellan übernimmt auch die Sprachansagen
Wie kommen die Meldungen zu Castellan? | MQTT über den Mosquitto von Home Assistant, wie heute bei HASS.Agent | offen
Wohin, wenn helen aus ist? | kritische Fehler zusätzlich aufs Handy, auf helen beim nächsten Start nachliefern | offen
```

## Probleme

```homelab-problems
Gateway meldet `401 Unauthorized` | Token im Add-on fehlt oder ist abgelaufen | neues Token in Home Assistant anlegen und in den Add-on-Optionen eintragen
Tools fehlen nach dem Start | Server startet vor Home Assistant und findet die API nicht | Add-on neu starten, sobald Home Assistant läuft
Antworten brechen nach 30 s ab | Proxy-Timeout von Caddy | `transport http { read_timeout 5m }` im Eintrag setzen
```

## Befehle

```homelab-commands
`rcon-cli list` | zeigt, wer online ist
`rcon-cli save-all flush` | schreibt die Welt sofort auf die Platte
`rcon-cli whitelist add <name>` | nimmt einen Spieler in die Whitelist auf
```

```homelab-commands
columns: [Engine, Befehl]
---
PostgreSQL | `psql -U app -d app < dump.sql`
MariaDB | `mariadb -u app -p app < dump.sql`
SQLite | `sqlite3 app.db < dump.sql`
```
