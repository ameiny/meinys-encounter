# Meinys Encounter: Anleitung

## Installieren

1. Im Vault den Ordner `.obsidian/plugins/meinys-encounter` anlegen.
2. `main.js`, `manifest.json` und `styles.css` hineinkopieren. `main.js` entsteht durch `npm run build`.
3. Obsidian neu laden und das Plugin unter **Einstellungen > Externe Erweiterungen** aktivieren.

## Wie alles zusammenhängt

Spielergruppe und Begegnung sind Codeblöcke in ganz normalen Notizen. Drumherum kann beliebiger Text stehen. Die Blöcke heißen in jeder Sprache `encounter` und `encounter-party`, damit Notizen auch nach einem Sprachwechsel funktionieren.

- Die **Spielergruppe** steht einmal pro Kampagne in einer eigenen Notiz.
- Jede **Begegnung** verweist mit der Zeile `Gruppe: [[Name der Notiz]]` darauf. Das Personen-Symbol neben dem Namen wechselt die Gruppe.
- Beim Planen kommen die Werte immer frisch aus der Gruppen-Notiz.
- **Kampf starten** kopiert die Mitglieder in die Begegnung. Ab dann ändert der Kampf nur diese Kopie.
- **Kampf beenden** schreibt TP und EP zurück in die Gruppen-Notiz.

## Anlegen

- **Neue Notiz:** Rechtsklick auf einen Ordner, dann **Neue Begegnung**, **Neuer Gegner** oder **Neue Spielergruppe**. Oder über die drei Symbole in der linken Leiste: Dann landet die Notiz dort, wo Obsidian neue Notizen anlegt (**Einstellungen > Dateien und Links**). Mit Rechtsklick auf die Leiste blendest du Symbole aus.
- **In einer vorhandenen Notiz:** Rechtsklick in den Text, dann **Einfügen > Begegnung**, **Gegner** oder **Spielergruppe**. Die Befehlspalette kann das auch.

Neue Begegnungen starten mit der zuletzt gewählten oder angelegten Gruppe.

## Gruppe pflegen

Gruppe anlegen, dann Spieler und Begleiter mit Stufe, RK, TP, Init-Mod. (Initiative-Bonus) und EP eintragen. Der Init-Mod. zählt nur, wenn das Plugin für jemanden würfelt. Fehlt er bei einem Begleiter, gilt der aus seinem gleichnamigen Bogen. `Tab` springt ins nächste Feld. **Lange Rast** füllt alle TP auf.

**Mit Notizen verlinken:** Beim Hinzufügen kannst du einen Namen eintippen oder eine Notiz wählen. Ohne Eingabe stehen dort die Notizen aus demselben Ordner. Wer schon in der Gruppe ist, bekommt die Notiz im Zeilenmenü über **Mit Notiz verlinken …**. Das Notiz-Symbol neben dem Namen öffnet sie, in der Begegnung der Name selbst. Führt der Link eines Begleiters zu einem Gegnerbogen, kannst du diesen im Kampf anzeigen und mit dem Begleiter angreifen.

**Begleiter eines Charakters:** Klick auf „Begleiter“ hinter dem Namen und den Spieler wählen. Beide haben dann immer dieselbe Initiative, und der Begleiter kommt direkt nach seinem Spieler dran. In einem laufenden Kampf geht das im Zeilenmenü mit **Gehört zu …**.

## Gegnerbögen

**Neuer Gegner** legt eine Notiz mit leerem Bogen an. Klick auf einen Wert, um ihn zu ändern. `Enter` übernimmt, `Tab` geht weiter, `Esc` bricht ab. In mehrzeiligen Texten beginnt `Enter` eine neue Zeile; `Strg+Enter` oder ein Klick daneben übernimmt.

| Du gibst ein | Daraus folgt |
| --- | --- |
| HG | EP und ÜB |
| Attributswert | MOD und RW |
| GES | Initiative |
| WEI, Fertigkeit Wahrnehmung | PW |

