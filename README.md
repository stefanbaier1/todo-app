# Meine To-dos

Persönliche To-do-Liste als Web-App – läuft im Browser auf PC und Handy, auch offline, und lässt sich auf dem Handy wie eine App installieren.

## Funktionen

- **Aufgaben** mit Fälligkeitsdatum, Priorität (Hoch / Mittel / Niedrig) und Kategorie
- **Notizen pro Aufgabe** zur Dokumentation (Details, Fortschritt, Links)
- **Verlauf**: erledigte Aufgaben nach Tag gruppiert
- **Notizbuch** für freie Notizen
- **Sync über GitHub**: Daten liegen als `data.json` in einem *privaten* Repository
- Export / Import als JSON-Sicherung, heller und dunkler Modus

## Aufbau

| Repository | Sichtbarkeit | Inhalt |
|---|---|---|
| `todo-app` | öffentlich | Dieser App-Code, veröffentlicht über GitHub Pages. Enthält **keine** persönlichen Daten. |
| `todo-daten` | privat | Nur `data.json` mit deinen Aufgaben und Notizen. |

## Synchronisierung einrichten (einmal pro Gerät)

1. Auf GitHub einen **Fine-grained Token** erstellen:
   *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*
   - Repository access: **Only select repositories** → `todo-daten`
   - Permissions → Repository permissions → **Contents: Read and write**
   - Ablaufdatum nach Wunsch (z. B. 1 Jahr)
2. App öffnen → **Einstellungen** → Benutzername, `todo-daten` und Token eintragen → *Speichern & synchronisieren*.
3. Auf dem Handy dasselbe; danach im Browser-Menü **„Zum Startbildschirm hinzufügen“**.

Der Token wird nur im Browser des jeweiligen Geräts gespeichert, nie im Code.

## Google Kalender anzeigen (einmalig einrichten)

1. <https://console.cloud.google.com> öffnen → oben **Neues Projekt** (z. B. „To-do App“).
2. **APIs & Dienste → Bibliothek** → „Google Calendar API“ → **Aktivieren**.
3. **Google Auth Platform / OAuth-Zustimmungsbildschirm** → Zielgruppe **Extern**, App-Name und deine E-Mail eintragen,
   unter **Testnutzer** deine eigene Gmail-Adresse hinzufügen.
4. **Clients → Client erstellen** → Typ **Webanwendung** →
   unter **Autorisierte JavaScript-Quellen** eintragen: `https://stefanbaier1.github.io` (und für die Vorschau `http://localhost:5173`).
5. Die **Client-ID** kopieren → in der App unter **Einstellungen → Google Kalender** einfügen → **Mit Google verbinden**.

Die Client-ID wird mitsynchronisiert; auf weiteren Geräten nur noch „Mit Google verbinden“ tippen.

## Lokal starten

```
python dev-server.py
```

Dann <http://localhost:5173> öffnen. Die Seite lädt bei jeder Dateiänderung automatisch neu.

## Dateien

- `index.html` – Seitenstruktur
- `style.css` – Aussehen
- `app.js` – Logik, Speicherung, GitHub-Sync
- `calendar.js` – Kalender, Termine, Geburtstage
- `google.js` – Google-Kalender-Anbindung (nur lesen)
- `sw.js` – Offline-Unterstützung
- `manifest.webmanifest`, `icon.svg` – App-Installation auf dem Handy
