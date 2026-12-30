# Meinys Encounter

Plan and run D&D encounters inside your [Obsidian](https://obsidian.md) notes. Made for the 2024 rules and for people who like to roll their own dice.

- Enemies come straight from your own notes, in English or German
- XP and difficulty while you plan
- Asks for initiative: one d20 per type of enemy, the final result for players
- Turn order, rounds, hit points, temporary hit points, conditions and your own columns
- Damage and healing for several targets at once
- Shows the stat block of the enemy whose turn it is
- Hands out XP and carries the party's hit points over to the next fight
- Everything is stored as readable text in your notes
- English and German
- No network access, no telemetry

## Usage

1. Right-click a folder and choose **New party**: add players and companions with level, AC, HP and XP.
2. Right-click a folder and choose **New encounter**: choose the party and add enemies. Type `3 goblin` to add three at once.
3. **Start fight**: enter the dice, then go on with **Next turn**. There is also a command for it, which you can give a hotkey.
4. **End fight** (menu): choose who was defeated and who gets XP.

Parties and encounters are code blocks in normal notes. To add one to an existing note, right-click in the text and choose **Insert > Encounter** or **Insert > Encounter party**, or use the commands **Insert party into note** and **Insert encounter into note**.

An encounter links to the note with its party. Starting a fight copies the party into the encounter, ending it writes hit points and XP back.

Click any value to change it. `Tab` goes to the next one, `Esc` cancels.

| Hit points | Meaning |
| --- | --- |
| `-7` | Damage, temporary hit points go first |
| `+5` | Healing |
| `t5` | Temporary hit points |
| `12` | Current hit points |
| `12/30` | Current and maximum |

## Enemies

Any note with hit points and armor class can be an enemy. The plugin looks for lines like these, preferably in a callout:

```markdown
> [!statblock] Goblin Boss
> **CR** 1 (XP 200; PB +2)
> **AC** 17
> **HP** 21 (6d6)
> **Initiative** +2 (12)
```

The German terms (HG, EP, RK, TP) work as well, and so do properties such as `hp: 21`. By default all folders with "bestiar" in their name are searched; you can choose others in the settings.

## File format

````markdown
```encounter
Party: [[My party]]
- 3x [[Goblin Warrior]]
- [[Goblin Boss]] | HP 30 | XP 300
```

```encounter-party
- Mira | Level 4 | HP 34/34 | AC 15 | XP 2700
- Wolf (Ally) | HP 11/11 | AC 12
```
````

Values after `|` override the stat block. If you rename an enemy's note, change the name in the block too, because Obsidian doesn't update links inside code blocks.

## Development

```
npm install
npm test
npm run lint
npm run build
```
