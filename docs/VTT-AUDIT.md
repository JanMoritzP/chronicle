# Tabletop (VTT) audit

Date: 2026-12-05, against `main` at `fcf333c` (release 0.119.0). A second pass on 2026-12-06, against a best-in-class tabletop rather than the roadmap, is section 9.

Method: read `docs/VTT-ROADMAP.md` and the Tabletop sections of `docs/ROADMAP.md`, then checked them against the code: the message list and schemas in `server/src/tabletop.ts`, the handlers in `server/src/table.ts`, `server/src/combat.ts`, `chat.ts` and `dice.ts`, the engine in `web/src/tabletop/` and the panels in `web/src/components/Table*.tsx`, `Tabletop.tsx` and `TokenLook.tsx`. A gap listed here was looked for in the code and not found. A wrong claim in the docs is listed under "Docs that disagree with the code".

Priority:
- **P1**: a GM or player notices it in the first session, or Roll20 and Foundry users expect it.
- **P2**: matters at a regular table.
- **P3**: polish, or for a few tables only.

Size is a rough guess: S is under a day, M is a few days, L is a week or more.

---

## Done since this audit

Built on the branch `vtt-audit-features`; each item is described in `docs/ROADMAP.md` under Tabletop.

- All of section 8's top ten, with the assistant GM but without access levels per creature (10): the token right-click menu; dropping pages and pictures on the map with a default token per page (not yet from the Library, which is its own view); the grid offset and the Align tool; tiled large map pictures; undo and redo of the GM's edits to walls, props, pins, lights and tokens; dice rerolls, success counting and arithmetic; targets with distances; the combat comforts; editing drawings, pins and spell areas (aiming and resizing an area; attaching one to a token is still open); health in words for players.
- The quick fixes: z-order buttons, numbered pasted tokens, `/w gm`, chat delete, the turn chime and notice, PNG install icons, and the doc fixes in section 4 (item 7 of section 4 is replaced by this list).
- Also `/blindroll`, a player's Roll button for their own initiative, and legendary actions counted from the sheet.

Everything else in section 3 is still open.

## Done since the second pass (section 9)

Built on `main` in the order of 9.5; each item is described in `docs/ROADMAP.md` under Tabletop, marked "second audit".

- **9.1, how play feels:** tokens slide, damage and healing rise as numbers, a hover card, a mark at 0 hit points; fog by brush, shape and whole room, and forgetting; scene cards with pictures and preloading; Library creatures dragged onto the map; older chat, chat search, tabs and page links; a hotbar on the keys 1 to 0; a sound board with fades and per-track loudness that keeps playing after a restart; panels in windows of their own.
- **9.2, rules and space:** height in distance, reach, areas and sight, with low walls; several named auras per token and spell areas that move with it; regions in place of triggers, difficult terrain and weather areas; walls picked, changed, split and joined together, and lights switched by a door, the hour or a region; combat order dragged, surprise, readied actions, a turn timer and recharge rolls; cover and range on attacks; summons and familiars for players.
- **9.3, roles and platform:** spectators see through the fog as the party does; chat and moves wait while offline; a load test (sight on the server keeps up, so no worker was needed); an accessibility pass at the table.
- **9.4, what makes it special:** all but one. The wiki fills in from the table (1), the world remembers (2), the room key (3), the cue sheet (4), a screen for groups in one room (5), the NPC when the GM speaks as them (6), travel on the world map (7), battle reports (8) and play by post (10).
- **Left out by decision:** 9.4 item 9, the map in words. The GM narrates the scene at this table, so the server describing it adds nothing here.

The features built after the end-to-end tests were paused are in `e2e/features.yml` as planned, each with a note naming the smoke and unit scripts that cover it.

## 1. Summary

The tabletop is far beyond a first version. It covers scenes, tokens, walls, dynamic light, per-player fog, combat, chat and dice, rules automation, encounters, a map editor with a dungeon generator, handouts, decks, roll tables, a jukebox, triggers, weather, replay, several tables per world, and a phone layout. The server decides what each person is sent, including hiding tokens by line of sight. Few self-hosted VTTs do that.

The gaps are not in the big systems. They are in how things are handled on the canvas and in the small comforts that Roll20 and Foundry users take for granted:

1. **Working on the canvas.** There is no right-click menu on a token, no drag and drop onto the map, no handles to resize or turn, no way to set what is in front of what, no undo for walls, props and pins, and drawings and pins cannot be edited after they are placed.
2. **Targeting and range.** Targets are picked from a list in the sheet card, not on the map. Nothing shows the distance to a target, checks range or works out cover. Height is shown on a token but plays no part in distance.
3. **Dice for other systems.** The dice cannot reroll, count successes or do arithmetic beyond `+` and `-`. That blocks most games that are not d20 games, which system packs are meant to open up.
4. **Large maps.** A scene's picture is one GPU texture of up to 25 MB, so a big map can fail to draw on weaker GPUs.
5. **Roles.** There are only GM, player and spectator: no assistant GM, no per-object access levels, no stream view.

Section 8 lists the ten changes most worth making next.

---