- **TP** legst du selbst fest, z. B. `40` oder `40 (6W6)`. Nur wenn du ausschließlich Würfel eingibst, wird daraus der Durchschnitt.
- **Geübter Rettungswurf:** Klick auf den Punkt links neben dem RW. Er rechnet dann MOD + ÜB und passt sich an, wenn sich Attribut oder HG ändern.
- Auch EP, ÜB, RW und Initiative kannst du überschreiben. Leeren stellt den berechneten Wert wieder her.
- **Plus oben rechts** legt Merkmale, Aktionen usw. an, dazu weitere Felder (z. B. Resistenzen) und eigene Abschnitte. Neben einem Abschnittstitel fügt das Plus dort direkt einen Eintrag hinzu. Verschieben und Entfernen stehen im Menü daneben.
- **Einträge** füllst du in einem Formular aus: Angriff, Rettungswurf, Reaktion oder freier Text. Beim Angriff schlägt das Attribut Treffer- und Schadensbonus vor, beide kannst du überschreiben. Der Durchschnitt des Schadens wird berechnet. Gespeichert wird normaler Text in der Schreibweise der Regeln, z. B. `*Nahkampfangriff:* +3, Reichweite 1,5 m.`
- **Einträge ändern:** Klick auf den Text. Das Formular öffnet sich, wenn der Text der üblichen Schreibweise folgt, sonst bearbeitest du ihn direkt. Im Menü des Eintrags kannst du beides wählen. Links und Formatierung funktionieren im Text.
- **Einklappen:** Klick auf den Titel. Das gilt bis zum Neustart. **Standardmäßig eingeklappt** im Menü oben rechts speichert es in der Notiz. Dort steht auch **Umbenennen**.
- **Einbetten:** `![[Goblin-Boss#^statblock]]` zeigt nur den Bogen. Die Zeile `^statblock` muss dafür nicht in der Notiz stehen, solange das Plugin aktiv ist.

**Alte Bögen** mit dem Callout `[!statblock]` funktionieren weiter, egal in welchem Ordner. Das Symbol rechts im Titel macht sie bearbeitbar, nach einer Vorschau. Zurück geht es im Menü mit **In Callout umwandeln**. In alten Bögen muss `^statblock` für Einbettungen stehen bleiben, beim Umwandeln kümmert sich das Plugin darum. Eigene CSS-Snippets haben Vorrang vor dem Aussehen des Plugins.

## Begegnung planen

1. Begegnung anlegen und Gruppe wählen.
2. **+ Gegner**: Namen tippen, mit Zahl für mehrere, z. B. `3 goblin-krieger`. Was keinen Bogen hat, lässt sich trotzdem hinzufügen.
3. Name, TP, RK, EP und Init-Modifikator sind pro Gegner änderbar. Der Bogen im Bestiarium bleibt dabei unverändert. Ein Klick auf den Gegner-Typ hinter dem Namen öffnet seine Notiz in einem neuen Tab.

Die Gruppe steht oben in der Tabelle. Ihre Werte kommen aus der Gruppen-Notiz und werden auch dort geändert. EP und Schwierigkeit (Regeln 2024) stehen unter der Tabelle.

## Orte

Für Kämpfe an mehreren Stellen, z. B. „An Deck“ und „Unter Deck“. Orte sind freiwillig: Ohne sie gibt es auch keine Spalte.

- **Anlegen:** Menü oben rechts, **Ort hinzufügen**. Dann Name und Farbe wählen, die Pipette erlaubt jede andere Farbe.
- **Zuweisen:** Klick in die Spalte **Ort**, dort lassen sich auch neue Orte anlegen. Für mehrere erst die Symbole links anklicken, dann unten **Ort**. Das geht in der Planung und im Kampf, auch für Spieler.
- **Alle an einem Ort auswählen:** Klick auf den Spaltentitel **Ort**, z. B. für einen Feuerball. Besiegte Gegner zählen nicht mit.
- **Name und Farbe ändern, entfernen:** ebenfalls über den Spaltentitel.

## Kampf leiten

