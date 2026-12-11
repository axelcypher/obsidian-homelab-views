---
alarmregeln:
  schema: 1
  stufen:
    - {name: notfall, weg: "Push dringend, durchbricht „Nicht stören“", wiederholung: "1 h"}
    - {name: kritisch, weg: "Push mit hoher Priorität", wiederholung: "4 h"}
    - {name: warnung, weg: "Push normal", wiederholung: "1× am Tag"}
    - {name: watchdog, weg: "Ping an healthchecks.io, kein Push", wiederholung: "jede Minute"}
  regeln:
    - {name: "Watchdog", stufen: ["watchdog"], quelle: watchdog, was: "feuert immer; Dead-Man-Switch"}
    - {name: "GatusPruefungFehlgeschlagen", stufen: ["warnung", "kritisch", "notfall"], quelle: gatus, was: "ein Gatus-Check schlägt fehl"}
    - {name: "DockerBackupFehler", stufen: ["kritisch"], quelle: logs, was: "restic meldet einen Fehler"}
    - {name: "Komodo*", stufen: ["warnung", "kritisch"], quelle: extern, was: "Meldung von Komodo über komodo-alerter"}
  gatus:
    - gruppe: "Apps Docker"
      stufe: warnung
      nach: "3 min"
      checks: ["Beispiel-App"]
  grundschutz:
    - name: docker-app
      was: "jede App auf den Docker-Hosts"
      regeln: ["Komodo*"]
---
# Beispiel-Alarmregeln
