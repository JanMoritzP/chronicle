# Changelog

Newest first. The version in `electron/package.json` is the app version; the release notes on GitHub are what the in-app update dialog shows, so keep each entry short and in plain words. Sections after 0.2.0 are written by `scripts/release.mjs` from the commit subjects, so the commit messages carry the release notes.

## 0.128.0 (2026-12-11)

### Features
- import pages from a Chronicle page file: copy a request for an AI tool, paste its answer, and get monsters with stat blocks, people, places and prepared fights

## 0.127.0 (2026-12-10)

### Features
- a pin on a scene can lead to another scene, such as the city on the world map; the GM clicks it and moves the players, and the table's screen, there

## 0.126.0 (2026-12-07)

### Features
- dark themes get a live shader backdrop behind glass panels, one pointer light every surface obeys, and the page becomes a tome, slab or leaf stack
- every theme with a material shows a spinning 3D object over the home page and sign-in, a light follows the pointer, and card edges glow
- themes have real depth, with cards that tilt toward the pointer and a 3D scene of their own in each dark theme

### Bug Fixes
- remove the spinning object from the home page and sign-in

## 0.125.0 (2026-12-07)

### Features
- the 5e character sheet is laid out as the printed 5e character sheet, on three tabs (Character, Details, Spells), with personality, looks, backstory, allies, faction and treasure as fields of their own that Export as PDF now fills in too

## 0.124.0 (2026-12-07)

### Features
- export a character as the printable 5e character sheet PDF; the server owner adds the blank sheet once in Settings

## 0.123.3 (2026-12-07)

### Bug Fixes
- a token partly out of sight is drawn only where it is seen and lit: the part behind a wall or in the dark is cut away, also over ground seen before, and whether a token shows is decided again once the fog is drawn, so it no longer stays hidden after a change of view

## 0.123.2 (2026-12-07)

### Bug Fixes
- a token is seen when any part of it is in view and in light, and the shadow of a wall covers the rest of it, so a creature half behind a corner or half out of the lamplight no longer vanishes from the players

## 0.123.1 (2026-12-07)

### Bug Fixes
- Home no longer goes blank: the list of what waits for you at the table, and the tracks in the cue form, are read from the store without being rebuilt on every read

## 0.123.0 (2026-12-07)

### Features
- the cue sheet and downtime between sessions can be turned off for a world, travel with the party goes with Travel on maps, the tabletop audit says what of its second pass is built, and the new features are in the test catalog
- play by post: a table can go on over days, telling whoever is away when their turn comes, and players write what their characters do between sessions for the GM to answer
- battle reports: pick a fight in the replay to see its key moments round by round, write it into a page with a picture of how it ended, or save it as a short video for the group
- travel on the world map: mark the party, click where it goes, and the date moves on by the days the road takes while the regions on the way roll for encounters that open as scenes at the table
- when the GM speaks as someone of the wiki, the players see their portrait large and the GM sees how their page says to play them
- a screen for groups that meet in person: a TV shows the map as the party sees it and the order of play, with nothing to click, while phones stay each player's own
- a cue sheet for the session: line up scenes, sound, handouts, creatures that come out and words to say, then play them one after another with one key
- a generated dungeon keeps its room key at the table: read a room aloud, show it through the fog, let it show itself and speak when the party walks in, or write the key into a page
- the world remembers what happens at the table: characters meet the people they come upon, rests move the clock, places played are marked on the world map, the GM hands loot onto sheets, and the recap with its highlights goes into the session page
- pages the players come upon at the table (a token on the map, a pin, a handout naming them) can be shown to them by themselves or after the GM agrees, and say in which session they were found
- the map holds still for people who ask for less motion, text at the table can be larger, and a screen reader is told what the map shows, whose turn it is and where a moved token went
- a load test puts a full table on a dark, fogged scene with walls, lights and sixty creatures and measures how fast every move comes back
- chat written and tokens moved while the table's connection is down wait and are sent when it is back, and the notice at the top says how many wait
- spectators see what the party sees under the fog and in the dark, so a stream or a screen at the table gives nothing away, and the GM can still show them the whole map
- players call summons and familiars beside their own tokens without the right to add any token, they act right after their caller in a fight, and are dismissed again
- an attack on the map shows how far away the target is and the cover the walls and creatures give it, cover counts against the roll, long range rolls with disadvantage and an attack out of range asks first
- walls are picked with a click or a box and changed together, cut in two and joined, and a light can follow a door, the hour of the day or a region someone steps into
- the order of play is dragged into shape, the surprised lose their first turn, actions can be readied, a turn timer counts down on the map, and abilities that recharge on a die are rolled for at the start of the creature's turn
- a sound board plays a sound once for everyone, each track has its own loudness, music fades in and out and keeps playing after the server restarts, and panels of the table open in windows of their own for a second screen
- the GM sees every scene as a card with its map, drags them into order and sees who is on which, creatures of the Library go straight onto the map, the chat loads older messages, finds words, has tabs for rolls and talk and links pages, and macros sit in a hotbar run with the keys 1 to 0
- triggers become regions: an outline clicked on the map with several things that happen when a token comes in, goes out or starts its turn there (damage, a condition, moving it, tracks, handouts, words), and regions can be difficult terrain or keep the rain and snow out
- height counts in distances, reach, opportunity attacks, spell areas and sight, walls can be low enough to fly over, a token can carry several named auras with some for the GM only, and a spell area can move with its token
- the GM shows players a whole room in one click, a shape or a brush stroke through the fog, puts the fog back over an area so players forget it, and can make one player forget the map
- tokens moved by others slide to where they went, damage and healing rise off a token as numbers, resting the mouse on a token shows its card, and a token at 0 hit points fades and lies under the others, with fallen creatures taken out of the fight if the table says so