## 2. What is implemented

### 2.1 Table, people and sessions
| Feature | Where |
|---|---|
| A live channel per table, with the server as the only writer and each person sent only what they may see | `server/src/table.ts` |
| Several tables per world, with seats, ordering, and scenes copied or moved between tables | `routes/tables.ts`, `Tabletop.tsx` `TablePicker`, `Seats` |
| Roles: GM (the owner, world GMs and people named in the table rules), player, spectator; read-only members who play a character count as players | `tabletop.ts` `roleAt` |
| Table rules: players move their own tokens, add tokens, edit their own stats, open doors, draw, ping and share the ruler; walls stop tokens; pointers shown; shared vision | `settingsSchema` |
| Mute, kick, ban (each per table), ready check | `user.*`, `ready.*` |
| Invite links, including by e-mail through the person's own mail program | ROADMAP "Invite links" |
| Voice and video, peer to peer (built, but switched off) | `CALLS` flag, `CallPanel.tsx` |
| Session replay of token moves, hit points and scene changes (kept 30 days), recap draft, chat lines added to session notes | `Replay.tsx`, `recap.ts` |
| Phone layout: bottom bar, a strip with your own hit points, phone sheet | `Tabletop.tsx` `MyStrip`, `PhoneSheet.tsx` |
| Bigger buttons on tablets, panel on the left for left-handed use, rebindable single keys, lighter drawing and a frames per second readout for slow machines | `TablePanel` |

### 2.2 Scenes and camera
| Feature | Where |
|---|---|
| Picture or looping video (WebM, MP4) as the map, size up to 40,000 px | `scenePatch`, `engine.ts` |
| Square grid, hexes with a pointy or flat top, no grid; cell size, unit, four diagonal rules, grid colour and strength | `grid.ts` |
| Folder, GM notes, duplicate, delete, Universal VTT import and export | `ScenePanel` |
| Moving all players, sending some players (split party), bringing everyone to the GM's view, Alt+Shift ping to pull everyone, saved views (kept in the browser) | `scene.activate/send`, `camera.pull` |
| GM preview as a player, as all players, or through one token | `setPreview` |
| Weather (rain, snow, storm, fog), ambient colour, time of day, world mood | `scenePatch.weather`, `DaylightControl` |
| 12 named layers that can be kept from players, locked or hidden on your own screen | `scenePatch.layers` |

### 2.3 Tokens
| Feature | Where |
|---|---|
| Name, size (0.5 to 5 cells in the UI), colour or picture, turn in 45° steps, hide, lock, owners | `TokenPanel` |
| Shape (round, square, hex), border, tint, flip, hidden name plate, height marker, one aura, up to 3 extra bars, up to 8 picture variants with shuffle, up to 8 action buttons | `TokenLook.tsx`, `validTokenLook` |
| Hit points (current, maximum, temporary), armor class, speed, conditions with first-letter chips, custom markers, effects with rounds, effects that bring a condition, hit points hidden from players | `statPatch`, `effects.ts` |
| Linking to a page (picture, hit points and armor class from the sheet, owners follow who plays the page), rolled hit points, sheet card with roll buttons | `LinkPage`, `TableSheet.tsx` |
| Copy and paste, multi-select (Shift-drag, Ctrl+A), arrow-key nudges, undo of the last 30 drags | `Tabletop.tsx` `onKey` |
| Walls stop tokens, checked on the server; drag ruler with speed, dash and difficult terrain; movement in combat counted on the server | `movement.ts`, `terrain.ts` |
| Light from carried items (torch, lantern), condition effects drawn on the token, soft shadows | `token.light`, `fx.ts` |

### 2.4 Walls, light and fog
| Feature | Where |
|---|---|
| Wall kinds: wall, door, secret door, window, one-way, terrain. Drawn as lines or a rectangle, ends snap and can be dragged, locked doors | `wall.*`, `door.*` |
| Lighting switched on per scene, darkness, sky colour by hour, light sources with presets, colour, flicker or pulse, cone angle and direction, put out without losing settings | `TableLight.tsx`, `fog.ts` |
| Vision: sight range, darkvision, blindsight, truesight, darkvision drawn in grey, shared vision per table or per token | `SightLight`, `visibility.ts` |
| Fog clouds and magical darkness as areas that block sight | `sightWithAreas` |
| Per-player fog memory, reset, GM "show area" and "hide area" rectangles, the view updating when the token is dropped | `fog.*` |
| The server hides tokens that a player's tokens cannot see | `server/src/visibility.ts`, `sight.ts` |
| Roofs (overhead props) fade over your own tokens | `updateRoofs` |

### 2.5 Drawing, measuring and props
| Feature | Where |
|---|---|
| Pen, line, arrow, shape, box, circle, text; 7 colours, width, fill strength, fading marks, GM-only drawings, Ctrl+Z on your own drawings, moving drawings, clearing all | `draw.*` |
| Spell areas (cone, ray, burst, cube) that colour the cells they cover and can be the target of an attack | `inTemplate` |
| Difficult terrain areas | `drawings.terrain` |
| Ruler with Shift-waypoints, shared with others, pings, other people's pointers | `ruler`, `ping`, `cursor` |
| Pins with a label, a page link and GM-only | `pin.*` |
| Props (tiles) on three stacking layers plus named layers; size, rotation, flip, lock, hide, forward and back | `TableTiles.tsx` |

