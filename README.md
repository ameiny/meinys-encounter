# Meinys Encounter

Plan and run D&D encounters inside your [Obsidian](https://obsidian.md) notes. Made for the 2024 rules and for people who like to roll their own dice.

- Enemies come straight from your own notes, in English or German
- XP and difficulty while you plan
- Asks for initiative: one d20 per type of enemy, the final result for players
- Turn order, rounds, hit points, temporary hit points, conditions, places and your own columns
- Damage and healing for several targets at once, with half damage for those who made their save
- Shows the stat block of the enemy whose turn it is
- Attacks from the table or straight from that stat block, Multiattack included: enter the d20 and the damage dice, the plugin adds the bonuses, compares with the AC and subtracts the hit points
- Hands out XP and carries the party's hit points over to the next fight
- Everything is stored as readable text in your notes
- English and German
- No network access, no telemetry. The plugin looks through the notes of your vault only to find enemies and parties, and nothing leaves it.

## Usage

1. Right-click a folder and choose **New party**, or use the icons in the ribbon: add players and companions with level, AC, HP, initiative modifier and XP. Choose their note instead of typing a name to link them.
2. Right-click a folder and choose **New encounter**: choose the party and add enemies. Type `3 goblin` to add three at once.
3. **Start fight**: enter the dice, then go on with **Next turn**. There is also a command for it, which you can give a hotkey.
4. **End fight** (menu): choose who was defeated and who gets XP.

Parties and encounters are code blocks in normal notes. To add one to an existing note, right-click in the text and choose **Insert > Encounter**, **Enemy** or **Party**, or use the commands.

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

**New enemy** in a folder's menu creates a note with an empty stat block. Click a value to change it. XP, proficiency bonus, modifiers, saving throws, initiative and passive perception are calculated, and you can overwrite all but the modifiers and passive perception. Hit points are yours to set; only dice alone, such as `6d6`, are turned into their average. Click the title to collapse the stat block.

Attacks, saving throws and reactions are filled in with a form, which suggests the attack and damage bonus of the chosen ability. They are saved as ordinary text in the wording of the rules, and existing text in this wording opens in the form too.

`![[Goblin Boss#^statblock]]` embeds just the stat block. While the plugin is active, the id doesn't have to be in the note.

Notes with a `[!statblock]` callout are enemies as well, in any folder. The button in the callout's title turns it into an editable stat block after a preview, and the menu of the stat block turns it back. Your own CSS snippets take precedence over the plugin's style. These lines of a callout matter:

```markdown
> [!statblock] Goblin Boss
> **CR** 1 (XP 200; PB +2)
> **AC** 17
> **HP** 21 (6d6)
> **Initiative** +2 (12)
```

The German terms (HG, EP, RK, TP) work as well, and so do properties such as `hp: 21`. Without XP, they follow from the CR. The search can be limited to certain folders in the settings.

## File format

````markdown
```encounter
Party: [[My party]]
Places: On deck (orange), Below deck (#a0522d)
- 3x [[Goblin Warrior]]
- [[Goblin Boss]] | HP 30 | XP 300 | Place: On deck
```

```encounter-enemy
CR: 1
AC: 17 (chain mail, shield)
HP: 21 (6d6)
Abilities: 10, 15, 10, 10, 8, 10

# Actions
## Scimitar
*Melee:* +4, reach 5 ft.
```

```encounter-party
- Mira | Level 4 | HP 34/34 | AC 15 | XP 2700 | Mod +3
- Wolf (Companion of Mira) | HP 11/11 | AC 12
```
````

A companion that belongs to a player (`Companion of Mira`) shares their initiative. `(Companion)` alone rolls separately.

Values after `|` override the stat block. If you rename an enemy's note, change the name in the block too, because Obsidian doesn't update links inside code blocks.

## Development

```
npm install
npm test
npm run lint
npm run build
```