### Bug Fixes
- the test catalog gives roll templates their own id, so the sheet card and the roll card are counted apart

## 0.122.0 (2026-12-06)

### Features
- every world starts with a page on what Chronicle can do and how, and worlds made before get it once
- generated dungeons get walls cut at an angle and caves, pools and lava in smooth curves, formal rooms laid out round their middle line, furniture that fits the room, and an Edges choice in the map editor

## 0.121.0 (2026-12-05)

### Features
- generated dungeons get a map sized to their rooms, uneven caverns and winding tunnels, cell-for-cell mirrored palaces and temples, and a Dungeon tab with the buttons on top, folding settings, rooms shown at a click and no question when re-rolling

## 0.120.0 (2026-12-05)

### Features
- assistant GMs run scenes, tokens and combat and see what the GM sees, while the table's rules, muting, kicking, banning and deleting scenes stay with its GMs
- PNG icons so more phones offer to install the app; the roadmaps no longer say that built things are missing, and the tabletop audit lists what has been done since
- a table setting lets players see how hurt a creature looks (unhurt, hurt, bloodied, near death, down) when its hit points are kept from them, in the token panel and as a bar on the map
- very large map pictures are drawn in pieces, so a map bigger than the graphics card can hold still shows; target rings grow with the token so they show on maps with large cells, and the distance is measured from a selected token that is not itself a target; the token menu stays open after the right-click that opened it
- target tokens with T or from the token menu, so everyone sees a ring in your colour and you see how far each target is; the GM takes back changes to walls, props, pins, lights and tokens with Ctrl+Z or the new Undo button, and makes them again with Ctrl+Y
- a right-click on a token (or a long press) opens a menu to damage, heal, open its page, add it to the fight, turn, hide, lock, reorder, duplicate or delete it, for every selected token at once; the GM drags a page from the sidebar onto the map to make a token of it, or a picture from the computer, and a token set up once can be kept as the default for every new token of its page
- the grid of a scene can be lined up with the grid drawn in a map, by dragging a box over a few cells with the new Align tool or by typing where it starts; drawings, spell areas and pins open in the side panel when clicked, to change their colour, words, direction, length, page and who sees them, and the GM drags pins to move them
- table dice reroll (2d6r1, 1d20ro<3), count successes (8d10>=7 with f1 for failures), explode into one die (1d6!!), cap a die (1d8max6) and do arithmetic with * / brackets and floor, ceil and round
- at the table a tie of initiative goes to the higher Dexterity, creatures can roll initiative by group, players roll their own, legendary actions follow the sheet, a chime and a banner say when it is your turn, /w gm and /blindroll, chat messages can be taken back, pasted tokens are numbered and tokens can be brought to the front