### 2.6 Combat and rules
| Feature | Where |
|---|---|
| Order of play: add selected or all, roll initiative, players type their own, start, next, previous, end, clear, hidden combatants, out of the fight, Wait, lair and other lines, legendary pips, reactions, turn reminders, Pathfinder 2e action pips, distance moved | `combat.ts`, `CombatPanel` |
| Encounter builder (2014 XP), encounter generator (2014, 2024, Pathfinder 2e), staging hidden groups, reinforcements, end-of-fight XP and spoils | `encounter.ts`, `encounterGen.ts` |
| Automation, each part off by default: damage types, concentration, death saves, attacks and saves against targets (and areas), weapon mastery, opportunity attacks, exhaustion, rests, spell slots and uses | `rules5e.ts`, `effects.ts` |
| Party overview | `Party.tsx` |

### 2.7 Chat, dice and play aids
| Feature | Where |
|---|---|
| Dice: `NdS`, `kh kl dh dl`, explode `!`, `min`, `d%`, `adv` and `dis`, inline `[[ ]]`, DC degrees of success | `dice.ts` |
| Commands: `/roll`, `/gmroll`, `/w`, `/me`, `/ooc`, `/as`, `/card` and Roll20-style templates, `/table` | `chat.ts` |
| Apply damage or healing from a roll, save a message as a macro, tumbling CSS dice | `RollView`, `DiceTray.tsx` |
| Macros with questions and `@{selected|…}` references, shared macros, folders | `TableMacros.tsx` |
| Handouts with chosen readers, made from pages; roll tables (weighted, secret); card decks with hands | `TableHandouts.tsx`, `TableDecks.tsx` |
| Jukebox: layered tracks, streams, playlists, tracks per scene | `TableAudio.tsx` |
| Triggers: when a token enters a place, a round begins or a token drops to 0, the table says something, shows a handout, plays a track or takes the token to another scene | `TableTriggers.tsx` |

### 2.8 Map editor and generators
A full grid painter: 14 floor materials, terrain, openings of any width, free walls, about 80 objects plus imported asset packs, layers, select and transform. A dungeon generator with 22 kinds, 74 kinds of room, five layouts, presets, furnishing recipes and enemies placed by role. "Make the scene" writes the picture, walls, lights, terrain and hidden tokens.

---

## 3. Gaps, by area

Each line gives the priority, the size, and what was found in the code.

