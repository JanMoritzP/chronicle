import { CircleHelp } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { CHAIN_TAGS } from '../editor/chain'
import { COMMAND_LIST } from '../editor/slash'
import { ACTION_LABELS, DEFAULT_BINDINGS, loadBindings, prettyCombo, type Action } from '../lib/keys'

interface Section { id: string; title: string; text: string; body: () => ReactNode }

const K = ({ children }: { children: ReactNode }) => <span className="kbd">{children}</span>
const Code = ({ children }: { children: ReactNode }) => <code className="man-code">{children}</code>

function Example({ code, result }: { code: string; result: string }) {
  return (
    <div className="man-example">
      <Code>{code}</Code>
      <span className="muted">{result}</span>
    </div>
  )
}

function Shortcuts() {
  const bindings = useMemo(() => loadBindings(), [])
  const rows = (Object.keys(ACTION_LABELS) as Action[]).map((a) => ({ a, keys: bindings[a] ?? DEFAULT_BINDINGS[a] }))
  return (
    <table className="man-table">
      <tbody>
        {rows.map(({ a, keys }) => (
          <tr key={a}>
            <td>{ACTION_LABELS[a]}</td>
            <td>{keys.map((k) => <K key={k}>{prettyCombo(k)}</K>)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const SECTIONS: Section[] = [
  {
    id: 'start', title: 'Getting started', text: 'world page folder tag sidebar tabs split',
    body: () => (
      <>
        <p>Chronicle is a notebook for your campaign. Everything lives in a <b>world</b>: pages, folders, maps, templates and the timeline. You can keep several worlds and switch between them in the sidebar world menu or in Settings, Worlds, or with <Code>/switch</Code> in quick search (<K>Ctrl + K</K>).</p>
        <ul>
          <li>A <b>page</b> holds text. Give it a title, an icon, aliases (other names it goes by) and tags.</li>
          <li>Put pages into <b>folders</b> by dragging them in the sidebar. Tags can be nested, as in <Code>npc/villain</Code>.</li>
          <li>Open a page in a second tab, or beside the first with the split view button on the page.</li>
          <li>Every edit is kept. The clock button on a page opens its version history, and any earlier version can be restored.</li>
          <li>Deleted pages go to the trash first.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'writing', title: 'Writing and linking', text: 'wikilink link backlink mention embed heading list table image dice roll markdown paste find replace underline names session note zen typewriter focus',
    body: () => (
      <>
        <p>Format text with the usual keys, such as <K>Ctrl + B</K> for bold and <K>Ctrl + I</K> for italic. Paste or drop an image into a page to add it.</p>
        <p>Type <Code>{'{{'}</Code> to link to another page. The menu finds pages by title or alias, and after a <Code>#</Code> it finds a section of that page.</p>
        <Example code="{{Mira Vale}}" result="Links to the page Mira Vale. Renaming the page never breaks the link." />
        <Example code="{{Mira Vale|the captain}}" result="Shows “the captain” and links to Mira Vale." />
        <Example code="{{Mira Vale#Secrets}}" result="Links to the Secrets section of that page." />
        <p>Hover over a link to preview the page. At the bottom of a page you find its backlinks, and names that appear in the text without a link yet.</p>
        <p>Use <b>Embed page</b> from the slash menu to show another page, or one of its sections, inside this one.</p>
        <p>Names of other pages written without a link get a faint underline. Click one to link it, or every mention of it. <b>Link page names</b> in the page menu links them all at once. The first letter has to be written as in the name, so “the market” is not the page Market. A box under Writing in Appearance turns the underline off.</p>
        <p>Double square brackets are for dice, as in the chat. In a page they become a button that rolls:</p>
        <Example code="[[2d6+3]]" result="A dice chip. Click it to roll and see the total." />
        <Example code="[[1d20+5 Stealth]]" result="The same, with a name in front." />
        <p>Paste Markdown from another app and it arrives formatted: headings, lists, bold, links, quotes and <Code>{'> [!warning]'}</Code> boxes, with <Code>[[Page]]</Code> as a link and <Code>[[1d20]]</Code> as a dice chip.</p>
        <p><K>Ctrl + F</K> in a page finds text in it. <K>Enter</K> and <K>Shift + Enter</K> go through the matches, <b>Aa</b> matches capitals, and the arrows button shows replace, for one match or all of them.</p>
        <p>During play, <K>Alt + S</K> adds a note with the time to the end of the newest session's page, without leaving the page you are on. Pick another page in the note if you like.</p>
        <p>Zen mode (<K>Alt + Z</K>) hides everything but the page. In its bar, <b>Typewriter</b> keeps the line you write in the middle of the screen and <b>Focus</b> fades the other paragraphs.</p>
      </>
    ),
  },
  {
    id: 'layout', title: 'Pictures and layout', text: 'image picture float wrap flow resize caption side box infobox aside drag move block handle width lightbox big zoom',
    body: () => (
      <>
        <p>Click a picture to change how it sits in the text: on the left or right with the text flowing beside it, centred, or across the full width. <b>S</b>, <b>M</b> and <b>L</b> set its size, or drag its corner. A picture can have a caption. Drop several pictures at once and they land where you let go. Double-click a picture to see it big; where a page is only read, one click is enough.</p>
        <p>To leave room for a picture you do not have yet, use <Code>/placeholder</Code> or write <Code>/image{'{The old mill}'}</Code>: an empty frame that says what it will show. Upload into it later, or let the image administration plugin ask for it.</p>
        <p>A <b>Side box</b> (<Code>/sidebox</Code>) is a box beside the text, like the infobox of a wiki: put a picture, a few facts or a quote in it and the text flows around it. Hover over it to move it to the other side or change its width. A divider (<Code>/divider</Code>) always starts below pictures and boxes.</p>
        <p>Hover left of any block to see its handle. Drag the handle to move the block, or press <b>+</b> to add a block below with the slash menu open. Click the handle for the block menu: turn the block into another kind (text, a heading, a list, a quote, a box, a secret), give it a font of its own, duplicate it, copy a link to a heading, move it to the end of another page, or delete it. <K>Alt + ↑</K> and <K>Alt + ↓</K> move the block the cursor is in, or the list item.</p>
        <p>Select text to format it, make it a heading or link it to a web address. The arrows button at the top of a page switches between normal, wide and full width. Pages with a side column, such as people, are drawn wider.</p>
      </>
    ),
  },
  {
    id: 'slash', title: 'The slash menu', text: 'slash commands menu insert block',
    body: () => (
      <>
        <p>Type <K>/</K> at the start of a line or after a space to open the menu. A bare <K>/</K> lists everything in groups, with the five you used last at the top and the typed shortcut beside an item where there is one (<Code>##</Code> for a heading). Keep typing to narrow it: <Code>/warn</Code> finds the warning box. Use <K>↑</K> <K>↓</K> to move, <K>Enter</K> or <K>Tab</K> to insert and <K>Esc</K> to close.</p>
        <p>Your own templates and stat block forms appear in the same menu, with the templates first.</p>
        <table className="man-table">
          <tbody>
            {COMMAND_LIST.map((c) => (
              <tr key={c.id}><td><Code>/{c.id}</Code></td><td><b>{c.label}</b><div className="muted">{c.sub}</div></td></tr>
            ))}
          </tbody>
        </table>
      </>
    ),
  },
  {
    id: 'chains', title: 'Chains', text: 'chain emmet abbreviation nest repeat h2 ul li',
    body: () => (
      <>
        <p>A chain builds several blocks in one go. It is typed in the slash menu, and the menu says what it will insert before you press Enter. One undo removes the whole chain.</p>
        <table className="man-table">
          <tbody>
            <tr><td><Code>a&gt;b</Code></td><td>b inside a</td></tr>
            <tr><td><Code>a+b</Code></td><td>b after a</td></tr>
            <tr><td><Code>a*3</Code></td><td>a three times</td></tr>
            <tr><td><Code>(a+b)*3</Code></td><td>the pair three times</td></tr>
            <tr><td><Code>a{'{text}'}</Code></td><td>text for a. Text may hold spaces. A missing closing brace at the end is added for you.</td></tr>
            <tr><td><Code>$</Code></td><td>inside text: the number of the repeat. <Code>$$</Code> pads to two digits.</td></tr>
          </tbody>
        </table>
        <p><b>Text goes in braces.</b> To make a heading that says “My heading”, type <Code>/h2{'{My heading}'}</Code>. Writing <Code>/h2&gt;My heading</Code> does not work, because <Code>&gt;</Code> means “put a block called My inside”.</p>
        <Example code="/h2{Plot hooks}+ul>li*3" result="A heading and a bullet list with three items." />
        <Example code="/ul>li{Goblin $}*4" result="A list: Goblin 1, Goblin 2, Goblin 3, Goblin 4." />
        <Example code="/table3x4" result="A table with 3 rows and 4 columns, the first row a header." />
        <Example code="/cols3" result="Three columns side by side." />
        <Example code="/roll20" result="A d20 table with one row per result, ready to fill in." />
        <Example code="/secret>p{The duke knows}" result="A secret box with a line of text." />
        <p>Block names you can chain:</p>
        <table className="man-table">
          <tbody>
            {CHAIN_TAGS.map((t) => <tr key={t.name}><td><Code>{t.name}</Code></td><td>{t.label}</td></tr>)}
          </tbody>
        </table>
        <p>You can also chain the slash name of one of your templates or stat blocks. The commands that open a dialog (<Code>image</Code>, <Code>embed</Code>, <Code>pin</Code>, <Code>teven</Code>, <Code>relation</Code>) may come last: everything before them is inserted, then the dialog opens.</p>
        <p>At most 50 repeats and 300 blocks per chain.</p>
      </>
    ),
  },
  {
    id: 'boxes', title: 'Boxes, sections and columns', text: 'note warning read-aloud secret collapsible fold columns contents',
    body: () => (
      <>
        <ul>
          <li><b>Note, warning, read-aloud</b> boxes highlight a block of text. Click the label of a box to switch its kind.</li>
          <li><b>Secret</b> is for the GMs. Players never see it, in the app or on shared pages. Click “GMs only” on the box to let chosen players read it too.</li>
          <li><b>Collapsible section</b> has a title and can be closed. Readers of a shared page see it closed.</li>
          <li><b>Columns</b> sit side by side, two to four of them, and stack on a narrow screen.</li>
          <li><b>Table of contents</b> links to the headings of the page and keeps itself current.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'special', title: 'Special pages and stat blocks', text: 'person player character pc monster location page type stat block fields portrait',
    body: () => (
      <>
        <p>A <b>special page</b> is a page with fixed fields next to its text, for example a Person with race, class and home, or a Monster with a stat block. Create one from the menu next to “New page”. Chronicle adds a tag to it automatically.</p>
        <p>A <b>Player character</b> is the page for a character someone plays: it offers a character sheet (build one, start blank or import one) and the text below it. <b>Build a character</b> walks through class, species, background, scores and skills, then asks only what your choices need: a fighting style, a domain or patron, a lineage, languages, spells from the class list (when the owner has downloaded the library) and a kit or gold. On the sheet, the boxes for species, background, class, items and the rest suggest entries of the library while you type, so their names link to what they do.</p>
        <p>The 5e sheet is laid out as the printed 5e character sheet, in your theme's colours, so everything is where players know it from paper. <b>Character</b> is page one: abilities down the left with the modifier large and the score in the oval, saves and skills, armor class, initiative, speed, hit points, attacks, equipment and coins, and on the right personality traits, ideals, bonds, flaws and features. <b>Details</b> is page two: age, height and the rest of the looks, appearance with the portrait, backstory, allies with the faction's name and symbol, more features and treasure. <b>Spells</b> is page three: the casting numbers, then a box for each spell level with its slots. <b>Edit sheet</b> opens the fields of every tab.</p>
        <p>The sheet works out what follows from the level and the scores: the to hit and damage of attacks, the uses of class features (circles to spend, back after the right rest), hit points on every level up, Pact Magic slots apart from other slots (back after a short rest) and an armor class that counts equipped items or follows the armor worn. <b>Export as PDF</b> fills in the printable three-page 5e character sheet with all of it, the details, spells, portrait and faction symbol too; the PDF stays fillable, so you can go on writing in it. The blank sheet belongs to its publisher, so the server owner adds it once in Settings, Character sheet PDF. Cast spends a spell slot (it asks which when a higher one would do) and rolls the damage at that level; cantrips grow with the character. Bards, champions, rogues and paladins get their bonuses on checks and saves, the speed counts a monk's or barbarian's extra, and XP says when the next level is reached. The builder also makes characters above level 1, with their spells of every level they can cast. At the table a 2024 weapon's mastery is applied: Graze, Topple, Sap and Slow. Levelling up asks for expertise and for the skill a second class gives; attacks say how many the Attack action makes and offer Rage damage and Sneak Attack as rolls; the builder lets you take a feat or an Epic Boon in place of the scores and choose a warlock's Mystic Arcanum; exhaustion, grappled and restrained slow a token down. Every level brings its class features, with or without the library, and texts such as Sneak Attack's dice follow the level unless you changed them; domain and oath spells are always prepared; a 2024 barbarian picks a skill for Primal Knowledge and rolls initiative with advantage from Feral Instinct. At the table, exhaustion counts up to six levels and the table applies it to attack rolls and saves.</p>
        <p>Design your own kinds under <b>Special pages</b> in the sidebar: pick the fields, where they sit and which tag the pages get. Deleting a kind keeps its pages as plain pages.</p>
        <p>A <b>stat block</b> is a form of stats that shows up in hover previews. Insert one with <Code>/stat</Code>, or design your own form under <b>Stat block forms</b>.</p>
      </>
    ),
  },
  {
    id: 'library', title: 'Library', text: 'open5e spell monster item class condition reference srd',
    body: () => (
      <>
        <p>The library holds the Open5e reference data: creatures, spells, items, classes and more. It is shared by all worlds.</p>
        <ul>
          <li>Open <b>Library</b> in the sidebar to browse and search it.</li>
          <li>Use <b>Add from the library</b> (<K>Alt + L</K>) to make a page from an entry. The page gets the matching special page type.</li>
          <li>The button on a page that turns names of spells, conditions and abilities into links does so through the library.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'templates', title: 'Templates', text: 'template save reuse',
    body: () => (
      <>
        <p>Save a page you reuse as a template from its <b>…</b> menu, or write one under <b>Templates</b>. Then type <Code>/</Code> and its name to insert it at the cursor. Give it a short description: the slash menu shows it.</p>
        <p>The built-in templates <Code>/npc</Code>, <Code>/place</Code>, <Code>/encounter</Code>, <Code>/shop</Code>, <Code>/quest</Code>, <Code>/session</Code> and <Code>/faction</Code> are ready-made starting points, listed under <b>Templates</b> with a button for a new page. Each starts with a side box of quick facts that the text flows around: drag it, put it on the other side, widen it or delete it like any block. <b>Customise</b> copies one into a template of your own, which then replaces it.</p>
        <p>A new special page (person, monster, location…) shows its portrait, fields and stat block as a box in its text in the same way. The box keeps its values in the page's fields, so links and the character builder still see them. Its last button puts it back in the fixed side column; <b>Move into the text</b> there brings it back. Pages made before this keep the fixed column until you move it.</p>
      </>
    ),
  },
  {
    id: 'world', title: 'Maps, timeline and relations', text: 'map pin timeline event calendar relations family tree',
    body: () => (
      <>
        <ul>
          <li><b>Maps.</b> Upload a map image under Maps and zoom into it. Use <Code>/pin</Code> in a page to mark where that page is on a map.</li>
          <li><b>Timeline.</b> Use <Code>/teven</Code> to give a page a date. The timeline lists every event in your calendar.</li>
          <li><b>Relations.</b> Use <Code>/relation</Code> to link a page to a parent, spouse, sibling or any relationship you name. The Relations view draws the family tree.</li>
          <li><b>Sessions.</b> Keep notes per session and see statistics about your campaign.</li>
          <li><b>Travel time.</b> Once a map has a scale, the Measure tool tells how long the way takes: pick how the party travels, on foot, on horseback, by cart, by ship or by airship. A line shows its length and travel time when you select it.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'planning', title: 'Planning the game', text: 'date today world clock next session poll recap previously loose ends quest log generator name npc inn shop loot hook board string mystery what is new changed',
    body: () => (
      <>
        <ul>
          <li><b>Today in the world.</b> On the timeline, “Set today in the world” fixes the in-game date and hour. Move it on from the timeline or from Home: an hour, a long rest, the next morning, a week. The table’s daylight follows the hour, and <Code>/worlddate</Code> writes the date into a page.</li>
          <li><b>The next session.</b> Under Sessions or on Home, “Plan it” sets the date and a line for everyone. Not sure yet? Propose a few dates; everyone answers can come, maybe or can not come, and you pick one.</li>
          <li><b>What carries over.</b> A new session page brings along the open loose ends of the last one (ticked ones stay behind) and what you planned under “Next session”.</li>
          <li><b>Previously on.</b> Home shows the Recap of the last session, to read out at the start.</li>
          <li><b>What changed.</b> Home lists the pages others changed since your last visit, and the sidebar marks them with a dot until you open them.</li>
          <li><b>Quest log.</b> A quest is a special page of the type Quest, with its status, who gave it, where it leads and the reward. The Quest log in the sidebar lists them as rumoured, active, done or failed, and you can change the status there.</li>
          <li><b>Generators.</b> Under Generators in the sidebar: names in several styles, a person met on the road, an inn, a shop, an adventure hook or loot. Copy a result, or make it a page.</li>
          <li><b>Boards.</b> A wall for a mystery or a web of factions: add notes and pages (or drag pages from the sidebar onto it), move them by their top bar, and join two with a string from the link button. Click a string to label or cut it.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'todos', title: 'Todos and the zettelkasten', text: 'todo marker capture zettel inbox idea',
    body: () => (
      <>
        <ul>
          <li><b>Todos.</b> Type <Code>/todo</Code> to leave a marker with a note, for something to fix or fill in later. The Todos view lists every marker in the world until you tick it off.</li>
          <li><b>By when, and by whom.</b> The small calendar on a todo gives it a due date and a person. The Todos view shows what is late, sorts by date and filters to the todos for you.</li>
          <li><b>Quick capture.</b> <K>Alt + C</K> opens a box for a loose idea from anywhere. It lands in the Zettelkasten. Turn it into a page when you are ready, and Chronicle links the two and marks the note as processed.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'comments', title: 'Comments', text: 'comment mention at username person tell ask resolve',
    body: () => (
      <>
        <p>To leave someone a note on a page, type <K>@</K> and pick their name. Write the comment and press <K>Enter</K>. It sits in the text where you left it, and the person finds it under <b>Comments</b> in the sidebar, which shows how many are waiting for them.</p>
        <ul>
          <li>Tick a comment to mark it resolved. It stays in the page, dimmed, until someone deletes it.</li>
          <li>The Comments view lists comments for you, from you or for everyone, and <b>Go to</b> jumps to the spot in the page.</li>
          <li>You can pick anyone who can open the world, yourself included, as a reminder.</li>
          <li>Comments never appear on shared pages and are left out of templates. A Markdown export keeps them as <Code>Comment for @name</Code>.</li>
        </ul>
        <p>Comments are different from todos: a todo is a reminder for whoever opens the page, a comment is addressed to one person.</p>
      </>
    ),
  },
  {
    id: 'look', title: 'Themes and fonts', text: 'theme colour color dark light auto font typeface atmosphere mood world look custom',
    body: () => (
      <>
        <p>Settings, Appearance shows each theme as a small page in its own colours. <b>Auto</b> follows your device: pick one theme for light mode and one for dark mode. <b>New theme</b> makes one of your own from three colours (background, text and accent) and the texture of a built-in theme; it tells you when the text gets too faint to read. Your themes stay on this device.</p>
        <p>Pick a font for the interface and one for the page text, from book faces, fantasy faces, handwriting, clean faces, typewriters and more. Each is shown in itself. They come with the app, so they work offline and look the same for everyone.</p>
        <p>A single block can have a font of its own: click the handle beside it and pick one under <b>Font of this block</b>. Good for a letter in a hand, a secret in an odd face or a sign over a tavern door.</p>
        <p>A GM can give the whole world a look in Settings, Worlds: a built-in theme or the world's own colours, a font for the page text and one for titles. A person who picked their own page text font keeps it. A GM can also lay a mood (storm, night, fire, mist, snow) over the world, or give one page its own mood from its <b>…</b> menu.</p>
      </>
    ),
  },
  {
    id: 'search', title: 'Search and commands', text: 'search ctrl k quick find command palette',
    body: () => (
      <>
        <p><K>Ctrl + K</K> opens quick search. It finds pages by title, alias, section and full text, the words in any order, and notes in the Zettelkasten, timeline events, templates, map markers, handouts and sessions. With nothing typed it shows your favourites.</p>
        <ul>
          <li>Start with <Code>#</Code> to search tags.</li>
          <li>Narrow it down: <Code>type:person</Code>, <Code>in:Saltmarsh</Code> (a folder), <Code>#npc</Code> and <Code>"exact words"</Code>, mixed with other words.</li>
          <li><b>Favourites.</b> The star at the top of a page puts it at the top of the sidebar.</li>
          <li><b>Page lists.</b> <Code>/list</Code> puts a table of every page that fits such a search into a page, and keeps it up to date. Pick the columns, such as type, tags, changed or a field like faction or level, and click a column head to sort.</li>
          <li><b>Tags.</b> On a tag’s page, “Rename or merge” changes it on every page; a name already in use joins the two.</li>
          <li><b>Right-click a page</b> in the sidebar to open it in a new tab or split view, rename, duplicate, move or export it as Markdown. Drag a page onto another to put it in an order of your own; “Sort pages A to Z” on a folder goes back to the alphabet.</li>
          <li>Start with <Code>/</Code> to run a command: open a view, switch world, change theme, log out.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'share', title: 'Sharing and working together', text: 'share public link viewer editor gm player hidden access who can see own notes character shared only private permissions allowed timeline events import obsidian notion logseq ai chatgpt json page file stat block encounter live collaborate export backup',
    body: () => (
      <>
        <ul>
          <li><b>Share a page.</b> Choose “Share publicly…” in the <b>…</b> menu of a page to get a public, read-only link. Links and embeds only reach other pages that are shared as well, and secrets stay closed.</li>
          <li><b>Work together.</b> Several people can edit the same page at the same time and see each other’s cursors. An editor can change a world, a viewer can only read it. Whoever runs the server decides who may open which world.</li>
          <li><b>GMs and players.</b> Settings, People shows who is in the world. A GM sees and changes everything; a player writes or only reads.</li>
          <li><b>Hide a page.</b> A GM clicks the people icon at the top of a page, or right-clicks a folder, and chooses “Who can see this”: everyone, only some players, or GMs only. Pages in a folder follow the folder unless they have a setting of their own.</li>
          <li><b>Show players only what you share.</b> In Settings, Worlds a GM can turn on “Players see only what is shared with them”. Then players see a page only if it was opened to them, they play the character or they made it.</li>
          <li><b>What players may make.</b> A GM opens <b>Permissions</b> in the sidebar: a table of everything players may make (pages, characters, folders, quick notes, timeline events, maps, relations, templates and more), with a default for each role and a box for each player, and a second table of who sees which folder. Players who write may not add timeline events or change the calendar unless you allow it.</li>
          <li><b>Notes and characters of your own.</b> Every player can make notes (New note), a character they play (New character) and quick notes. A new note or character is seen only by its maker and the GMs; its maker can share it in its <b>…</b> menu, “Who can see this…”. Quick notes are always yours alone.</li>
          <li><b>Import.</b> “Import pages…” in the world menu brings in an Obsidian vault, a Notion, Logseq, LegendKeeper, World Anvil or Roam export, or Markdown, HTML and text files, with their links, folders, tags and pictures.</li>
          <li><b>Pages from an AI tool.</b> In the same dialog, “Copy for an AI tool” copies a request with an empty Chronicle page file, the page types of this world and an example. Write what you want at its end (a boss with two henchmen, a village), give it to the AI tool, and paste its answer into the box. Monsters come with stat blocks the table can use, people, places and quests with their fields, and prepared fights appear under Encounters on the table. “Download the template” saves the same file.</li>
          <li><b>Export and backup.</b> A GM can export a whole world as a zip in Settings, and anyone can export one page as Markdown from its <b>…</b> menu. The server keeps daily backups.</li>
          <li><b>Offline.</b> Pages you opened before still open without a connection, and you can keep writing in them. What you write is sent when the connection is back, even after closing the app. If someone restored an older version of the page meanwhile, your offline text is kept as a page of its own, “(written offline)”.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'features', title: 'Turning features on and off', text: 'features turn off on switch hide disable enable simple fewer quest board tabletop dice export offline',
    body: () => (
      <>
        <p>A GM can make a world simpler by turning off what the group does not use. Open Settings, <b>Features</b>: every part of Chronicle that can be switched is listed there by group (pages and editor, play, world, toolkit, tabletop, sharing), with a line on what it covers. Type in the box to find one, or turn a whole group on or off at once.</p>
        <ul>
          <li>Everything is on in a new world. The switches are for the whole world: players and GMs alike.</li>
          <li>A feature that is off is gone from the sidebar, the search and its commands, the slash menu, Home and the menus of pages. Opening it from an old tab says it is turned off for this world.</li>
          <li>Nothing is deleted. Blocks already in pages, such as dice chips, page lists or stat blocks, still show and work; turning the feature on again brings everything back as it was.</li>
          <li>The server refuses changes to a feature that is off, such as a new board, map or timeline event, and downloads such as page and world export.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'keys', title: 'Keyboard shortcuts', text: 'shortcuts keys keyboard bindings',
    body: () => (
      <>
        <p>You can change these in Settings.</p>
        <Shortcuts />
      </>
    ),
  },
]

export function ManualView() {
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const shown = SECTIONS.filter((s) => !needle || `${s.title} ${s.text}`.toLowerCase().includes(needle))
  const jump = (id: string) => document.getElementById(`man-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <div className="view manual">
      <h1 style={{ marginTop: 0 }}><CircleHelp size={26} style={{ verticalAlign: -3 }} /> Manual</h1>
      <p className="muted">What Chronicle can do and how to ask for it. Type <K>/</K> in a page to see every command.</p>
      <input className="input" placeholder="Search the manual, e.g. columns" aria-label="Search the manual" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="man-toc">
        {shown.map((s) => <button key={s.id} className="chip" onClick={() => jump(s.id)}>{s.title}</button>)}
      </div>
      {!shown.length && <p className="muted">Nothing in the manual matches “{q}”.</p>}
      {shown.map((s) => (
        <section key={s.id} id={`man-${s.id}`} className="man-section">
          <h2>{s.title}</h2>
          {s.body()}
        </section>
      ))}
    </div>
  )
}
