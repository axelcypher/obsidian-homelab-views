---
ha:
  - schema: 1
    kind: script
    name: Wecker Schlafzimmer
    entity: script.wecker_schlafzimmer
    id: wecker_schlafzimmer
    what: Weckt mit Licht und Ansage im Schlafzimmer.
    area: schlafzimmer
    category: Notifications
    labels: [tts, notifications, wecker]
    mode: single
    uses: [tts.google_ai_tts, media_player.schlafzimmer_google_mini]
    section: "Skripte (`scripts.yaml`)"
  - schema: 1
    kind: script
    name: TTS/Broadcast abspielen
    entity: script.tts_broadcast
    id: tts_broadcast
    what: Spielt die Nachricht aus dem Dashboard auf dem gewählten Lautsprecher ab.
    area: home
    category: Notifications
    labels: [tts, notifications]
    uses: [input_text.tts_broadcast_nachricht, input_select.tts_broadcast_ziel]
  - schema: 1
    kind: helper
    name: Automatisches Licht aus
    entity: input_boolean.gaeste_im_wohnzimmer
    id: gaeste_im_wohnzimmer
    what: Gästemodus im Wohnzimmer; an = Bewegung schaltet kein Licht.
    area: wohnzimmer
    category: Wohnzimmer
    source: package
    file: packages/wohnzimmer.yaml
    legacy-name: true
    section: Helfer
  - schema: 1
    kind: helper
    name: TTS/Broadcast Nachricht
    entity: input_text.tts_broadcast_nachricht
    id: nachricht
    what: Text, den das Dashboard ansagen lässt.
    category: Frontend
    section: Helfer
  - schema: 1
    kind: timer
    name: Haustür Summer Cooldown
    entity: timer.haustur_summer_cooldown
    id: haustur_summer_cooldown
    what: Sperrt den Summer nach dem Öffnen für 5 Minuten.
    section: Helfer
  - schema: 1
    kind: blueprint
    name: Hue Dimmer Switch
    blueprint: axelcypher/action_switch_hue_dimmer.yaml
    what: Belegt die vier Tasten eines Hue Dimmer Switch mit Aktionen.
    section: Blueprints
---
# Beispiel-HA-Skripte

Erfundene Beispieldaten für die Homelab Views: Skripte, Helfer und ein Blueprint.

## Helfer

## Skripte (`scripts.yaml`)

### TTS/Broadcast abspielen (`script.tts_broadcast`)

## Blueprints
