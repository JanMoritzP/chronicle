import crypto from 'node:crypto'
import type Database from 'better-sqlite3'
import { ensureHeadingIds, extract, type DocNode } from './doc.js'

/**
 * "What's possible in Chronicle": a page every new world starts with, and every world that existed before it came got once
 * (migration in db.ts). It is an ordinary page at the top of the world: people may change, move or delete it, and it never
 * comes back. The text is written below in a small piece of Markdown (## and ### headings, "- " items, "> " a note box,
 * [toc] the table of contents, **bold** and `code`), turned into a page document by `guideDoc`.
 */
export const GUIDE_TITLE = 'What’s possible in Chronicle'
export const GUIDE_ICON = '\u{1F9ED}'

const GUIDE = `
Everything you can do in Chronicle, and how to do it. Skim the contents, or press **Ctrl + F** to find a word on this page.

> This page was put here by Chronicle for everyone in the world. It is an ordinary page: change it, move it into a folder or delete it. Once deleted it does not come back. The **Manual** (the question mark at the bottom of the sidebar) explains the same things in more depth, and type **/** in any page to see every block you can add.

[toc]

## Finding your way around

- **Home.** The first view of a world: recent pages, what others changed since your last visit, "Previously on" from the last session, today's date in the world, the next session and buttons to write, capture or search.
- **The sidebar.** The world's name and switcher sit at the top, the views below it (Zettelkasten, Tabletop, Sessions, Todos, Quest log, Comments, Graph, Maps, Timeline, Relations, Boards, Library, Templates, Generators, Special pages, Stat block forms), then your folders and pages. **Alt + B** hides and shows it.
- **Tabs.** Every page and view opens in a tab. The arrows go back and forward (**Alt + ←** and **Alt + →**), **Alt + W** closes a tab and **+** opens a new one.
- **Split view.** The split button at the top of a page shows it beside another one. Right-click a page in the sidebar and choose to open it in a new tab or in split view.
- **Quick search.** **Ctrl + K** finds pages by title, alias, section and text, plus zettels, timeline events, templates, map markers, handouts and sessions. With nothing typed it shows your favourites.
- **Commands.** In quick search, start with **/** to run a command: open a view, switch world, change the theme or log out.
- **Zen mode.** **Alt + Z** hides everything but the page. **Typewriter** keeps your line in the middle of the screen and **Focus** fades the other paragraphs.
- **On a phone.** The sidebar slides in from the menu button, and the tabletop gets a bottom bar with Map, Me, Combat, Chat and More.
- **Desktop app.** The Windows app is a window onto your server. It updates itself, and **Ctrl + Shift + U** checks for an update.

## Pages and folders

- **Make a page.** **New page** in the sidebar, or **Alt + N**. Give it a title, an emoji icon, aliases (other names it goes by) and tags (**+ tag** under the title).
- **Folders.** Make one with the folder button at the top of the sidebar, drag pages into it, and right-click it to rename, move or delete it.
- **Your own order.** Drag a page onto another to put it where you want. **Sort pages A to Z** on a folder goes back to the alphabet.
- **Favourites.** The star at the top of a page keeps it at the top of the sidebar and of quick search.
- **The page menu.** The **…** at the top of a page: rename, duplicate, move, save as a template, share, export as Markdown, print, set its mood, see who can see it and more. Right-click a page in the sidebar for the same menu.
- **Page width.** The arrows button at the top switches between normal, wide and full width. On a wide screen a page shows its contents, its connections and its cover.
- **Version history.** The clock button on a page lists every saved version. Open one to read it and **Restore** it if you want it back.
- **Trash.** Deleted pages go to the trash (the bin at the bottom of the sidebar). Restore them from there, or delete them forever.
- **Print or save as PDF.** **Print** in the page menu prints the page alone, on white, with its stat block and sheet whole.
- **The starter todo.** A new page starts with a todo reminding you to fill it in. Settings, Worlds changes its text; leave it empty for none.

## Writing

- **Formatting.** **Ctrl + B** bold, **Ctrl + I** italic, **Ctrl + U** underline. Markdown works as you type: \`#\` for a heading, \`-\` for a list, \`>\` for a quote.
- **The formatting bubble.** Select text to make it bold, a heading or a link to a web address.
- **Link a page.** Type \`{{\` and pick a page. \`{{Mira Vale|the captain}}\` shows other words, and \`{{Mira Vale#Secrets}}\` links to a section. Renaming a page never breaks its links.
- **Links to pages that do not exist yet.** Write a name that has no page; the link shows it is missing, and clicking it makes the page.
- **Hover previews.** Hover over a link to read the page without leaving yours.
- **Backlinks.** At the bottom of a page: every page that links here, and names that appear in the text without a link yet.
- **Names that link themselves.** Names of other pages in your text get a faint underline. Click one to link it, or every mention of it. **Link page names** in the page menu links them all at once.
- **Dice in the text.** Type \`[[2d6+3]]\` or \`[[1d20+5 Stealth]]\`: it becomes a chip that rolls when clicked.
- **Pictures.** Paste or drop a picture into a page. Click it to put it left or right with the text flowing around it, centred or full width. **S**, **M** and **L** set its size, or drag its corner. It can have a caption. Double-click it to see it big.
- **A frame for a picture you do not have yet.** \`/placeholder\`, or \`/image{The old mill}\`, leaves a frame that says what it will show. Upload into it later.
- **Find and replace.** **Ctrl + F** in a page. **Enter** goes to the next match, **Aa** matches capitals, and the arrows button shows replace.
- **Pasting from other apps.** Markdown arrives formatted, with \`[[Page]]\` as a link and \`[[1d20]]\` as a dice chip.
- **Moving blocks.** Hover left of a block to see its handle. Drag it to move the block, or press **Alt + ↑** and **Alt + ↓**. Press **+** to add a block below.
- **The block menu.** Click a block's handle to turn it into another kind of block, give it a font of its own, duplicate it, copy a link to a heading, move it to the end of another page or delete it.
- **A note to the session.** During play, **Alt + S** adds a line with the time to the newest session page, without leaving the page you are on.
- **Writing together.** Several people can write in the same page at once and see each other's cursors.

## Blocks and layout

Type **/** at the start of a line or after a space. The menu lists everything in groups, your last five first. Keep typing to narrow it, **Enter** inserts.

- **Headings, lists, checklists, quotes, dividers, code and tables.** \`/h1\` to \`/h3\`, \`/bullet\`, \`/number\`, \`/checklist\`, \`/quote\`, \`/code\`, \`/divider\`, \`/table\`. Tables get rows and columns from their own menu.
- **Boxes.** \`/callout\` for a note, \`/warning\` for a danger or a rule, \`/aloud\` for text to read to the players. Click a box's label to switch its kind.
- **Secrets.** \`/secret\` makes a box only GMs read. Click **GMs only** on it to let chosen players read it too. Shared pages keep it closed.
- **Collapsible sections.** \`/fold\` makes a section with a title that can be closed.
- **Columns.** \`/columns\` puts two to four columns side by side. They stack on a narrow screen.
- **Side box.** \`/sidebox\` puts a box beside the text, like a wiki's infobox. Hover over it to move it to the other side or change its width.
- **Table of contents.** \`/toc\` lists the headings of the page and keeps itself current.
- **Embed a page.** \`/embed\` shows another page, or one of its sections, inside this one.
- **Lists of pages.** \`/list\` puts a table of every page that fits a search into the page and keeps it up to date. Pick the columns and click a column head to sort.
- **Roll tables.** \`/roll\` makes a table to roll on. \`/roll20\` starts one with a row for each result of a d20.
- **Stat blocks.** \`/stat\` adds a stat block for a monster or a character.
- **Dates, pins and relations from the text.** \`/teven\` puts the page on the timeline, \`/pin\` puts it on a map, \`/relation\` links it to someone, \`/worlddate\` writes today's date in the world, \`/todo\` leaves a todo.
- **Starters.** \`/npc\`, \`/place\`, \`/encounter\`, \`/shop\`, \`/quest\`, \`/session\` and \`/faction\` insert a ready structure with a side box of quick facts.
- **Chains.** Build several blocks in one go: \`/h2{Plot hooks}+ul>li*3\` makes a heading and a list of three. \`>\` puts a block inside, \`+\` after, \`*3\` repeats, text goes in braces and \`$\` counts. \`/table3x4\` and \`/cols3\` work too. One undo removes the whole chain.

## Tags, search and lists

- **Tags.** Add tags at the top of a page. They can be nested, as in \`npc/villain\`. Every tag has its own page listing its pages, and **Rename or merge** there changes it everywhere.
- **Search filters.** In quick search: \`type:person\`, \`in:Saltmarsh\` (a folder), \`#npc\` and \`"exact words"\`, mixed with other words in any order.
- **Search tags.** Start quick search with \`#\`.

## Special pages, templates and stat blocks

- **Special pages.** Pages with fixed fields beside their text: Person, Monster, Location, Player character, Quest and more. Make one from the menu next to **New page**. They get a tag of their own.
- **Their details in the text.** A special page shows its portrait, fields and stat block as a box in its text. Move it, put it left or right, widen it, or put it back in the fixed side column with its last button.
- **Design your own kinds.** **Special pages** in the sidebar: pick fields and blocks, where they sit, the icon and the tag. Use the visual designer, or write the kind as JSON, YAML or Markdown.
- **Change a page's kind.** The kind picker at the top of the page.
- **Templates.** Save a page as a template from its **…** menu, or write one under **Templates**. Then type \`/\` and its name in any page to insert it. **New page** from a template is on the Templates view.
- **The built-in starters.** Listed under Templates with a button for a new page. **Customise** copies one into a template of your own.
- **Stat block forms.** **Stat block forms** in the sidebar designs the fields of a stat block for another game system. It then shows up in the slash menu.

## Characters and creatures

- **A player character.** Make a **Player character** page (or **New character**). It offers a character sheet: build one, start blank or import one.
- **The character builder.** Walks through class, species, background, ability scores and skills, then asks only what your choices need: a subclass, a fighting style, a lineage, an Origin feat, languages, spells and a kit or gold. It makes characters above level 1 too, by the 2014 or 2024 rules, and offers homebrew and Open5e classes, species and backgrounds.
- **Laid out as the paper sheet.** A 5e character sheet looks like the printed three-page 5e character sheet, in your theme's colours: **Character** (abilities, saves, skills, combat, attacks, equipment, personality, features), **Details** (looks, appearance, backstory, allies and faction, treasure) and **Spells** (casting numbers, then slots and spells by level).
- **A sheet that does the maths.** Attacks with their to hit and damage, saves, skills, armor class from what is worn and equipped, speed, uses of class features, hit points, spell slots (Pact Magic apart) and experience to the next level.
- **Play from the sheet.** Click any number to roll it. Cast a spell to spend a slot (it asks which when a higher one would do) and roll its damage. Track hit points, hit dice, death saves, rests, inspiration, items, coins, weight and attunement.
- **Level up.** The level up button adds hit points, hit dice, slots and class features, and asks for subclasses, expertise, feats or an Epic Boon where the rules give them.
- **Spells.** Pick spells from the class list, count them as known or prepared, and prepare them for the day.
- **Import and export a character.** From Foundry, D&D Beyond, Roll20 or Pathbuilder (Pathfinder 2e), and out as a file, or as the printable 5e character sheet (Export as PDF).
- **Who plays it.** A character names who plays it; that person may change its sheet. A GM can turn a Person page into a player character.
- **Pictures.** A portrait, a token picture and a banner behind the sheet, and a faction symbol on the Details tab.
- **Monsters.** A Monster page starts from a creature of the library or a blank stat block, and its numbers are changed in place. Legendary actions, recharges and uses per day are counted.
- **Rules and other systems.** Settings, Worlds picks the rules a world plays by: D&D 5e (2014), D&D 5e (2024) or Pathfinder 2e. A system pack brings another system, with its own fields, conditions, damage types, tables and macros.

## The library

- **The reference.** The Open5e data: creatures, spells, items, classes, species, backgrounds, feats, conditions and rules. It is shared by all worlds. The owner downloads it once under **Library**.
- **Browse and search.** **Library** in the sidebar.
- **Add to your world.** **Add from the library** (**Alt + L**) makes a page from an entry, of the matching kind.
- **Library entries in links.** \`{{\` also suggests library entries. Fields on a character sheet suggest them while you type, and open them with a click.
- **Link the terms of a page.** A button on the page turns names of spells, conditions and abilities into links to the library.
- **Homebrew.** Make your own class, species or background in the character builder, as a page, in a library of your own or both. Put any page into a homebrew library, export the library as a file and share it.

## Planning and running the game

- **Sessions.** **Sessions** in the sidebar logs each session with a page of its own (Recap, Decisions and consequences, Loose ends, Next session) and shows statistics of what was written.
- **What carries over.** A new session page brings along the open loose ends of the last one and what you planned for next time.
- **The next session.** **Plan it**, under Sessions or on Home, sets a date and a line for everyone. Or propose a few dates; everyone answers yes, maybe or no, and you pick one.
- **Previously on.** Home shows the recap of the last session, to read out at the start.
- **Today in the world.** On the timeline, **Set today in the world** fixes the date and hour in the game. Move it on by an hour, a long rest, the next morning or a week from the timeline, Home or the table. The table's daylight follows the hour.
- **Todos.** \`/todo\` leaves a marker with a note. Give it a due date and a person with its small calendar. **Todos** (**Alt + T**) lists them all, late ones first, and filters to yours.
- **Quick capture.** **Alt + C** catches a loose idea from anywhere. It lands in the **Zettelkasten** (**Alt + Y**), where you mark notes read, delete them or turn them into a page.
- **Comments.** Type **@** in a page, pick a person and write. They find it under **Comments** in the sidebar. Tick it to mark it resolved.
- **Quest log.** Quests are special pages with a status, who gave them, where they lead and the reward. The **Quest log** lists them as rumoured, active, done or failed, and changes the status.
- **Party overview.** For GMs: every character's hit points, armor class, passive senses, spell slots, conditions and inspiration, and a long rest for everyone.
- **Generators.** **Generators** in the sidebar makes up names in several styles, a person met on the road, an inn, a shop, an adventure hook or loot. Copy a result or make it a page.
- **Boards.** **Boards** is a wall for a mystery or a web of factions: add notes and pages (or drag pages from the sidebar), move them, and join two with a string. Click a string to label or cut it.
- **What is new.** Home lists pages others changed since your last visit, and the sidebar marks them with a dot until you open them.

## Building the world

- **Maps.** **Maps** in the sidebar: upload a map picture and zoom into it. Add markers, lines and regions, measure, use layers and put maps inside maps. Click a marker to change it in the inspector.
- **Pin a page to a map.** \`/pin\` in a page marks where it is on a map, and the marker opens the page.
- **Things that change over time.** A marker can move or change with the date in the world.
- **Travel time.** Give a map a scale, and the Measure tool tells how long a way takes on foot, on horseback, by cart, by ship or by airship.
- **Travelling with the party.** In a marker's settings, tick **This is the party**. Then the **Travel** tool (for GMs, on a map with a scale) moves it: pick the pace, click where the party goes and confirm. The date in the world moves on by the time the way takes. A region can have **Encounters on the road**: a roll table and how likely an encounter is each day. Each day the party spends in the region rolls once, and what they meet is listed in **The journey**. **Open at the table** makes a scene for it; if the result names a saved encounter, its creatures wait on the scene, hidden.
- **Keep things from the players.** A marker or a timeline event can be hidden from players.
- **Timeline and calendar.** **Timeline** lists every event. Give a page a date with \`/teven\`, or add events on the timeline. Make the world's own calendar with its months, weeks and years.
- **Relations.** \`/relation\` links a page to a parent, spouse, sibling, ally, rival or any relation you name. **Relations** draws family trees and diagrams.
- **The graph.** **Graph** (**Alt + G**) draws how pages link to each other. Filter it by tag.

## The tabletop

Open **Tabletop** in the sidebar. The GM builds scenes; everyone sees them live.

### Tables and scenes

- **Scenes.** **+** at the top makes a scene. The **Scene** panel sets its map picture (or a looping video), grid, cell size, lighting, fog of war, weather and notes for the GM.
- **Scene folders and copies.** Keep scenes in folders, copy a scene, and send some players to another scene while the rest stay.
- **Scene cards.** The picture button beside the scene list shows every scene as a card with its map. Drag the cards into order, click one to look at it, move the players there from it, and see who is on which scene. The map of the next scene is fetched ahead, so moving on shows it at once.
- **More than one table.** One world can run several tables, each with its own scenes, chat, combat and settings.
- **Line up the grid.** The Align tool lines the scene's grid up with a grid drawn in the map picture.
- **Asset library.** Every picture and sound of the world, searchable by name and tag, with a storage limit.

### Tokens

- **Add tokens.** The token button adds one in the middle of the view. Drag a page from the sidebar onto the map to make its token, and keep a token as the page's default.
- **The token panel.** Click a token to set its hit points, damage, healing, conditions, size, picture, shape, border, tint, height, auras, bars, markers of your own and action buttons.
- **The token menu.** Right-click a token, or press and hold on a phone: damage, heal, target, fight, turn, hide, lock, order, duplicate, delete.
- **Targets.** **T** puts a ring in your colour round a token for everyone, with its distance.
- **Keys.** **F** fits the view, **R** turns, **H** hides, **L** locks, **T** targets. Change them in the Table panel.
- **Creatures from the Library.** With nothing selected, the token panel finds a creature in the Library. Drag it onto the map, or click it to put it in the middle of the view. The first one becomes a page of the world and the next ones use that page. Creatures in the Library view can be dragged onto the map too.
- **Moving.** Drag a token. It stops at walls, the ruler counts its walking speed, and difficult terrain costs double.
- **Hidden hit points.** Hide a creature's hit points and players see how hurt it looks, in words and as a bar.
- **At a glance.** Rest the mouse on a token for its card: hit points, armor class, speed, conditions and how far away it is. Damage and healing rise off a token as numbers, and tokens moved by others slide to where they went.
- **At 0 hit points.** A fallen token fades and lies under the others; the Table panel can also take fallen creatures out of the fight.
- **Height.** A token's height counts in every distance, in reach and opportunity attacks, and in who is inside a spell area. Walls can be given a height in the wall tool: a token flying higher sees and moves over them.
- **Auras and spell areas that follow.** A token can have up to six named auras, and the GM can keep some to themselves. Click a spell area and choose **Moves with** to have it follow a token, such as Spirit Guardians or a paladin's aura.
- **Shared sight.** A token can share what it sees with the whole party.

### Walls, fog and light

- **Walls, doors and windows.** The wall tool draws walls that stop sight, light and tokens. Doors open and lock, windows let light through, and walls can be one-way. Drag the end of a wall to move it. **Select** in the wall tool picks walls with a click (Shift adds more) or a box dragged round them: change their height or kind, open their doors, cut one in two where it was clicked, join two that meet, or delete them all.
- **Fog of war and darkness.** Switch them on per scene in the Scene panel. Players see only what their tokens see.
- **Show part of the map.** The GM's **Show an area** tool marks an area with a rectangle, a shape clicked corner by corner, a brush, or **Room**: one click inside a room shows all of it, up to its walls and doors. **Put the fog back** makes players forget what they explored in an area. The Scene panel forgets the whole map for everyone, or for one player.
- **Spectators.** People who only read the world watch the table. Under fog or in the dark they see what the whole party sees, so a stream or a screen at the table gives nothing away. **Spectators see what the party sees** in the Table panel can be switched off to show them the whole map.
- **The wiki fills in as you play.** Under Permissions, **Pages found at the table** can show a page to the players when they come upon it: a token linked to the page is shown on the map, a pin with the page is put down where they can see it, or a handout that names the page (\`{{Title}}\`) is shown to them. Set it to show the page at once or to ask you first; what waits is listed in the GM part of the Table panel and under Permissions. A page found this way says in which session it was found. A page whose own rule keeps it from everyone stays hidden.
- **The world remembers.** What happens at the table is written back, each part a switch in the Table panel. When a person of the wiki comes out in the open where the party plays, each character on the scene gets a "met" relation to them. A rest moves the hour at the table (an hour for a short rest, eight for a long one) and the date in the world, once for the whole party. Going to a scene marks its place as visited on the world maps: the page its notes name as \`{{Title}}\`, or the page with the scene's name. **Give…** under a character's token puts things and coins onto their sheet ("Longsword, 3 arrows, 12 gp"). **Recap into the session page** in the chat writes the highlights (places, natural 20s and 1s, who went down) and what was said into the page of that day's session, making the session if there is none.
- **Room key.** A dungeon made with the generator keeps its rooms with the map. Under **Room key** in the Scene panel each room has its number and name, what to read aloud and notes for you. One click reads its text at the table or shows the room through the fog. **When they come in…** makes a region over the room that shows it and says its text when a player's token walks in. **Write the key into a page** puts every room in a page, the text in read-aloud boxes and your notes in secret boxes. A region can also show itself through the fog with **Show this region through the fog**.
- **Cue sheet.** Line up the beats of a session beforehand under **Cue sheet** in the Table panel: the scene the table goes to, sound that stops and tracks that start, hidden tokens that come out (select them on the map and use **Use the selected tokens**), tokens that go, a handout, the hour and words to say. Play them one after another with **Next** or the key N, and B to play the one before again. Players never see the sheet.
- **Playing in person.** **Open the table's screen** in the Table panel (or copy its address) gives a page for a TV or a screen laid flat: the map as the party sees it, under the fog and in the dark, with the order of play large during a fight and nothing to click. It shows only what the party sees even when signed in as the GM, and keeps the screen awake. Use **Bring everyone here** to show the TV the part of the map you want. Each player's phone stays their own screen for the sheet, whispers and handouts.
- **Speaking as someone.** When you speak as someone with \`/as Name\` (or as a token), and a token on your scene or a page of the world has that name, the players and the table's screen see their portrait large for a few seconds. You see what their page says about playing them beside the map: the quick facts of its side box, sections such as "Look and voice" or "What they know", and its secret boxes.
- **Lights.** The light tool places torches, lanterns and coloured lights, fog clouds and magical darkness. A torch in a token's inventory lights the token. A placed light can be **Switched by** a door (lit while it is open, or while it is shut) or the hour of the day (street lamps from dusk to dawn), and a region can light it or put it out when someone steps in.
- **Darkvision, blindsight and truesight.** Tokens see by their senses; darkvision is grey.
- **Show areas to players.** The reveal tool shows a part of the map, and takes it back with a click.
- **See as a player.** The GM can preview the fog, darkness and secret doors as a player or through one token.
- **Time of day.** The hour in the world sets how dark the scenes are.
- **Roofs.** A roof fades when a token walks under it.
- **Weather and mood.** Rain, a storm, snow or rolling fog over a scene. The GM can lay a mood (storm, night, fire, mist, snow) over everyone's app.

### Drawing and measuring

- **Measure.** The ruler measures a distance; **Shift** keeps the last leg.
- **Draw.** Lines, arrows, shapes and spell areas, with a fill strength. Marks can fade. Click a drawing with the select tool to change it in the side panel.
- **Pins.** Pins on the map open pages.
- **Pins that lead to a scene.** A pin can lead to another scene: the city on the world map, the dungeon under the inn. Choose the scene under **Leads to** when you place the pin, or click the pin later with the select tool. The pin gets a white ring on your map. Click it and **Move the players to…** takes the players and the table's screen there; **Look at it** shows it only to you. Players see the pin and its page, not where it leads.
- **Ping and pull.** Ping a spot to show it to everyone, or bring everyone's view to where you look.
- **Saved views.** Keep views of the map and jump back to them.
- **Undo.** **Ctrl + Z** takes back changes to walls, props, pins, lights, tokens and drawings; **Ctrl + Y** makes them again.

### Chat and dice

- **Roll.** \`/roll 1d20+5\` or the dice buttons. Dice tumble across the map when someone rolls.
- **Dice notation.** Keep and drop (\`2d20kh1\`, \`4d6dl1\`), advantage (\`1d20+3 adv\`), exploding (\`1d6!\`), rerolls (\`2d6r1\`), minimums and maximums, successes (\`8d10>=7\`) and arithmetic with brackets.
- **Private rolls and whispers.** \`/gmroll\` for the GM only, \`/blindroll\` so only the GM sees the result, \`/w name\` to whisper (\`/w gm\` reaches the GMs).
- **Talking.** \`/me\` for actions, \`/as name\` to speak as someone, \`/ooc\` out of character. A message can be taken back.
- **Roll cards.** \`/card\` makes a titled card of lines with rolls.
- **Macros.** Keep chat lines as macros with questions and references to the selected token, in folders, shared by the GM.
- **Hotbar.** Ten slots along the bottom of the map. Put a macro in one with **+**, or drag it there from the chat, and press **1** to **0** to run it.
- **Going back in the chat.** **Load older messages** at the top brings back earlier ones, the search finds words anywhere in the chat, and the tabs show only rolls, talk in character or talk out of character. Write \`{{Page title}}\` to link a page.
- **Into the notes.** Add a chat line to the session page.
- **For everyone.** **Larger text** in the Table panel makes the name plates on the map, the chat and the panels bigger, on this device. When your system asks for less motion, the map holds still: no falling weather, drifting fog, flickering lights or effects. A screen reader is told what the map shows, whose turn it is, and where a token went when moved with the arrow keys; the tokens are listed under **Token**.
- **A bad connection.** When the table loses its connection it says so at the top and tries again by itself. What you write in chat and where you move your tokens meanwhile waits and is sent when the table is back (for up to two minutes).
- **Voice and video.** Talk and see each other at the table.
- **Playing by post.** Switch on **Play by post** in the Table panel, and a fight can go on over days: whoever is away is told when their turn comes, on the home page, as a mark on **Tabletop** in the sidebar and, if you allow it, by the browser. Under **Between sessions** players write what their character does until the next game; the GM answers when they can, and the player is told. Sitting down at the table clears what waited there.

### Combat and rules

- **Combat.** The **Combat** panel rolls initiative, starts the fight, and moves through turns and rounds, shown to the players. Waiting, lair actions, legendary actions, reminders and hidden groups are there too, with a summary at the end.
- **Shaping the fight.** Drag a line of the order to move it; it takes the initiative of the one it lands before. **S** marks someone surprised: under the 2014 rules they lose their first turn, under the 2024 rules they roll initiative with disadvantage. On their turn a creature can **Ready** an action and say what sets it off; **Use** spends their reaction, and it is gone when their next turn begins. Abilities that recharge on a die ("Recharge 5-6") show beside a creature; click one when it is used, and it is rolled for, where only the GM sees, as the creature's turn begins. A turn timer (in the Table panel) counts every turn down on the map for everyone.
- **Attacks and saves.** Roll an attack or a save against targets and the damage is applied. Apply a damage roll in chat to the selected tokens.
- **Summons and familiars.** A player selects their own token and calls a summon or familiar beside it, with a name and, if they like, a creature page for its sheet. It is moved by the same people, joins a fight right after its caller on the same initiative, and is dismissed with **Dismiss**. The GM can switch this off in the Table panel.
- **Range and cover.** With one target picked, the sheet shows how far away it is and the cover the walls and creatures between give it (half, three-quarters or full), which can be changed by hand. Cover adds to the armor class and to Dexterity saves. An attack at long range is rolled with disadvantage, and one out of range asks first.
- **Rules the GM switches on.** In the Table panel: damage types with resistance, concentration saves, death saves, rests, opportunity attacks and weapon mastery.
- **Effects.** Spell effects with a duration on a token: armor class and roll bonuses, conditions, ended by hand, by the rounds or by concentration.
- **Exhaustion.** Six levels, counted on attack rolls and saves; a long rest takes one away.
- **Pathfinder 2e.** Three actions a turn, back at the start of each turn.

### Maps, dungeons and encounters

- **The map editor.** **Open the map editor** in the Scene panel: draw rooms, corridors and caves, floors and terrain, doors, windows and secret doors, place objects and lights, then **Make the scene** with its walls.
- **Edges.** In the editor's Map tab: square along the grid, cut at an angle, or smooth curves for caves.
- **Dungeon generator.** The editor's **Dungeon** tab makes a whole dungeon: a crypt, a cave, a temple, a palace and more, with the rooms you ask for, furnished from your libraries, and with foes for your party placed where they make sense. Save your settings as presets.
- **Asset packs.** Folders of map pictures on the server (such as Forgotten Adventures) are read in place and used by the map editor and the dungeon generator.
- **Universal VTT.** Import and export maps with their walls, doors and lights.
- **Encounters.** The **Encounters** panel builds a fight from the world's creatures and the library, rates its difficulty for the party, generates one of the kind you want, and places it on the scene.
- **Regions.** Places on a scene, clicked out on the map or a circle, where things happen by themselves. They can fire when a player's token comes in or goes out, when a turn starts there, when a round begins or when a token goes down. Then the region says something, shows a handout, starts or stops a track, hurts the token, gives it a condition, lights or puts out a light, or takes it elsewhere on the scene or to another scene (stairs). A region can also be difficult terrain or keep the rain and snow out.

### Handouts, games and sound

- **Handouts.** Write a handout and show it to chosen players; it opens on their screens. A page can be handed out too.
- **Roll tables and card decks.** Players roll and draw; hands stay private and secret tables stay secret.
- **Jukebox.** Play sound files or streams for everyone, in playlists, tied to a scene if you like. Everyone sets their own volume. The GM sets how loud each track plays and how long tracks take to fade in and out, and what plays keeps playing after the server restarts.
- **Sound board.** The lightning button on a track puts it on the sound board. A click there plays it once for everyone, over the music: a door, thunder, a scream.
- **Recap and replay.** Write a recap from the table chat into the session page, and replay the last session: tokens moving, hit points and what was said.
- **Battle reports.** In the replay, pick a fight from the list. It shows the fight's key moments round by round: hits and healing, who went down and got up, natural 20s and 1s rolled in the open. **Battle report** writes a page with how the fight went, a picture of how it ended and those moments. **Save as a video** records a short video of the fight to share with the group.

### Running the room

- **Players are here.** The bar shows who is at the table. A ready check, muting, sending away and banning players are in the Table panel.
- **Assistant GMs.** Run scenes, tokens and combat, while the table's rules and its people stay with the GMs.
- **A second screen.** The button beside a panel's title opens the chat, a token, combat, handouts or tables and sound in a window of its own. Close the window and the panel comes back.
- **A slow machine.** Options in the Table panel make the table lighter, with a frame rate readout. The table panel can sit on the left.

## Working together

- **Roles.** Everyone in a world is a GM, a player who writes, or a player who reads. A GM sees and changes everything. Settings, **People** shows who is in the world and changes their role.
- **Who can see a page.** A GM clicks the people icon at the top of a page, or right-clicks a folder, and chooses **Who can see this**: everyone, some players or GMs only. Pages follow their folder unless they have a setting of their own.
- **Players see only what is shared.** In Settings, Worlds a GM can make players see only pages opened to them, their characters and what they made.
- **What players may make.** **Permissions** in the sidebar: what players may make (pages, characters, folders, quick notes, timeline events, maps, relations, templates and more), with a default for each role and a box for each player.
- **Notes and characters of your own.** Every player can make notes (**New note**), a character (**New character**) and quick notes. They are seen by their maker and the GMs until shared.
- **Live.** New pages, changes to maps and the table appear without a reload.
- **Invite people.** The owner makes an invite link for a world; whoever opens it joins with the role it offers.
- **Offline.** Pages you opened before still open without a connection, and you can keep writing. What you wrote is sent when you are back online.

## Sharing, import and export

- **Share a page publicly.** **Share publicly…** in the page menu gives a read-only link. Secrets stay closed, and links only reach other shared pages. Settings, Sharing lists every shared page.
- **Copy to another world.** **Copy to another world** in the page menu copies pages with their special page kinds, timeline events, map pins and history.
- **Import.** **Import pages…** in the world menu brings in an Obsidian vault, a Notion, Logseq, LegendKeeper, World Anvil or Roam export, or Markdown, HTML and text files, with links, folders, tags and pictures. **Copy for an AI tool** there gives an AI tool a page file to fill in: paste its answer back and monsters with stat blocks, people, places and prepared fights are made for you.
- **Export.** Export one page as Markdown from its menu. A GM exports a whole world as a zip with **Export this world** in Settings, Worlds.
- **Backups.** The server keeps daily backups. **Back up now** and restoring a backup are in Settings, Backups.

## How it looks

- **Themes.** Settings, Appearance: light and dark themes, each with its own texture and ornaments, and **Auto** to follow your device.
- **Your own theme.** **New theme** makes one from three colours and a texture, and warns when text gets too faint.
- **Fonts.** A font for the interface and one for page text, from many book, fantasy, handwritten and clean faces, plus the text size. A single block can have its own font.
- **A world's look.** A GM gives the world a theme, its own colours and fonts for page text and titles. Everyone can keep their own theme there.
- **Moods.** A mood over the whole world or a single page (from its **…** menu): storm, night, fire, mist or snow.
- **Atmosphere.** Textures, ornaments and a moving background: full, still or off.

## Settings and the server

- **Settings.** The gear at the bottom of the sidebar: Appearance, Keyboard shortcuts, Worlds, People, Sharing, Features, Accounts, Backups, Plugins, Desktop app and My account.
- **Worlds.** Make, rename, switch and delete worlds in Settings, Worlds, or from the world menu at the top of the sidebar.
- **Turn features off.** Settings, **Features**: a GM turns off what the group does not use, for the whole world. Nothing is deleted, and turning a feature on brings it back.
- **Shortcuts.** Change every keyboard shortcut in Settings.
- **Accounts.** Change your password in Settings, My account. The owner adds accounts, sets passwords and removes them under Accounts.
- **The admin dashboard.** Whoever runs the server decides there who may open which world, and adds people.
- **Plugins.** The owner turns on plugins in Settings, Plugins, such as the image administration.

## Keyboard shortcuts

- **Ctrl + K**: quick search and commands
- **Alt + N**: new page
- **Alt + C**: quick capture
- **Alt + Z**: zen mode
- **Alt + ←** and **Alt + →**: back and forward
- **Alt + W**: close the tab
- **Alt + B**: show or hide the sidebar
- **Alt + G**: the graph
- **Alt + Y**: the zettelkasten
- **Alt + T**: todos
- **Alt + L**: add from the library
- **Ctrl + F**: find and replace in the page
- **Alt + S**: a note to the session page
- **Alt + ↑** and **Alt + ↓**: move a block
`

