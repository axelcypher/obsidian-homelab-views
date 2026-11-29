---
ha-registry:
  schema: 1
  checked: 2026-11-29
  areas:
    - {id: wohnzimmer, name: Wohnzimmer, alias: whn}
    - {id: kuche, name: Küche, alias: kuch}
    - {id: schlafzimmer, name: Schlafzimmer, alias: slf}
    - {id: badezimmer, name: Badezimmer, alias: bad}
    - {id: flur, name: Flur, alias: flr}
    - {id: buro, name: Büro}
    - {id: keller, name: Keller, alias: kel}
    - {id: home, name: Zuhause}
  categories:
    automation: [Badezimmer, Büro, Flur, Küche, Schlafzimmer, Wohnzimmer, Wohnung, Notifications, Alarmanlage, Events]
    automation-legacy: [Klima, Haushaltsgeräte, Beleuchtungssteuerung]
    script: [Alarmanlage, Notifications, Helen]
    helper: [Badezimmer, Büro, Flur, Küche, Schlafzimmer, Wohnzimmer, Keller, Frontend]
  labels:
    - {id: beleuchtung, name: Beleuchtung, icon: "mdi:lightbulb-auto", color: amber}
    - {id: prasenz_automation, name: Präsenz, icon: "mdi:motion-sensor", color: indigo}
    - {id: heizung, name: Heizung, icon: "mdi:radiator", color: deep-orange}
    - {id: notifications, name: Notifications, icon: "mdi:bell", color: cyan}
    - {id: tts, name: TTS, icon: "mdi:account-voice", color: purple}
    - {id: fernbediener, name: Fernbediener, icon: "mdi:remote"}
    - {id: wecker, name: Wecker, icon: "mdi:alarm", color: pink}
    - {id: medien, name: Medien, icon: "mdi:television-play", color: green}
    - {id: backed_entities, name: Backend Entity}
---
# Beispiel-HA-Benennung

Erfundene Beispieldaten für die Homelab Views: die Prüfgrundlage `ha-registry` (Bereiche, Kategorien je Scope, Labels).