- **Kampf starten** fragt die Initiative ab: pro Gegnertyp einmal den W20 (Modifikator wird addiert), bei Spielern und Begleitern das Endergebnis. Das Würfel-Symbol beim W20 würfelt für dich und addiert den Modifikator.
- **Nächster Zug** überspringt besiegte Gegner. Spieler mit 0 TP kommen weiter dran, wegen der Todesrettungswürfe. Der Befehl **Nächster Zug** kann ein Tastenkürzel bekommen.
- **Schaden und Heilung:** Klick auf die Schwerter neben den TP. Im Dialog Wert eintippen und `Enter`. Umschalten auf Heilung oder temporäre TP, Schaden auch halb oder doppelt.
- **Mit einem Gegner angreifen:** Ist er am Zug, oben auf **Angreifen** klicken. Für jeden Gegner geht es auch im Menü seiner Zeile und über die Schwerter neben dem Angriff im Bogen. Hat er mehrere Angriffe, wählst du oben im Dialog. Ziel anklicken, W20 eintippen, `Enter`: Der Bonus wird addiert und mit der RK verglichen. Beim nächsten Angriff ist das letzte Ziel schon gewählt, **Ziel ändern** führt zurück zur Liste. Danach den gewürfelten Schaden eintippen, ein leeres Feld zählt als Durchschnitt. Eine 20 verdoppelt die Schadenswürfel, eine 1 geht immer daneben. **Daneben**, **Treffer** und **Kritisch** kannst du auch selbst wählen.
- **Rettungswürfe mit Schaden** (z. B. Feueratem) gehen genauso, nur für mehrere Ziele. **Erfolg** stellst du für jedes Ziel ein, der Schaden sinkt dann wie im Bogen beschrieben.
- **Mehrfachangriff:** Steht er im Bogen, zeigt der Dialog seinen Text. **Übernehmen & weiter** zieht die TP ab und beginnt gleich den nächsten Angriff, auf Wunsch mit anderer Waffe oder anderem Ziel.
- **Angreifen** und die Schwerter erscheinen bei Einträgen in der üblichen Schreibweise, auch in alten Bögen.
- **Schneller mit der Tastatur:** **TP** anklicken: `-7` Schaden, `+5` Heilung, `t5` temporäre TP, `12` aktuelle TP, `12/30` aktuelle und maximale TP.
- **Mehrere Ziele:** Links auf die Symbole (Person, Pfote, Geist) klicken, sie werden zu Kästchen mit Haken. In der Leiste unten öffnet **Schaden oder Heilung** denselben Dialog für alle, mit Vorschau für jedes Ziel. Dort stellst du für jeden einzeln **Halb** (Rettungswurf geschafft, Resistenz) oder **Doppelt** (Verwundbarkeit) ein.
- **Status:** `+` in der Zeile, Zustand wählen oder eigenen tippen. Anklicken entfernt ihn. Bei Schaden auf jemanden mit „Konzentration“ zeigt das Plugin den SG an.
- **Gegnerbogen:** erscheint automatisch beim aktiven Gegner. Klick auf einen Namen zeigt einen anderen.
- **Gleichstand:** Reihenfolge über das Zeilenmenü ändern.
- **Menü oben rechts:** Verstärkung, Begleiter, Orte, eigene Spalten, Kampf beenden.

## Kampf beenden

Besiegte Gegner und EP-Empfänger ankreuzen, eventuell Bonus-EP eintragen. TP und EP landen in der Gruppen-Notiz. Die Pfeile oben rechts machen Schritte rückgängig und stellen sie wieder her. Nach dem Beenden geht das nicht mehr, damit EP nicht doppelt vergeben werden.

## Gut zu wissen

- Gegner werden im ganzen Vault gesucht. In den Einstellungen lässt sich das auf bestimmte Ordner beschränken.
- Wird die Notiz eines Gegners umbenannt, muss der Name im Block der Begegnung von Hand angepasst werden. Obsidian aktualisiert Links in Codeblöcken nicht.
