---
tags: [beispiel]
---
# Beispiel-Fluss-Fehler

```homelab-flow
title: Fehler im Ablauf
categories:
  app: blau
---
Webserver #app
Datenbank #db
Cache | nie verbunden
Webserver -> Datenbank
-> Datenbank
Webserver -> Datenbank @leser
```
