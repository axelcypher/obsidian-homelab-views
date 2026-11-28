---
tags: [homelab, energie, beispiel]
energy:
  - schema: 1
    name: Beispiel-WR-Ost
    kind: inverter
    vendor: SMA
    model: SB5.0-1AV-41
    serial: "3000000001"
    firmware: 4.1.2.R
    site: beispielhof
    status: active
    rating: {ac-kw: 5.0, dc-kwp: 6.2, phases: 1}
    protocols:
      - {type: modbus-tcp, port: 502, unit: 3, function: 4, access: read, verified: 2026-11-20}
      - {type: https, port: 443}
    registers: "[[Beispiel Modbus-Register]]"
    consumers: [beispiel-energie]
  - schema: 1
    name: Beispiel-Hybrid-WR
    kind: inverter-hybrid
    vendor: SMA
    model: STP10.0-3SE
    serial: "3000000002"
    firmware: 1.7.6.R
    site: beispielhof
    status: active
    rating: {ac-kw: 10, phases: 3, mppt: 2}
    protocols:
      - {type: modbus-tcp, port: 502, unit: 3, function: 4, access: read-write, verified: 2026-11-25, note: "Schreiben nur für die Batterie-Vorgabe freigegeben"}
      - {type: https, port: 443}
    registers: "[[Beispiel Modbus-Register]]"
    consumers: [beispiel-energie]
  - schema: 1
    name: Beispiel-Batterie
    kind: battery
    vendor: BYD
    model: Battery-Box Premium HVS 7.7
    site: beispielhof
    status: active
    attached-to: Beispiel-Hybrid-WR
    rating: {capacity-kwh: 7.68, chemistry: lfp}
    note: Werte über die Register des Hybrid-Wechselrichters
  - schema: 1
    name: Beispiel-Zähler
    kind: meter
    vendor: SMA
    model: Energy Meter 2.0
    site: beispielhof
    status: active
    protocols:
      - {type: speedwire, port: 9522, note: "nur Multicast, kommt nicht durch WireGuard"}
  - schema: 1
    name: Beispiel-Wallbox-Gateway
    kind: gateway
    vendor: Waveshare
    model: RS485 TO ETH (B)
    site: beispielhof
    status: active
    protocols:
      - {type: modbus-rtu-over-tcp, port: 4196, unit: 1, function: 3, access: read, verified: 2026-11-25}
      - {type: http, port: 80, enabled: false, note: "Weboberfläche abgeschaltet"}
  - schema: 1
    name: Beispiel-Wallbox
    kind: wallbox
    vendor: ABB
    model: Terra AC 11
    site: beispielhof
    status: unknown
    attached-to: Beispiel-Wallbox-Gateway
    rating: {ac-kw: 11, phases: 3}
    protocols:
      - {type: modbus-rtu, unit: 1, function: 3, note: "Registerkarte noch nicht bestätigt"}
  - schema: 1
    name: Beispiel-Alt-Speicher
    kind: inverter
    vendor: SMA
    model: Sunny Boy Storage 2.5
    site: beispielhof
    status: retired
    rating: {ac-kw: 2.5, phases: 1}
network-flow:
  - {schema: 3, kind: device, name: Beispiel-WR-Ost, type: other, addresses: [{ip: 192.168.50.21, subnet: beispielhof-lan, mac: "00:40:ad:00:00:21"}]}
  - {schema: 3, kind: device, name: Beispiel-Hybrid-WR, type: other, addresses: [{ip: 192.168.50.22, subnet: beispielhof-lan, mac: "00:15:bb:00:00:22"}]}
  - {schema: 3, kind: device, name: Beispiel-Zähler, type: other, addresses: [{ip: 192.168.50.23, subnet: beispielhof-lan, mac: "00:d0:93:00:00:23"}]}
  - {schema: 3, kind: device, name: Beispiel-Wallbox-Gateway, type: other, addresses: [{ip: 192.168.50.30, subnet: beispielhof-lan, mac: "40:d6:3c:00:00:30"}]}
---
# Beispiel PV-Anlage

Erfundene Beispieldaten für den Schlüssel `energy` (Schema 1).