### 3.1 Working on the canvas
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **No right-click menu on tokens.** Roll20 and Foundry put hide, conditions, initiative, bars and delete there. | P1 | M | `engine.ts:223` cancels `contextmenu`. Everything goes through the side panel, which is slow mid-fight. A small menu (or Foundry's HUD) with hide, add to combat, a few conditions, damage, delete and "open sheet" would cover most of it. |
| **No drag and drop onto the map.** Nothing can be dropped from the desktop, the sidebar (a page), the Library (a creature) or the asset library. | P1 | M | No `drop` or `dataTransfer` handlers in the tabletop. A token for a page needs "New token", a name, then "Link a page". Dropping a creature page should make a linked token with its size, hit points, vision and picture. |
| **No resize or rotate handles on tokens and props.** Turning is in 45° steps only (R or a button); sizes come from a list. | P2 | M | `TokenPanel` sizes are `[0.5, 1, 2, 3, 4, 5]`; the server allows 0.25 to 20. No non-square sizes (a 2×1 cart). The map editor already has handles that could be reused. |
| **No order (z) controls for tokens.** | P2 | S | `tokenPatch.z` exists but has no buttons. Props have Forward and Back. A mount under a rider, or a corpse under a living creature, needs this. |
| **No undo or redo for walls, props, pins, lights or scene changes.** Ctrl+Z covers token moves (30) and your own drawings (50) only. | P1 | M–L | Also listed as "not done yet" in ROADMAP. One wrong rectangle of walls, or a deleted prop, cannot be taken back. A per-scene operation log on the server (the design in VTT-ROADMAP section 2.6) would give undo, redo and an audit trail. |
| **Drawings and pins cannot be edited.** There is no `draw.update` or `pin.update`: the colour, text, fill or label stays as placed, and pins cannot be moved. | P2 | S | Only `draw.move`, `pin.add` and `pin.delete`. Fixing a typo means deleting and placing again. |
| **Spell areas cannot be turned or moved from their origin, and do not follow a token.** | P2 | S–M | They are drawings. Foundry lets an area be dragged, turned with the wheel, or attached to its caster (a Spirit Guardians aura). |
| **Pasted tokens keep their name** ("Goblin 3" pasted five times is five "Goblin 3"). | P3 | S | `Tabletop.tsx:296`. Number them as `encounter.stage` does. |
| **Box select works for tokens only**, not for walls, drawings, props or pins. There is no group delete or group move for those. | P2 | M | Moving a finished room, or deleting a region of walls, is one item at a time. |
| **Multi-select editing is thin**: rotate, nudge, delete, hide and lock by keys, roll hit points. Conditions, owners, size, layer or vision cannot be set for many tokens at once. | P3 | M | |
| **No snap toggle** (for example, hold Alt to place freely) for tokens and walls. | P3 | S | Snapping is always on for tokens on a grid; walls snap to half cells. |
| **No grid alignment helper.** Cell size is typed in pixels and there is no grid offset. | P1 | M | `scenePatch` has `gridSize` but no `gridX`/`gridY` offset, so a map whose grid does not start at the top-left corner cannot be lined up. Roll20 and Foundry both have offsets and a "drag over two cells" tool. This is one of the commonest problems with uploaded maps. |

### 3.2 Targeting, range and space
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **Targets are picked from a list, not on the map** (no T key, click or target marker that others see). | P1 | M | `TableSheet.tsx` `Target` select. Targets that show on the map ("Kara targets the ogre") help everyone follow the fight. |
| **No distance shown to a target or between tokens on hover.** | P2 | S | The ruler measures, but hovering or targeting does not show "35 ft". |
| **No range checks** (long range gives disadvantage, out of range is refused). | P3 | M | Ranges are in the sheet's attack text and could be read from it. |
| **No cover** (half or three-quarters from walls and creatures). | P3 | L | Walls are known to the server, so cover could be offered as a suggestion when attacks are automated. |
| **Height is only a marker.** Distance, reach, area hits and vision ignore it. | P2 | M | `data.elevation` is drawn (`engine.ts:437`) and used nowhere else. A flying creature 30 ft up and 20 ft away is 30 ft off by most tables' rules, and opportunity attacks fire against it. |
| **Token vision has no facing.** Lights have a cone, and the cone does not turn with the token. | P3 | S–M | `fog.ts` `Light.dir` is fixed. A bullseye lantern stays pointing the same way however the token turns. Tie `dir` to `rotation` for carried lights. |
| **No flanking** (optional rule). | P3 | S | |
| **Opportunity attacks need the mover's reach to be known**, and only the first melee attack is used. | P3 | S | As documented; fine as a first version. |

### 3.3 Walls, light and fog
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **Fog can only be revealed or hidden by rectangles.** There is no brush or polygon, no hiding of explored areas, and no reset for one player only. | P2 | M | `fog.reveal` takes `x, y, w, h`. Round rooms and caves need many rectangles. |
| **Walls cannot be split, joined or edited in bulk** (change the kind of many, turn a stretch into a door). | P2 | M | Only ends are dragged. Turning the middle of a wall into a door means deleting and redrawing. |
| **Walls are not found from the map picture.** | P3 | L | Listed in VTT-ROADMAP as "better than Roll20", not built. Universal VTT import and the map editor cover most of the need. |
| **Doors have no sound or animation**, and windows that can be opened are not a kind. | P3 | S | |
| **Walls have no height** (a low wall that a flying token sees over). | P3 | M | Goes with height in 3.2. |
| **Lights cannot be switched by a trigger, a door or the time of day** (street lamps that come on at dusk). | P3 | M | See triggers, 3.8. |
| **Darkness, fog and walls are worked out for every player and token on each change**, with no worker. | P2 | M | VTT-ROADMAP planned a Web Worker. With many lights and walls, slow devices drop frames; the "lighter drawing" option is the only relief today. Measure before building. |

### 3.4 Scenes and maps
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **Large maps are one texture.** The picture is loaded as a single `Texture` (`engine.ts:281`), capped at 25 MB (`uploads.ts:13`). | P1 | M–L | Many GPUs stop at 8,192 or 16,384 px a side, so a 20,000 px map can be blank or blurred on some machines. The world maps already tile with sharp: reuse that for scenes. |
| **The scene list is a dropdown.** There are no thumbnails, no reordering (`sort` is set on create and never changed), and no "player ribbon" showing who is on which scene. | P2 | M | `scenePatch` has no `sort`. With 30 scenes in folders, a navigator with pictures and drag to reorder is the expected tool. |
| **No starting view per scene** (where the camera opens, and the zoom). | P3 | S | Saved views are per browser only and private to the GM. |
| **Saved views live in the GM's browser** and are lost on another machine. | P3 | S | `localStorage` `tt-views:<scene>`. Store them on the scene. |
| **No preloading of the next scene's picture** for players. | P3 | S | A big map shows late for everyone when the GM moves the table. |
| **The map editor cannot trace over an uploaded map** (a picture under the grid to draw walls on). | P3 | M | |
| **A world map pin cannot open a scene**, and a world map cannot show where the party is. | P3 | M | Planned in VTT-ROADMAP sections 1 and 10, not built. It would tie the notebook to the table, which is Chronicle's strength. |
| **No scene-level access** (a scene that some GMs or players may never see). | P3 | S | |

### 3.5 Combat
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **Ties are broken by the order added**, not by Dexterity, and there is no reroll for a tie. | P2 | S | `combat.ts:30`. The 5e convention is the higher Dexterity; many tables want the GM to decide. |
| **No group initiative** (all goblins on one roll and one turn). | P2 | M | Very common for big fights. |
| **The order cannot be changed by dragging**; only typed numbers or Wait. | P3 | S | |
| **No Ready action** (act on a trigger later in the round). Wait covers delay only. | P3 | S | |
| **Players cannot roll their own initiative with a button**; they type a number or the GM rolls. | P2 | S | A roll button for a player's own token (with the sheet bonus and advantage) is expected. |
| **Nothing tells a player their turn has come** (sound, flash, or a browser notice in another tab). | P2 | S | Only the order and the blue ring change. |
| **No turn timer.** | P3 | S | |
| **Legendary actions are always 3 pips.** | P3 | S | Some creatures have more or fewer; read the number from the sheet. |
| **Conditions do not run out by themselves.** Only effects carry rounds; a plain condition such as Prone stays until removed. | P3 | S | Effects that bring a condition cover the common case. |
| **No undo of a damage or healing step** beyond typing the number back. | P3 | S | An "undo" in the chat line that applied it. |
| **No "next round" moment** for recharge rolls (a dragon's breath on 5–6) or lair reminders by creature. | P3 | M | Triggers on `round` only say text. |

### 3.6 Chat and dice
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **The dice cannot reroll** (`r1`, `ro<3` for Great Weapon Fighting or Halfling luck), **count successes** (`8d10>=7`, `cs`, `cf`) **or compound-explode** (`!!`). | P1 for packs, P2 for 5e | M | `dice.ts` reads `!`, `min`, `kh kl dh dl` and nothing else. Success pools are the heart of World of Darkness, Shadowrun, Blades in the Dark and Year Zero games, so system packs cannot open those up without them. |
| **No arithmetic beyond `+` and `-`**: no `*`, `/`, brackets, `floor`, `ceil`, `max`, or a number of dice that is itself a roll or a reference. | P2 | M | Needed by macros (`@{level}d6`, half damage). |
| **No blind roll** (the GM sees it, the roller does not) and no `/w gm` to whisper to every GM. | P2 | S | `chat.ts` whispers go to one user name. |
| **Messages cannot be deleted** (a GM removing a mistake or a spoiler) **or edited**. | P2 | S | There is no `chat.delete` message. |
| **Only the last 100 messages arrive, with no "load older" and no search.** | P3 | S–M | Messages are kept for 90 days on the server. |
| **No split between in-character and out-of-character chat**, and no filter for rolls only. | P3 | S | `/ooc` is only shown quieter. |
| **Chat text is plain**: no links to pages (`{{Name}}`), no pictures, 600 characters at most. | P3 | S–M | Wikilinks in chat would tie play to the notebook. |
| **No 3D dice with real shapes.** A d20 is a cube. | P3 | L | A design choice so far; optional polish. |

### 3.7 Roles and access
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **There are three roles only.** No assistant GM (runs the table but cannot ban or change its rules), no stream or observer view with fog. | P2 | M | `TableRole = 'gm' \| 'player' \| 'spectator'`. Spectators see the whole map, fog included (ROADMAP: "spectators are not filtered"), so a stream view needs a new role. |
| **No access levels per thing** (limited: name and picture only; observer: sees the sheet). | P2 | M | Players see nothing of a creature's sheet, or everything once they own it. Foundry's "limited" level suits allied NPCs. |
| **Only hit points and armor class can be kept private**, as one switch. Bars, conditions, name and auras cannot be hidden one by one. | P2 | S–M | `redact` removes `hp` and `ac` only. Roll20 has "see" and "edit" switches per bar. |
| **No health descriptions for players** ("unhurt", "bloodied", "near death") in place of numbers. | P2 | S | A common middle way between private and public hit points. |
| **Players cannot make tokens for their own summons or familiars** unless they may add tokens of any kind. | P3 | S | `playersCreateTokens` is all or nothing. |

### 3.8 Triggers, handouts, audio
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **Triggers have three events and four actions.** No "leaves an area", "a door opens", "a turn begins for this token" or "a token of the GM's enters". No actions that show an area, open or lock a door, switch a light, show a token, add a condition or play a sound once. Areas are circles only. | P2 | M | `trigger.save` enums. Traps, pressure plates and ambushes need the missing ones. Arbitrary scripts stay out on purpose; more fixed actions fit that decision. |
| **Handouts are plain text and one picture.** | P2 | M | No formatting, no several pictures, no PDF. A page pushed as a live, formatted handout ("From a page" copies plain text only) would use the editor Chronicle already has. |
| **Jukebox state is lost when the server restarts.** No fade in or out, no crossfade, no one-shot sound board for effects. | P3 | S–M | Documented. A sound board (door creak, thunder) is a common GM tool. |
| **No sound placed on the map** (a waterfall heard near it). | P3 | M | Cut on purpose. |

### 3.9 Tokens and actors
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **No default token for a page** (size, vision, light, bars, shape and look kept on the page and used by every new token of it). | P1 | M | Linking takes the picture, hit points and armor class only. Darkvision, size from the creature's size, and speed must be set again on every token. The encounter placer sets some of these; dropping or linking a page should too. |
| **Changes to a linked token do not go back to the page's look**, and one token cannot be made the page's default. | P2 | S | Goes with the line above. |
| **One aura per token**, always seen by everyone. | P3 | S | Paladin aura plus Spirit Guardians needs two; a GM-only aura is useful for a hidden reach. |
| **At most 3 extra bars and 8 action buttons**, a bar cannot be bound to a sheet field. | P3 | S–M | |
| **No mounts or carried tokens** (a rider that moves with the horse, a carried ally). | P3 | M | |
| **No status marker pictures.** Conditions are letter chips with effects drawn by name. | P3 | S | Colour-blind safe already; a picture set would be faster to read. |
| **No token frames or rings** (a picture is cut to a shape with a border only). | P3 | S | Polish. |

### 3.10 Robustness, performance and platform
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **The table does not work offline or on a poor connection.** A reconnect gets a fresh snapshot, and messages sent while away are lost, not queued. | P2 | M | Documented. A banner shows; a queue with retries for the person's own moves and chat would cover most short drops. |
| **No PNG icons for installing on a phone**, so some browsers do not offer to install. | P2 | S | ROADMAP "On a phone". Cheap to fix. |
| **Voice and video are switched off** (`CALLS` flag, tests skipped). | P3 | – | A decision, not a gap; listed so it is not forgotten. Without a TURN server it only works on one network. |
| **There is no load test** (8 players, 200 tokens, 2,000 walls, 30 lights), as VTT-ROADMAP sections 4 and 7 ask. | P2 | M | Only a frames per second readout exists. A headless bot player would also guard the server's per-player filtering. |
| **No sandboxed scripting.** | – | – | Left out on purpose (ROADMAP "Triggers"). Richer triggers (3.8) are the agreed path. |

### 3.11 Rules and systems (table side only)
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **Packs cannot define rolls, derived numbers, rest rules or difficulty**, so a game not built on one of the three engines needs code. | P2 | L | Documented in ROADMAP "System packs". Depends on the dice work in 3.6. |
| **The encounter builder uses the 2014 method only**; the generator knows 2024 and Pathfinder 2e. | P3 | S | ROADMAP "Encounters". Bring the builder in line with the generator. |
| **Automation does not read magic weapons**, so "nonmagical" resistance is never applied. | P3 | S | Documented. A "magical" tick on attacks would settle it. |

---

## 4. Docs that disagree with the code

These are worth fixing on their own, because the next agent (or person) reads the roadmap first.

1. `docs/VTT-ROADMAP.md` line 3 says "Status: draft for discussion. Nothing here is built." Most of it is built.
2. VTT-ROADMAP "Progress", Phase 3: "Missing: one-way and terrain walls, light animation." All three exist (`wall` kinds `oneway`, `terrain`; light `animation`).
3. VTT-ROADMAP "Progress", Phase 1: "Missing: scene folders." Scene folders exist (`scenePatch.folder`).
4. VTT-ROADMAP "Progress", Phase 2: "Missing: editing the sheet in place, characters on the sheet model, resource tracking (slots, uses), roll cards with apply-damage buttons." All of these were built later.
5. ROADMAP "Spell areas (templates)": "The cells they cover are not highlighted or counted yet." A later line in the same section says they are coloured; areas can also be targets.
6. ROADMAP "Tabletop", Encounters: "The 2024 XP budget is not included." That is still true of the builder, but the generator uses it; say so.
7. The Roll20 checklist (VTT-ROADMAP section 4) has no done or open marks. Marking each row against this audit would make it the one list to work from.

---

## 5. Compared with Roll20 and Foundry

The Roll20 and Foundry columns are from general knowledge of those products, not checked for this audit; modules and paid tiers change the picture.

| Area | Chronicle | Roll20 | Foundry (core + dnd5e) |
|---|---|---|---|
| Dynamic light, per-player fog, server hides unseen tokens | Yes, server-side hiding | Light and fog yes; hiding is client-side | Light and fog yes; hiding is client-side |
| Map editor and dungeon generator | Yes, with asset packs | No (add-ons) | No (modules) |
| Notebook, library and sheets in the same app | Yes | Journal only | Journal; sheets via the system |
| Right-click token menu or HUD | **No** | Radial menu | Token HUD |
| Drag and drop onto the map | **No** | Yes | Yes |
| Grid alignment tool and offset | **No** | Yes | Yes |
| Map targeting with markers | **No** (list) | Via API scripts | Yes |
| Height in distance | **No** | No | Partly (modules) |
| Reroll and success dice | **No** | Yes | Yes |
| Undo for walls and objects | **No** | Partly | Yes |
| Assistant GM, limited access | **No** | Partly | Yes (Assistant GM, Limited) |
| Group initiative | **No** | Via API | Yes (modules, and some systems) |
| Large map tiling | **No** | Yes | Yes |
| Sandboxed scripts | No, on purpose | API (Pro) | Macros and modules |

---

## 6. Smaller things noticed while reading

- Saved views, light presets, panel folds, keys and the left-handed layout are all per browser (`localStorage`). A GM on two machines sets them twice. Worth a per-person setting on the server one day.
- `token.move` accepts up to 100 moves at once, but `wall.update` is sent once per wall when ends are dragged (`Tabletop.tsx:138`). A batch message would cut traffic for big joins.
- `draw.add` caps points at 600, so a long freehand line is cut off rather than simplified. Simplify on the client before sending.
- Chat history arriving with the snapshot (100 messages) does not say that there are older ones.
- The "Views" control mixes "Save", the views and "Forget …" in one list; it becomes long with many views.

---

## 7. What is deliberately out

Arbitrary GM scripts, built-in voice and video (on ice), spatial sound, AI helpers, a public lobby and streaming, bundled non-CC0 asset packs. None of these is counted as a gap above, except where a smaller step fits the decision (richer fixed triggers in place of scripts).

---

## 8. The ten most worth doing next

1. **Right-click token menu** (3.1). Most noticeable in play. M.
2. **Drag and drop pages, library creatures and pictures onto the map**, with a **default token per page** (3.1, 3.9). Removes the slowest part of preparing a scene. M.
3. **Grid offset and an alignment tool** (3.1). Fixes the commonest problem with uploaded maps. M.
4. **Tiled scene pictures** (3.4). Prevents blank maps on weaker GPUs. M–L.
5. **Undo and redo for walls, props, pins and lights** through a server operation log (3.1). M–L.
6. **Dice: rerolls, success counting, arithmetic** (3.6). Opens the door for other systems. M.
7. **Targeting on the map, with distance to target** (3.2). M.
8. **Combat comforts**: Dexterity tiebreak, group initiative, player initiative button, "your turn" notice (3.5). S each.
9. **Edit drawings and pins; move, turn and attach spell areas** (3.1). S–M.
10. **Assistant GM and limited access, health descriptions for players** (3.7). M.

Quick fixes, each under a day: z-order buttons for tokens, numbering pasted tokens, `/w gm`, chat delete for GMs, a "your turn" sound, PNG install icons, the doc fixes in section 4.

---

## 9. Second pass: against a best-in-class tabletop

Date: 2026-12-06, against `main` at `941e901` (after release 0.121.0).

Method: the question this time was not "what does the roadmap still owe" but "what would a Foundry, Roll20, Owlbear Rodeo or Fantasy Grounds user miss, and what could only Chronicle do". Each gap below was looked for in the code at this commit. The other products are described from general knowledge, not checked for this pass. Items already in section 3 and still open are named in 9.2 and 9.3 without repeating their evidence.

The big systems are ahead of most self-hosted tabletops. What is left is mostly how play feels from moment to moment, and the ties between the table and the notebook, which no other tabletop can make.

### 9.1 How play feels on the canvas (new)
| Gap | P | Size | Evidence and notes |
|---|---|---|---|
| **Tokens jump, they do not slide.** Other people see a token appear at its new place. Every large tabletop slides it along its path so the table can follow a move. | P1 | S–M | `engine.ts` `layout` sets the position directly. Slide along the waypoints of `token.move`, quick (about 200 ms a cell, capped), and skip it under "lighter drawing". |
| **No floating numbers.** Damage and healing do not rise off the token ("-12"), and nothing flashes on a hit. | P2 | S | Foundry's scrolling text. The `token.stat` change already reaches every client; only drawing is missing. Respect hidden hit points and health in words. |
| **No hover card.** Hovering a token shows nothing; the GM clicks to see hit points, armor class and conditions. | P2 | S | No hover handlers in the engine. A small card after a short delay, filtered like the token panel for players. |
| **Nothing happens at 0 hit points by default.** The token is not marked as dead or down, faded, or moved under the living. | P2 | S | Only a trigger reacts to 0. A table setting: mark, fade, send to the back, take out of the fight. |
| **Fog is revealed in rectangles only.** No brush, no polygon, no "reveal this room". | P1 | M | `fog.reveal` takes `x, y, w, h` (`tabletop.ts:269`). "Reveal room" can flood the area bounded by walls from a click; see 9.4 item 3. Section 3.3 lists the brush already; this raises it to P1. |
| **The scene list is a dropdown** with no pictures, no reordering, no strip showing who is on which scene and no loading of the next map ahead. | P2 | M | Section 3.4. `scenePatch` has no `sort`. |
| **Chat keeps the last 200 messages** with no "load older", no search, no in-character and out-of-character tabs, and no `{{Page}}` links. | P2 | S–M | `table.ts` `historyFor`, `LIMIT 200` (section 3.6 says 100; the code says 200). Links to pages in chat would tie play to the notebook. |
| **Creatures cannot be dragged in from the Library**, only pages from the sidebar and pictures from the computer. | P1 | S–M | `Library.tsx` sets no drag data. Import on drop, then make the token with the page's default. |
| **No macro hotbar.** Foundry's numbered bar (keys 1 to 0) is what many players reach for. | P2 | S–M | Macros live in a panel only. Keep it per person, with the sheet's actions as a quick fill. |
| **No pop-out windows.** A GM with two monitors cannot put the sheet, chat or combat order on the other screen. | P3 | M | No `window.open` at the table. A second window would need its own table connection or a `BroadcastChannel` to the first. Check what Electron allows first. |
| **No sound board for one-off effects**, no fades, and the jukebox forgets what played when the server restarts. | P2 | S–M | Section 3.8. |

### 9.2 Rules and space (still open from section 3)
- **Height plays no part** in distance, reach, areas, sight or opportunity attacks (3.2). With flying creatures common, this is the most visible rules gap left. P1.
- **No cover and no range checks** (3.2), though the server knows the walls.
- **Spell areas cannot be attached to a token**, so auras that move with their caster (Spirit Guardians, a paladin's aura) are not possible, and a token has one aura, seen by everyone (3.1, 3.9).
- **Areas are three separate systems**: triggers (circles only), difficult terrain (drawings) and fog clouds. Foundry merged these into "Regions": one polygon carrying any number of behaviours (enter, leave, start of turn; teleport, damage, difficult terrain, sound, no weather). That is the cleanest route to the trigger gaps in 3.8, and keeps the decision against arbitrary scripts. P2, L.
- **Walls cannot be split, joined or changed in bulk**; lights cannot be switched by a door, a trigger or the hour (3.3).
- **Combat**: no dragging to reorder, no Ready action, no surprise round, no turn timer, no recharge rolls at the start of a round (3.5).
- **Players cannot make tokens for their own summons and familiars** unless they may make any token (3.7).

### 9.3 Roles and platform (still open, and one new)
- **No observer or stream view with fog** (3.7). Spectators see the whole map.
- **Nothing is queued while offline** (3.10).
- **No load test** with a full table, and sight is worked out without a worker (3.3, 3.10).
- **No accessibility pass at the table** (new): no screen reader support for the canvas and the combat order, moving weather and condition effects on the map ignore `prefers-reduced-motion` (the dice, the ambience and the turn notice follow it, `web/src/tabletop/` does not), and no larger text for name plates and chat. P2, M.

### 9.4 What could make it special
No other tabletop is also the campaign's wiki, calendar and world map. The ideas below build on that rather than on catching up with Foundry. Each is a proposal, not a decision.

1. **Fog of war for the wiki.** When something of a page's is revealed at the table (a pin, a linked token, a handout, a scene), players get a reader's view of that page in their notebook, marked "discovered in session 12". The wiki fills in as the party explores. It rests on the access rules and secret boxes that exist (`pageAccess.ts`, `readerView`); a GM switch per world, and a review list of what would be revealed, keep it safe.
2. **A world that remembers.** What happens at the table is written back: NPC tokens the party met get a "met" relation, handed-out loot goes onto sheets, rests and travel move the world clock, visited places are marked on the world map, and the recap becomes the session page, with crits and knock-outs from the replay as highlights.
3. **Room-aware dungeons.** The generator knows every room's number and role. Make that a room key in play: click a room for its read-aloud box and GM notes, reveal its fog in one click, attach triggers to the room ("on entering room 4: read the text, start the ambush"), and write the key into the dungeon's own page. Only Chronicle has a generator this close to its tabletop.
4. **A cue sheet for the session.** Like lighting cues in a theatre: the GM lines up beats in advance (this scene, this track, this handout, these hidden tokens appear) and steps through them with one key. It joins the jukebox, scenes, handouts and staging into one way to run the night.
5. **A mode for tables that meet in person.** A TV, or a screen laid flat, shows the party's shared view with no controls; each player's phone (which already has its own layout) is their private screen for the sheet, whispers and secret handouts. Other tabletops handle this badly, and many groups play this way. Needs the observer view with fog from 9.3.
6. **The NPC when the GM speaks as them.** `/as Mayor` shows the mayor's portrait large to the players and brings up the voice, manner and secrets from the mayor's page on the GM's side.
7. **Travel on the world map.** A party token on the world map moves at the calendar's travel pace; random encounters roll from the region's roll table and open as a scene.
8. **Battle reports.** A fight from the replay exported as a short animation, or as a page with its key moments, for the wiki or the group's chat.
9. **The map in words.** The server knows the rooms, the walls and what each player sees, so it can describe the scene ("Room 4, a library. Goblin 2 is 15 ft to the north-east, behind a table."). It serves blind players, theatre-of-the-mind play and phones. No tabletop does this.
10. **Turns between sessions.** Play by post: combat turns and downtime actions over days, with a notice when it is your turn. The table already stays open between sessions.

### 9.5 Suggested order
1. Sliding tokens, floating numbers, the hover card and a mark at 0 hit points. Small each; together they change how play feels more than anything else here.
2. Fog by brush and polygon, and "reveal room" (the first step of 9.4 item 3).
3. Height in distance and sight; auras that follow their token.
4. Regions in place of the three kinds of area.
5. Scene navigator with pictures and preloading; Library creatures dropped on the map.
6. The first two differentiators: the wiki that fills in from the table (9.4 item 1) and the room key (9.4 item 3).
