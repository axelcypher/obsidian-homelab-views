---
network-flow:
  - schema: 1
    kind: machine
    name: beispiel-fw
    type: vm
    host: pve-01
    addresses:
      - ip: 10.20.0.1
        subnet: lan
        mac: f6:f6:b0:00:99:01
      - ip: 10.50.0.1
        subnet: backup
        mac: f6:f6:b0:00:99:01
      - ip: 10.10.0.1
        subnet: beispiel-wg
    web-interface: 10.20.0.1:8443
  - schema: 3
    kind: subnet
    name: lan
    network: 10.20.0.0/16
    vlan: 8
    medium: LAN
    role: server
  - schema: 3
    kind: subnet
    name: backup
    network: 10.50.0.0/24
    vlan: 5
    medium: LAN
    role: storage
  - schema: 3
    kind: subnet
    name: beispiel-wg
    network: 10.10.0.0/24
    vlan: null
    medium: WireGuard
    role: vpn
  - schema: 1
    kind: site
    name: Beispielstandort
    subnet: beispiel-wg
backup:
  schema: 1
  id: beispiel-fw-config
  system: opnsense
  what: Konfiguration (config.xml)
  source: {files: "10.30.0.5:/volume1/backup/opnsense", pattern: "config-*.xml"}
  schedule: {times: ["04:00"]}
  tz: Europe/Berlin
  grace: 1h
  retention: {max-age: 30d}
---
# Beispiel-Firewall

Erfundene Beispieldaten für die Homelab Views.

## Grundregeln

```homelab-firewall
LANlan,LANbackup,WGbeispiel 31 | TCP/UDP | PASS | any > Firewall:domain @DNS !v46
LANlan,WGbeispiel 111 | ANY | PASS | any > !net_local via WAN_PPPOE @INTERNET
LANbackup 2329 | ANY | BLOCK | any > any @ANY
WGbeispiel 4029 | ANY | PASS | net_beispiel_wg > net_lan @ANY
* 1 | ANY | PASS | 10.20.0.40 > any via VPN_EXIT @VPN_TEST !aus
LANlan 999 | ICMP | PASS | vm_beispiel > 10.20.0.97:80 @PING
```