## 0.119.0 (2026-12-05)

### Features
- a GM can turn Chronicle's features on or off for each world in Settings, Features: quests, boards, maps, the tabletop, dice chips, page lists, export and over forty more, each gone from the sidebar, search and slash menu while off, with pages and blocks kept as they were

## 0.118.0 (2026-12-05)

### Features
- lists of pages with /list, due dates and people on todos, a quest log, boards of clues joined by strings, generators for names, people, inns, shops, hooks and loot, travel time on map measures, tags that can be renamed or merged, search filters by tag, type and folder, favourites, a page menu on right-click, Markdown export of a page, a world clock and /worlddate, the next session and what carries over, previously on, what's new since one's last visit, a picture lightbox, and pages that can be opened and written in without a connection

## 0.117.1 (2026-12-05)

### Bug Fixes
- the block handle stays while the mouse moves over to it, so its menu can be reached with the mouse

## 0.117.0 (2026-12-04)

### Features
- dice chips with [[2d6+3]] in pages, Markdown paste, find and replace, a grouped slash menu and a block menu with a font per block, page names that link with a click, a session note on Alt+S, zen typewriter and focus modes, seven more themes with preview cards, Auto, themes of one's own, a world's own colours and fonts, a mood per page, and 43 bundled fonts

## 0.116.1 (2026-12-04)

### Bug Fixes
- every theme's buttons are readable and dark themes draw dark controls, the hit point bar and number format follow the theme and the app, the sheet's library card takes the keyboard, and classes get their features of every level without a library: texts that follow the level, domain and oath spells, Primal Knowledge, Feral Instinct, more weapon masteries, species uses counted and kit weapons as attacks

## 0.116.0 (2026-12-04)

### Features
- levelling up asks for expertise and a second class's skill, attacks show Extra Attack, Rage damage and Sneak Attack with rolls of their own, the builder takes a feat or an Epic Boon in place of the scores and a warlock's Mystic Arcanum, monk weapons use the Martial Arts die, and exhaustion, grappled, restrained and slowed take a token's speed

## 0.115.0 (2026-12-04)

### Features
- the builder chooses spells of every level a character casts, a token's speed counts what the class adds, the table applies 2024 weapon mastery (Graze, Topple, Sap, Slow, and names Vex, Push, Cleave and Nick), the Magic Initiate lists follow the SRD 5.2, and a monk's unarmed strike grows with Martial Arts

## 0.114.0 (2026-12-04)

### Features
- casting spends a slot of the spell's level or higher and rolls its damage there, cantrips grow with the character, exhaustion has levels the table applies, Jack of All Trades, Remarkable Athlete, Reliable Talent and Aura of Protection count, armor class can follow the armor worn, every speed shows with what the class adds, XP says when the next level is reached, armor and weapon training have their own fields (2024 multiclassing too), and the builder makes characters up to level 20 with the 2024 kits, weapon masteries, orders, Magic Initiate spells and the 2014 ranger's choices

## 0.113.1 (2026-12-04)

### Bug Fixes
- a character's numbers follow its level: attacks worked out from the sheet, Pact Magic slots apart and back on a short rest, Mystic Arcanum, hit points for every level, the 2024 class tables and long rest, item bonuses at the table, and counted uses of class features

## 0.113.0 (2026-12-04)