/** Bold and code inside a line, as text nodes with marks. */
function inline(s: string): DocNode[] {
  const out: DocNode[] = []
  const re = /\*\*(.+?)\*\*|`(.+?)`/g
  let at = 0
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > at) out.push({ type: 'text', text: s.slice(at, m.index) })
    out.push(m[1] !== undefined ? { type: 'text', text: m[1], marks: [{ type: 'bold' }] } : { type: 'text', text: m[2], marks: [{ type: 'code' }] })
    at = m.index + m[0].length
  }
  if (at < s.length) out.push({ type: 'text', text: s.slice(at) })
  return out
}

const para = (s: string): DocNode => ({ type: 'paragraph', content: inline(s) })

/** The page's document, made anew each time (fresh heading ids). */
export function guideDoc(source = GUIDE): DocNode {
  const blocks: DocNode[] = []
  let list: DocNode | null = null
  let note: DocNode | null = null
  for (const raw of source.split('\n')) {
    const line = raw.trim()
    if (!line.startsWith('- ')) list = null
    if (!line.startsWith('> ')) note = null
    if (!line) continue
    const h = /^(#{2,3}) (.*)$/.exec(line)
    if (h) blocks.push({ type: 'heading', attrs: { level: h[1].length }, content: inline(h[2]) })
    else if (line === '[toc]') blocks.push({ type: 'toc' })
    else if (line.startsWith('- ')) {
      if (!list) { list = { type: 'bulletList', content: [] }; blocks.push(list) }
      list.content!.push({ type: 'listItem', content: [para(line.slice(2))] })
    } else if (line.startsWith('> ')) {
      if (!note) { note = { type: 'callout', attrs: { kind: 'info', reveal: [] }, content: [] }; blocks.push(note) }
      note.content!.push(para(line.slice(2)))
    } else blocks.push(para(line))
  }
  return ensureHeadingIds({ type: 'doc', content: blocks })
}

/** Puts the page at the top of a world. Works on any database handle, so the migration can use it before the app's own is ready. */
export function addGuide(d: Database.Database, workspaceId: string, t = Date.now()): string {
  const id = crypto.randomUUID()
  const doc = guideDoc()
  const ex = extract(doc)
  d.prepare(
    `INSERT INTO pages(id,workspace_id,folder_id,title,icon,content,props,text,outline,word_count,created_at,updated_at)
     VALUES(?,?,NULL,?,?,?,'{}',?,?,?,?,?)`,
  ).run(id, workspaceId, GUIDE_TITLE, GUIDE_ICON, JSON.stringify(doc), ex.text, JSON.stringify(ex.outline), ex.wordCount, t, t)
  return id
}
