---
tags: [beispiel]
---
# Beispiel-Fluss

```homelab-flow
title: Zigbee und MQTT
categories:
  dev:      { color: orange, label: "Geräte", icon: cpu }
  addon:    { color: lila, label: "Add-ons", icon: puzzle }
  broker:   { color: grau, label: "Broker", icon: radio }
  consumer: { color: blau, label: "Abnehmer", icon: monitor }
---
SLZB-MR3U | `10.3.0.4`, LAN an SG300 gi7 | Wandschrank #dev
Tasmota-Geräte #dev
Xiaomi Mi Scale | BLE-Add-on #dev
HASS.Agent | PC helen #dev
Zigbee2MQTT | Add-on #addon
Mosquitto | `10.2.0.3:1883` #broker
HA (mqtt) #consumer
network-flow #consumer

SLZB-MR3U -> Zigbee2MQTT -> Mosquitto
Tasmota-Geräte & Xiaomi Mi Scale & HASS.Agent -> Mosquitto
Mosquitto -> HA (mqtt)
Mosquitto -> network-flow | nur lesen, 3 Topics
```

```homelab-flow
title: MCP-Gateway
categories:
  zugang:  { color: orange, label: "Zugang", icon: shield }
  gateway: { color: lila, label: "Gateway", icon: workflow }
  server:  { color: blau, label: "MCP-Server im Stack", icon: server }
  extern:  { color: grau, label: "andere Stacks und extern", icon: globe }
---
Claude Code / claude.ai | Bearer `MCP_GATEWAY_API_KEY` #zugang
Gatus | k3s #zugang
Caddy und Traefik | OPNsense, vm-docker-01 | Rate-Limit 30/60 #zugang
mcp-gateway | `:3000/mcp`, agentgateway #gateway
mcp-stack | Netz bridge #server
  proxmox_ | sol.beryllium.axlc.de
  opnsense_ | firewall.axlc.de
  k3s_ | `10.8.0.100:6443`
  fritzbox_ | über wg0 !neu
extern #extern
  obsidian-vault_ | obsidian.mcp.oxygen.axlc.de
  cloudflare_ | mcp.cloudflare.com

Claude Code / claude.ai -> Caddy und Traefik -> mcp-gateway
Gatus ..> Caddy und Traefik | /healthz, ohne Key
mcp-gateway -> proxmox_ & opnsense_ & k3s_ & fritzbox_
mcp-gateway -> obsidian-vault_ & cloudflare_
```

```homelab-flow
title: Wireguard
categories:
  peer: { color: orange, label: "Gegenstellen", icon: router }
  wg:   { color: blau, label: "Tunnel auf OPNsense", icon: lock }
---
FRITZ!Box Pantheon | `192.168.0.0/16` #peer
mobile peers #peer
OPNsense | WAN (PPPoE) #wg
  wg1 WGpantheon | subnet pantheon
  wg2 WGneon | subnet neon
  wg0 VPNpantheon_exit | `192.168.0.201/32`
FRITZ!Box | MyFRITZ:50989 | gateway `192.168.178.1` #peer

FRITZ!Box Pantheon -> wg1 WGpantheon | 52421/udp
mobile peers -> wg2 WGneon | 51825/udp
wg0 VPNpantheon_exit <-> FRITZ!Box | ausgehend
```