### Features
- the character builder asks for the level 1 choices (a 2014 cleric's domain, sorcerer's origin and warlock's patron, a fighting style, dragon ancestry, elf, gnome and goliath lineages, tiefling legacy, a human's Origin feat, open languages, extra skills and a rogue's expertise), lets you choose spells from the class list, and starts you with a kit of your choice or gold

## 0.112.0 (2026-12-03)

### Features
- a permissions page where a GM sets, for each player, what they may make (pages, characters, folders, quick notes, timeline events, the calendar, maps, markers, relations, session logs, templates and more) and which folders they see; players may make pages but not timeline events by default, and a player who can not write at the top of the world gets a page of their own there

## 0.111.2 (2026-12-03)

### Bug Fixes
- the read-only role is called a player who keeps their own character and notes, in invite links, the join page, the invite email and People, instead of a spectator who can only read

## 0.111.1 (2026-12-03)

### Bug Fixes
- the Docker build is sent only the source code, not whatever else is in the folder (asset packs, backups, zips), which made every build copy many gigabytes

## 0.111.0 (2026-12-03)

### Features
- players keep their own characters and notes: a player who only reads the world makes notes and a character they play, seen by them and the GMs until they share them; quick notes are their writer's alone; and a world setting shows players only what is shared with them

## 0.110.0 (2026-12-03)

### Features
- the map editor's asset menu shows everything in the packs, marking what the dungeon generator leaves out as by hand only, and an eye beside each kind of dungeon draws a small sample of it on the spot

## 0.109.0 (2026-12-03)

### Features
- the map editor's object menu is built round the asset packs: it opens on them, searches all of them at once, lists folders with a picture and a count, keeps the search at the top, shows bigger pictures in three sizes and remembers what was used lately

## 0.108.0 (2026-12-03)

### Features
- themed dungeon generation: 22 kinds of dungeon laid out in their own ways (round a great hall, one after another, in rows, in mirror image), each with its rooms from and to and rooms of its own in ranges, 74 kinds of room with lava, pits, webs, ice and deep water, and presets the GM saves and picks like the built-in kinds

## 0.107.0 (2026-12-03)

### Features
- enemies in generated dungeons: fights by room for the current party, of the kind of foe that fits the dungeon, each creature where it makes sense (the boss at the back, archers behind cover, sentries by the door, lurkers at the flanks), shown to the GM in the editor and made hidden tokens with the scene

## 0.106.0 (2026-12-03)

### Features
- an encounter generator makes a fight for the party of the difficulty asked for, from the world's creatures and the libraries, by kind of foe and how they come (one big foe, a leader and followers, a mixed group, a horde), and saves it as an encounter

## 0.105.0 (2026-12-03)

### Features
- floors and walls from asset packs: floor textures and wall strips read by material and setting, a look proposed for each kind of dungeon (a crypt in slate, a cave in Underdark rock) and chosen otherwise on a review screen, drawn by the dungeon generator and the map editor

## 0.104.0 (2026-12-03)

### Features
- asset packs a GM already has are read where they lie: every picture read as what it is for, its size, variants and back side, folders corrected on a review screen, placed from the map editor and used by the dungeon generator

## 0.103.0 (2026-12-03)

### Features
- a dungeon can be told which rooms it must have: search any of 35 kinds of room and say exactly how many (0 is never), in any kind of dungeon

## 0.102.0 (2026-12-02)

### Features
- the dungeon generator makes exactly the rooms asked for in eight kinds of dungeon, puts one door where each corridor meets a room, numbers the rooms from the entrance with their roles, and furnishes them sensibly from the libraries the GM picks, with how much and what content they want

## 0.101.0 (2026-12-02)

### Features
- the map editor is now a painting program for maps: floors in 14 materials, terrain, doors and windows of any width, free walls, about 80 tagged objects placed anywhere, layers, select and transform, outdoor looks, and saving by itself

## 0.100.2 (2026-12-02)

### Bug Fixes
- what moves on its own at the table (flickering lights, weather, spell areas, condition effects) is painted at most 30 times a second, so a busy table stays responsive on slower machines

## 0.100.1 (2026-12-02)

### Bug Fixes
- rain and snow draw their drops in one batch, and only the drops that catch a lamp's light one by one
- a player the GM sends away or bans from the table stays away instead of reconnecting by themself; they see why and can sit down again

## 0.100.0 (2026-12-02)

### Features
- soft coloured light that mixes, glows, casts soft shadows and shines through windows, with darkvision in grey and the sky's colour by time of day; storm and rolling fog weather, rain that catches lamplight and settling snow; spell areas with moving fire, frost, acid, rune and lightning patterns; condition effects on tokens

## 0.99.0 (2026-12-02)

### Features
- a phone character sheet with big buttons, an advantage switch, rolls, hit points, spells, gear and rests; a party overview for GMs with everyone's hit points, AC, passive senses, slots and conditions; scenes can be copied or moved to another table, a table's seats can be kept for some players, and triggers belong to their table

## 0.98.0 (2026-12-02)

### Features
- a world can have more than one table: a GM adds, renames or removes tables from the tabletop bar, and each has its own scenes, chat, combat and settings while pages, handouts and tracks stay shared

## 0.97.0 (2026-12-02)

### Features
- a GM can keep single map markers and timeline events from players, and open world maps follow other people's changes live; difficult terrain drawn by the GM costs double on the drag ruler and in combat; an effect can bring a condition that ends with it; Ctrl+Z takes back your last drawing; the end-of-fight summary shares out XP and lists the loot; copying pages to another world brings their special page types, events, history and map pins; the world export includes the tabletop

## 0.96.0 (2026-12-01)

### Features
- print a page or save it as PDF; the character builder fills the spell list; 2014 characters get 2014 species, backgrounds and feats from the library; the text stat block keeps spell lists

## 0.95.0 (2026-12-01)

### Features
- the library keeps the 2014 copy of each spell, so 2014 characters pick and read 2014 spells and 2024 characters the 2024 ones (refresh the library to get them)

## 0.94.0 (2026-12-01)

### Features
- monster pages start from a creature of the library, read as a stat block with library links, suggest library terms when edited, and write weapon attacks; stat blocks follow the theme and atmosphere, and library creatures are complete (2014 copies, spell lists, habitat, legendary actions)

## 0.93.0 (2026-12-01)

### Features
- characters pick their spells from their class list in the library, the sheet counts known and prepared spells by the rules and players prepare them for the day; voice and video at the table are on ice for now

## 0.92.0 (2026-12-01)

### Features
- a GM can give a world its own look and set a mood over everyone's app during play (storm, night, fire, mist or snow), and shared pages show their cover

## 0.91.1 (2026-12-01)

### Bug Fixes
- page details, cards and menus are easy to read again on every theme (their grain is now barely there, and gone on Dusk); Escape closes search even right after Ctrl+K; the sound controls go away when the GM stops all sound

## 0.91.0 (2026-12-01)

### Features
- every theme now has an atmosphere: dust in a sunbeam on Parchment and Linen, falling leaves on Sage, sea mist on Tide, petals on Rosewood, blooming ink on Ink, fireflies on Forest and rain on Slate, each with its own surface texture (Appearance can still or turn it off)

## 0.90.0 (2026-12-01)

### Features
- Tavern and Dusk themes come with an atmosphere: textured surfaces, ornaments on pages and a moving background of embers or stars, which can be stilled or turned off in Appearance; home cards show the page's picture and no longer run headings into the text

## 0.89.0 (2026-11-26)

### Features
- GMs decide who sees each page and folder, secret boxes stay hidden from players in the app, and pages can be imported from Obsidian, Notion, Logseq, LegendKeeper, World Anvil, Roam, Markdown and HTML

## 0.88.0 (2026-11-26)

### Features
- place fog clouds and magical darkness with the light tool, which block what players see (darkvision too), and a dragged token's view only changes once it is put down

## 0.87.0 (2026-11-26)

### Features
- pages use the whole width of large screens, with a contents list on the left, the page's links and details on the right, and a cover picture across the top

## 0.86.3 (2026-11-26)

### Bug Fixes
- skill names on a character sheet open the skill, and class features and species traits open the class or species that gives them

## 0.86.2 (2026-11-26)

### Bug Fixes
- levelling up a 2014 character offers the 2014 subclasses and class features from the library, asks again for a missed subclass, and lists what the class table changes (rages, Sneak Attack, spells known and prepared) with a warning when multiclassing lacks the 13s

## 0.86.1 (2026-11-26)

### Bug Fixes
- the "Write something…" hint on an empty line next to a picture stays on that line instead of slipping under the picture and over the next paragraph

## 0.86.0 (2026-11-26)

### Features
- the player box on a character sheet suggests the people of the world, and an image block can be an empty placeholder that you or the image administration fill later

## 0.85.0 (2026-11-26)

### Features
- player characters get their own special page with the character sheet, person pages keep only their details, and the boxes on a character sheet suggest species, classes, subclasses, items, spells and more from the library while you type

## 0.84.0 (2026-11-26)

### Features
- special pages and built-in templates keep their facts in a box in the text that you can move and resize, character sheets link to what a class, species, spell or item does, and pictures get side handles to resize

## 0.83.0 (2026-11-25)

### Features
- pictures and side boxes that the text flows around, a block handle to drag blocks, a formatting bubble, and wider, looser special pages

## 0.82.1 (2026-11-25)

### Bug Fixes
- level up follows the 2024 rules (subclass at 3, paladins and rangers casting at 1, Epic Boon) and the rules of homebrew and Open5e classes

## 0.82.0 (2026-11-25)

### Features
- the character builder offers Open5e classes, species and backgrounds, and every homebrew one

## 0.81.0 (2026-11-25)

### Features
- libraries of your own with homebrew made in place, library files, and a banner, portrait and token for characters

## 0.80.0 (2026-11-25)

### Features
- walls stop tokens, lighting with light sources you place, a character builder, a playable character sheet, and players who edit the character they play

## 0.79.0 (2026-11-22)

### Features
- give every adventure its own project in image administration

## 0.78.0 (2026-11-22)

### Features
- keep the adventure's folders and drop ids from names in image administration

## 0.77.1 (2026-11-22)

### Bug Fixes
- say why image administration cannot be reached instead of "fetch failed"

## 0.77.0 (2026-11-22)

### Features
- rewrite the image administration plugin to request pictures and receive them over HTTP

## 0.76.0 (2026-11-22)

### Features
- add plugins, starting with one that sends every picture to image administration

## 0.75.0 (2026-11-22)

### Features
- add a chat line to the session notes page

## 0.74.0 (2026-11-22)

### Features
- diagonal walls and pictures of your own as props in the map editor

## 0.73.0 (2026-11-22)

### Features
- system packs can order and hide the sections of a character sheet

## 0.72.0 (2026-11-22)

### Features
- tokens on named layers and macros kept from sheet rolls

## 0.71.1 (2026-11-22)

### Bug Fixes
- the call, dice and frame rate overlays sit on the map, not over the side panel

## 0.71.0 (2026-11-22)

### Features
- send an invite link by e-mail through the owner's own mail program

## 0.70.0 (2026-11-22)

### Features
- voice and video between the people at the table

## 0.69.0 (2026-11-22)

### Features
- dice that tumble across the map when someone rolls

## 0.68.0 (2026-11-22)

### Features
- cave brush, windows, secret doors and generated dungeons in the map editor

## 0.67.0 (2026-11-22)

### Features
- a looping video as the map

## 0.66.0 (2026-11-21)

### Features
- a time of day at the table that sets the darkness of scenes

## 0.65.0 (2026-11-21)

### Features
- stairs, a trigger that takes a token to another scene

## 0.64.0 (2026-11-21)

### Features
- options for a slow machine and a frame rate readout on the table

## 0.63.0 (2026-11-21)

### Features
- save a chat message as a macro and play playlists in the jukebox

## 0.62.0 (2026-11-21)

### Features
- rebindable table keys and a token that shares its sight with the party

## 0.61.0 (2026-11-21)

### Features
- import a Pathfinder 2e character from Pathbuilder

## 0.60.0 (2026-11-21)

### Features
- choose a species and a background from the library on a character sheet

## 0.59.0 (2026-11-21)

### Features
- system packs can add their own fields to a character sheet

## 0.58.0 (2026-11-21)

### Features
- containers in the inventory, with bags that hold weightlessly

## 0.57.0 (2026-11-21)

### Features
- torches and lanterns from the inventory, library search on the sheet and saving throw and spell bonuses from items

## 0.56.0 (2026-11-21)

### Features
- named layers for props that can be hidden, locked or kept from the players

## 0.55.0 (2026-11-21)

### Features
- cones of light, terrain walls and a night vision tint

## 0.54.0 (2026-11-21)

### Features
- subclass, ability score and feat choices when a character levels up

## 0.53.0 (2026-11-21)

### Features
- roll templates, a /card line that posts a titled card of rolls

## 0.52.0 (2026-11-21)

### Features
- a walking speed on tokens and a drag ruler coloured by the movement left

## 0.51.0 (2026-11-21)

### Features
- opportunity attacks when a token walks out of a creature's reach in combat

## 0.50.0 (2026-11-21)

### Features
- flipping props, picture variants for tokens, armor class from items and a bigger touch layout on tablets

### Bug Fixes
- the variant button no longer clashes with the Add button of the token form

## 0.49.0 (2026-11-21)

### Features
- macro folders, charges on items and a left-handed layout

## 0.48.0 (2026-11-21)

### Features
- replay of the last session with tokens moving over the map and the chat beside it
- an asset library with search, tags, bulk upload and a storage limit
- a ready check, and muting, sending away and banning players
- jukebox streams from an https address and tracks tied to a scene
- import characters from Foundry, D&D Beyond and Roll20, and export them
- /as and /ooc in chat, and applying a damage roll to the selected tokens

## 0.47.0 (2026-11-21)

### Features
- waiting in the order, lair lines, legendary actions, reminders, effects that end with a turn, hidden groups and an end-of-fight summary
- arrows, shapes, fading marks, moving drawings, covered squares, pins on the map and ping and pull
- rectangle and one-way walls, locked doors, shown areas, blindsight and truesight, moving lights
- token shapes, borders, auras, extra bars, markers, action buttons, copy and paste, rolled hit points and movement used
- scene folders, notes, copies, grid and ambient colour, and sending some players to another scene

### Bug Fixes
- labels of the new token controls no longer clash with existing ones

## 0.46.0 (2026-11-21)

### Features
- a map editor with rooms, corridors, doors, props and lights that makes a scene with its walls

## 0.45.0 (2026-11-21)

### Features
- system packs, a shareable file that changes the abilities, conditions, damage types, initiative and grid of a world and brings tables, decks and macros

## 0.44.0 (2026-11-21)

### Features
- triggers that fire by themselves, rain and snow over a scene, and an announced turn order

## 0.43.0 (2026-11-21)

### Features
- a jukebox with sound files for everyone, handouts from pages and a recap draft from the table chat
- import and export Universal VTT maps with walls, doors and lights
- saved views, bringing players to a view, undo of a move, ruler around corners, coloured lights, fading roofs and shared vision
- Pathfinder three actions, Pact Magic, death saves from damage at 0 and named invite links

## 0.42.0 (2026-11-21)

### Features
- the GM previews fog and darkness as a player or through a token, and wall ends can be dragged; fix: a wider font no longer lets the Pathfinder armor box run over the hit points

## 0.41.0 (2026-11-21)

### Features
- roll tables and card decks with secret tables, private hands and a shared discard pile

## 0.40.0 (2026-11-21)

### Features
- macros with questions and token references, and handouts the GM shows to chosen players

## 0.39.0 (2026-11-21)

### Features
- level up with class features, weight and attunement, reactions and spell areas as targets

## 0.38.0 (2026-11-21)

### Features
- spell effects with a duration on tokens, tied to rounds and concentration, reaching armor class and rolls

## 0.37.0 (2026-11-21)

### Features
- with attacks switched on, a feature is rolled against a target and its damage is applied

## 0.36.0 (2026-11-21)

### Features
- the GM can let the table apply 5e rules: damage types, concentration, death saves, rests and spell slots

## 0.35.0 (2026-11-21)

### Features
- players are no longer sent tokens they cannot see in fog, darkness or behind walls

## 0.34.0 (2026-11-21)

### Features
- invite links, so players can join a world by opening a link

## 0.33.2 (2026-11-19)

### Bug Fixes
- the order of play shows each name next to its initiative box

## 0.33.1 (2026-11-19)

### Bug Fixes
- changing someone's access in the admin dashboard no longer resets everyone's open tabletop

## 0.33.0 (2026-11-19)

### Features
- Pathfinder 2e player characters with ranks, derived numbers and strikes

## 0.32.0 (2026-11-19)

### Features
- Pathfinder 2e as a rules choice, with creature sheets, threat levels and degrees of success

## 0.31.0 (2026-11-19)

### Features
- the tabletop works on a phone with a bottom bar and a hit point strip

## 0.30.0 (2026-11-19)

### Features
- choose D&D 5e 2014 or 2024 rules for a world

## 0.29.1 (2026-11-19)

### Bug Fixes
- the tabletop works again after updating from an earlier version, scenes can be created

## 0.29.0 (2026-11-19)

### Features
- tiles on three layers and spell area templates on the tabletop

## 0.28.0 (2026-11-19)

### Features
- player characters get a full sheet on their person page

## 0.27.0 (2026-11-19)

### Features
- a monster page shows and edits its creature as a real sheet

## 0.26.0 (2026-11-19)

### Features
- encounters and drawing on the tabletop

### Bug Fixes
- the tabletop only paints while something changes

## 0.25.0 (2026-11-19)

### Features
- a combat tracker with initiative, rounds and turns on the tabletop

## 0.24.0 (2026-11-19)

### Features
- walls, doors, light and fog of war on the tabletop

## 0.23.0 (2026-11-19)

### Features
- tokens have hit points and conditions, and the table has chat and dice

## 0.22.0 (2026-11-19)

### Features
- a tabletop where the GM and players share a scene with tokens that move live

## 0.21.0 (2026-11-19)

### Features
- settings are now split into sections (appearance, shortcuts, worlds, sharing, accounts, backups, my account) with a menu on the left, or tabs on a phone

## 0.20.2 (2026-11-19)

### Bug Fixes
- words from a page imported from the library no longer count as words you wrote in the session stats

## 0.20.1 (2026-11-19)

### Bug Fixes
- scroll the world list in the sidebar menu when you have many worlds

## 0.20.0 (2026-11-19)

### Features
- switch worlds from the sidebar, and a calmer look with a Home that picks up where you left off

## 0.19.0 (2026-11-19)

### Features
- close an open brace for you when you press Enter on a chain like /h2{Heading

## 0.18.0 (2026-11-19)

### Features
- leave a comment for someone by typing @ and their name, with a Comments tab and a count in the sidebar

## 0.17.0 (2026-11-19)

### Features
- add a built-in manual, list every command when you type / and explain chain text in braces

## 0.16.0 (2026-11-19)

### Features
- add a Check for updates button to the desktop app's Settings and address screen

## 0.15.1 (2026-11-19)

### Bug Fixes
- show people coming online and leaving on the admin dashboard straight away instead of on a timer

## 0.15.0 (2026-11-19)

### Features
- add note, warning, read-aloud and secret boxes, collapsible sections, columns, a contents list, roll tables and NPC, place and encounter starters to the slash menu

## 0.14.0 (2026-11-19)

### Features
- chain blocks in the slash menu, e.g. /h2{Plot hooks}+ul>li*3 inserts a heading and a three item list

## 0.13.0 (2026-11-19)

### Features
- see who changed a page and when, and restore any earlier version of it, including its fields, tags and portrait

## 0.12.1 (2026-11-19)

### Bug Fixes
- reach the admin dashboard from other machines on your network when running with Docker Compose

## 0.12.0 (2026-11-19)

### Features
- let several people edit a world together, with an admin dashboard for who can open which world

## 0.11.0 (2026-11-18)

### Features
- show a preview card when you hover a link to a library entry

## 0.10.0 (2026-11-18)

### Features
- link the names of library entries inside text

## 0.9.1 (2026-11-18)

### Bug Fixes
- start the desktop build after every automatic release

## 0.9.0 (2026-11-18)

### Features
- link weapon properties, damage types, spell schools and creature types from library entries

## 0.8.0 (2026-11-18)

### Features
- give every library entry its own special page and let stat block forms hold links

## 0.7.0 (2026-11-18)

### Features
- link class, species, spells and more from special page fields

## 0.6.0 (2026-11-18)

### Features
- link pages to library entries and move those links when you import one

## 0.5.0 (2026-11-18)

### Features
- search the Open5e library and add creatures, spells and items to a world

## 0.4.0 (2026-11-18)

### Features
- start new pages with a todo, delete worlds, design real stat blocks and wrap page text

## 0.3.0 (2026-11-05)

### Features
- design special page layouts in a visual designer

## 0.2.0

- **Desktop app updates itself.** It checks GitHub for a new version shortly after start and every six hours. The installed app downloads and installs the update; the portable app downloads the new exe and swaps itself on restart. `Ctrl+Shift+U` (or "Check for updates" on the address screen) checks right away.
- Special pages: Person, Monster, Location and your own types, with fully custom layouts and stat block forms.
- Fixed: creating a page, special page, folder or quick capture with no world showed "not found" and a TypeError. It now asks you to create your first world.
- In-app dialogs instead of the browser's native ones, styled dropdowns, drag and drop into folders, a font setting.

## 0.1.0

First build.
