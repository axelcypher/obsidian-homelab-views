---
app:
  schema: 1
  name: beispiel-sso
  what: Erfundener Login-Dienst, der für viele Apps OAuth-Zugänge ausstellt
  platform: k3s
  deploy: {argocd: beispiel-sso}
  repo: apps/k3s/beispiel-sso
  namespace: beispiel-sso
  checked: 2026-11-27
  secrets:
    - {path: apps/server/beispiel-sso/db, keys: [DB_PASSWORD]}
    - {path: apps/server/beispiel-sso/app, keys: [SECRET_KEY]}
    - {path: apps/server/beispiel-galerie/oauth, keys: [CLIENT_SECRET], from: beispiel-galerie}
    - {path: apps/server/beispiel-app/oauth, keys: [CLIENT_SECRET], from: beispiel-app}
    - {path: apps/server/beispiel-wiki/oauth, keys: [CLIENT_SECRET], from: beispiel-wiki}
    - {path: apps/server/beispiel-rezepte/oauth, keys: [CLIENT_SECRET], from: beispiel-rezepte}
    - {path: apps/server/beispiel-medien/oauth, keys: [CLIENT_SECRET], from: beispiel-medien}
    - {path: apps/server/beispiel-buecher/oauth, keys: [CLIENT_SECRET], from: beispiel-buecher}
    - {path: apps/server/beispiel-monitor/oauth, keys: [CLIENT_SECRET], from: beispiel-monitor}
  databases:
    - {engine: postgres, name: beispiel-sso}
---
# Beispiel-SSO

Erfundene Beispieldaten: eine App mit vielen Secrets, die Liste startet eingeklappt.
