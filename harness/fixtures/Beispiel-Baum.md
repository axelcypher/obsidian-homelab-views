---
tags: [beispiel]
---

# Beispiel-Baum

Baumansicht mit dem Codeblock `homelab-tree` (erfundene Pfade nach dem Muster des KV-Konzepts).

```homelab-tree
title: Zielbild Vault-KV „apps“
mono: true
categories:
  kv:      { color: grau, label: "ein KV-Mount", icon: database }
  server:  { color: blau, label: "server/ – läuft auf Servern", icon: server }
  windows: { color: lila, label: "windows/ – läuft auf helen", icon: monitor }
  extern:  { color: orange, label: "extern/ – fremde Anbieter", icon: globe }
  agent:   { color: grün, label: "von Agents gepflegt", icon: bot }
---
apps | ein KV für alle Apps #kv
  server/ | Docker, k3s, LXC, VM, Geräte #server
    <app>/ | ein Ordner je App, egal wo sie läuft
      app | eigene Secrets der App
      db | Datenbank-Zugang: `DB_USER`, `DB_PASSWORD` @Dump-Jobs
      oauth | `CLIENT_ID`, `CLIENT_SECRET` @authentik
      api-<zweck> | Zugang, den das System für andere ausstellt @"andere Dienste"
      agent | von Agents erzeugte Werte #agent @Claude
  windows/ | Tools auf helen, verteilt über Castellan #windows
    <tool>/
      app @Castellan
      agent #agent @Claude
  extern/ | fremde Anbieter, die mehrere Apps teilen #extern
    <anbieter>/
      <zweck> | z. B. `github/obsidian-vault-rw` !"Regel 3"
```

```homelab-tree
title: Wer liest mit (Beispiele)
mono: true
open: 2
categories:
  server:  { color: blau, label: "server/" }
  windows: { color: lila, label: "windows/" }
  agent:   { color: grün, label: "von Agents gepflegt", icon: bot }
---
apps/server/ | die App liest immer alle eigenen Unterkeys #server
  immich/
    app
    db
    oauth | `CLIENT_ID`, `CLIENT_SECRET` @authentik
    api-mcp @mcp-server
  komodo/ | [[Beispiel-Komodo]]
    app | Bootstrap
    api-read | Lesekonto @network-flow @crontab-ui @homepage
  + helio/
    app
    agent #agent @Claude
apps/windows/ #windows
  tessera/
    app @"Castellan auf helen"
```
