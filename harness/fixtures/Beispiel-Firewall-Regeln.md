# Beispiel-Firewall-Regeln

Sammelkarte: alle Regeln aus den Codeblöcken homelab-firewall der Beispielnotizen.

```homelab-firewall
groups: [LANservers]
```

Nur Regeln, die die Adresse 10.20.0.99 nennen:

```homelab-firewall
touches: 10.20.0.99
group: none
```
