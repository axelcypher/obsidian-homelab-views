---
ha:
  - schema: 1
    kind: automation
    name: "Küche/Bewegungsmelder >> Küchenzeile"
    entity: automation.neue_automation
    id: "1773776496467"
    what: Bewegung in der Küche schaltet die Küchenzeile an, nach 2 Minuten ohne Bewegung wieder aus.
    area: kuche
    category: Küche
    labels: [prasenz_automation, beleuchtung]
    mode: restart
    triggers: ["binary_sensor.kuche_sensoren_bewegung@on", "binary_sensor.kuche_sensoren_bewegung@off 2m"]
    uses: [light.kuche_kuchenzeile]
    changed: 2026-11-27
  - schema: 1
    kind: automation
    name: "Badezimmer/Bewegungssteuerung > Badezimmer Hintergrund"
    entity: automation.bewegungssteuerung_badezimmer_hintergrund
    id: "1773782763150"
    what: Bewegung im Bad schaltet das Hintergrundlicht.
    area: badezimmer
    category: Badezimmer
    labels: [prasenz_automation, beleuchtung]
  - schema: 1
    kind: automation
    name: "Schlafzimmer/Hue Remote >> Schlafzimmer"
    entity: automation.hue_remote_schlafzimmer
    id: "1773907261230"
    what: Die Hue-Fernbedienung am Bett steuert Deckenlampe und Ambiente.
    area: schlafzimmer
    category: Schlafzimmer
    labels: [fernbediener]
    blueprint: axelcypher/action_switch_hue_dimmer.yaml
    devices: ["Schlafzimmer/Hue Remote"]
  - schema: 1
    kind: automation
    name: "Wohnzimmer/12 Uhr >> Automatisches Licht aus@OFF"
    entity: automation.wohnzimmer_gaste_12_uhr_aus
    id: "1796500000001"
    what: Setzt um 12 Uhr den Gästemodus im Wohnzimmer zurück.
    area: wohnzimmer
    category: Wohnzimmer
    labels: [beleuchtung]
    triggers: ["time 12:00"]
    uses: [input_boolean.gaeste_im_wohnzimmer]
    checkpoint: checkpoint_20261128_234235
    changed: 2026-11-28
  - schema: 1
    kind: automation
    name: "Tobias@HOME>> Haustür Summer@ON"
    entity: automation.tobias_home_haustur_summer_on
    id: "1774460444398"
    what: Kommt Tobias nach Hause, summt die Haustür einmal; danach 5 Minuten Pause.
    area: flur
    category: Flur
    labels: [prasenz_automation]
    triggers: ["person.tobias@home"]
    uses: [timer.haustur_summer_cooldown, switch.haustur_summer]
    fixed: true
    issues: ["Löst auch aus, wenn das Handy nach einem Neustart wieder „home“ meldet."]
  - schema: 1
    kind: automation
    name: "Wecker starten von Galaxy Next Alarm"
    entity: automation.wecker_starten_von_galaxy_next_alarm
    id: wecker_starten_next_alarm
    what: Startet das Weckskript zur nächsten Weckzeit des Handys.
    area: schlafzimmer
    category: Schlafzimmer
    labels: [wecker]
    legacy-name: true
    uses: [script.wecker_schlafzimmer]
  - schema: 1
    kind: automation
    name: "Lichter ausschalten wenn Tobias:not@home"
    entity: automation.neue_automation_2
    id: "1780910538724"
    what: Schaltet alle Lichter aus, wenn Tobias weg ist.
    category: Schlafzimmer
    labels: [prasenz_automation, beleuchtung]
    legacy-name: true
  - schema: 1
    kind: automation
    name: "Klingel >> Summer (1s Verzögerung)"
    entity: automation.klingel_summer_1s_verzogerung
    id: klingel_summer_1s
    what: Öffnet die Haustür eine Sekunde nach dem Klingeln.
    category: Wohnung
    state: disabled
  - schema: 1
    kind: automation
    name: "Schlüsselbund >> Alarmanlage"
    entity: automation.schlusselbund_alarm_aktivieren_zuhause
    id: "1774235644873"
    what: Nur noch im Entity-Registry, nicht mehr in automations.yaml.
    state: orphaned
---
# Beispiel-HA-Automationen

Erfundene Beispieldaten für die Homelab Views. Jede Automation hat eine Überschrift mit ihrem Namen, darunter der YAML-Block.

## Küche/Bewegungsmelder >> Küchenzeile

## Badezimmer/Bewegungssteuerung > Badezimmer Hintergrund

## Schlafzimmer/Hue Remote >> Schlafzimmer 

## Wohnzimmer/12 Uhr >> Automatisches Licht aus@OFF

## Tobias@HOME>> Haustür Summer@ON

```yaml
# ## Klingel >> Summer (1s Verzögerung)  ← in einem Codeblock, zählt nicht als Überschrift
```

## Wecker starten von Galaxy Next Alarm

## Lichter ausschalten wenn Tobias:not@home

## Schlüsselbund >> Alarmanlage
