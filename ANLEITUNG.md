# Meinys Encounter: Anleitung

## Installieren

1. Im Vault den Ordner `.obsidian/plugins/meinys-encounter` anlegen.
2. `main.js`, `manifest.json` und `styles.css` hineinkopieren. `main.js` entsteht durch `npm run build`.
3. Obsidian neu laden und das Plugin unter **Einstellungen > Externe Erweiterungen** aktivieren.

## Wie alles zusammenhängt

Gruppe und Encounter sind Codeblöcke in ganz normalen Notizen. Drumherum kann beliebiger Text stehen.

- Die **Gruppe** steht einmal pro Kampagne in einer eigenen Notiz.
- Jeder **Encounter** verweist mit der Zeile `Gruppe: [[Name der Notiz]]` darauf. Das Personen-Symbol neben dem Namen wechselt die Gruppe.
- Beim Planen kommen die Werte immer frisch aus der Gruppen-Notiz.
- **Kampf starten** kopiert die Mitglieder in den Encounter. Ab dann ändert der Kampf nur diese Kopie.
- **Kampf beenden** schreibt TP und EP zurück in die Gruppen-Notiz.

## Anlegen

- **Neue Notiz:** Rechtsklick auf einen Ordner, dann **Neuer Encounter** oder **Neue Gruppe**.
- **In einer vorhandenen Notiz:** Rechtsklick in den Text, dann **Einfügen > Encounter** oder **Einfügen > Encounter-Gruppe**. Die Befehlspalette kann das auch.

Neue Encounter starten mit der zuletzt gewählten oder angelegten Gruppe.

## Gruppe pflegen

Gruppe anlegen, dann Spieler und Begleiter mit Stufe, RK, TP und EP eintragen. `Tab` springt ins nächste Feld. **Lange Rast** füllt alle TP auf.

## Encounter planen

1. Encounter anlegen und Gruppe wählen.
2. **+ Gegner**: Namen tippen, mit Zahl für mehrere, z. B. `3 goblin-krieger`. Was keinen Bogen hat, lässt sich trotzdem hinzufügen.
3. Name, TP, RK, EP und Ini-Modifikator sind pro Gegner änderbar. Der Bogen im Bestiarium bleibt dabei unverändert.

EP und Schwierigkeit (Regeln 2024) stehen unter der Tabelle.

## Kampf leiten

- **Kampf starten** fragt die Initiative ab: pro Gegnertyp einmal den W20 (Modifikator wird addiert), bei Spielern und Begleitern das Endergebnis.
- **Nächster Zug** überspringt besiegte Gegner. Spieler mit 0 TP kommen weiter dran, wegen der Todesrettungswürfe. Der Befehl **Nächster Zug** kann ein Tastenkürzel bekommen.
- **TP** anklicken: `-7` Schaden, `+5` Heilung, `t5` temporäre TP, `12` aktuelle TP, `12/30` aktuelle und maximale TP.
- **Mehrere Ziele:** Zeilen ankreuzen, Wert eintragen, dann **Schaden**, **Halb** oder **Heilen**.
- **Status:** `+` in der Zeile, Zustand wählen oder eigenen tippen. Anklicken entfernt ihn. Bei Schaden auf jemanden mit „Konzentration“ zeigt das Plugin den SG an.
- **Gegnerbogen:** erscheint automatisch beim aktiven Gegner. Klick auf einen Namen zeigt einen anderen.
- **Gleichstand:** Reihenfolge über das Zeilenmenü ändern.
- **Menü oben rechts:** Verstärkung, Begleiter, eigene Spalten (z. B. Raum), Kampf beenden.

## Kampf beenden

Besiegte Gegner und EP-Empfänger ankreuzen, eventuell Bonus-EP eintragen. TP und EP landen in der Gruppen-Notiz. Danach gibt es kein Rückgängig mehr, damit EP nicht doppelt vergeben werden.

## Gut zu wissen

- Gegner werden in allen Ordnern mit „bestiar“ im Namen gesucht. Andere Ordner lassen sich in den Einstellungen angeben.
- Wird die Notiz eines Gegners umbenannt, muss der Name im Encounter-Block von Hand angepasst werden. Obsidian aktualisiert Links in Codeblöcken nicht.
