// node scripts/smoke-access.mjs http://localhost:3222 gm testpass123
// Who sees what: GMs of a world, access rules on pages and folders, and secret boxes kept from players everywhere a page
// shows up (the page, the bootstrap, links, todos, history, live editing, the live stream).
import { WebSocket } from 'ws'

const [base = 'http://localhost:3000', user = 'gm', pass] = process.argv.slice(2)
let failed = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(method, url, body, cookie = '') {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, data: await r.json().catch(() => null), set: r.headers.get('set-cookie') }
}
const login = async (u, p) => (await call('POST', '/api/auth/login', { username: u, password: p })).set?.split(';')[0]

/** Opens the live document of a page; resolves with how the server answered. */
function collab(cookie, pageId) {
  return new Promise((resolve) => {
    const sock = new WebSocket(`${base.replace('http', 'ws')}/api/collab/${pageId}`, { headers: { cookie, origin: base } })
    let opened = false
    sock.on('open', () => { opened = true; setTimeout(() => { resolve({ open: sock.readyState === WebSocket.OPEN, sock }) }, 300) })
    sock.on('close', (code) => { if (!opened) return; resolve({ open: false, code, sock }) })
    sock.on('unexpected-response', (_q, res) => resolve({ open: false, status: res.statusCode, sock }))
    sock.on('error', () => {})
  })
}

const suffix = Math.floor(Math.random() * 1e6)
const gmCookie = await login(user, pass)
const ws = (await call('POST', '/api/workspaces', { name: 'access-test-' + suffix }, gmCookie)).data.id
const mk = async (name, role) => {
  const r = await call('POST', '/api/users', { username: `${name}${suffix}`, password: 'password123', role, worldIds: [ws] }, gmCookie)
  return { id: r.data.id, cookie: await login(`${name}${suffix}`, 'password123') }
}
const alice = await mk('alice', 'editor')
const bob = await mk('bob', 'editor')
const cora = await mk('cora', 'editor')
const vera = await mk('vera', 'viewer')

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const secret = (text, reveal) => ({ type: 'callout', attrs: { kind: 'secret', ...(reveal ? { reveal } : {}) }, content: [para(text)] })
const page = async (title, content, extra = {}) => (await call('POST', `/api/workspaces/${ws}/pages`, { title, ...(content ? { content: { type: 'doc', content } } : {}), ...extra }, gmCookie)).data

// ---------- roles ----------
check('a GM can make a member a GM', (await call('PUT', `/api/workspaces/${ws}/members/${cora.id}`, { role: 'gm' }, gmCookie)).status === 200)
const members = (await call('GET', `/api/workspaces/${ws}/members`, null, gmCookie)).data
check('the member list shows the GM role', members.some((m) => m.id === cora.id && m.role === 'gm'))
check('an editor can not change roles', (await call('PUT', `/api/workspaces/${ws}/members/${bob.id}`, { role: 'gm' }, alice.cookie)).status === 403)
check('a read-only account can not become a GM', (await call('PUT', `/api/workspaces/${ws}/members/${vera.id}`, { role: 'gm' }, gmCookie)).status === 400)
const worlds = (await call('GET', '/api/workspaces', null, cora.cookie)).data
check('the GM sees their role in the world list', worlds.find((w) => w.id === ws)?.role === 'gm')

// ---------- secrets ----------
const lairLink = { type: 'paragraph', content: [{ type: 'wikilink', attrs: { name: 'Lair' } }] }
const plot = await page('Plot', [para('The duke is kind.'), { type: 'callout', attrs: { kind: 'secret' }, content: [para('The duke is the villain.'), lairLink] }, para('Everyone likes him.')])
const forAlice = await page('Letter', [para('A letter.'), secret('Alice may read this.', [alice.id])])
const pAlice = (await call('GET', `/api/pages/${plot.id}`, null, alice.cookie)).data
const txt = (d) => JSON.stringify(d)
check('a player gets the page without its secret', !txt(pAlice.content).includes('villain') && txt(pAlice.content).includes('Everyone likes him') && pAlice.secretsHidden === true)
const pCora = (await call('GET', `/api/pages/${plot.id}`, null, cora.cookie)).data
check('a GM of the world reads the secret', txt(pCora.content).includes('villain') && !pCora.secretsHidden)
check('a secret can name a player who may read it', txt((await call('GET', `/api/pages/${forAlice.id}`, null, alice.cookie)).data.content).includes('Alice may read'))
check('and stays closed to the others', !txt((await call('GET', `/api/pages/${forAlice.id}`, null, bob.cookie)).data.content).includes('Alice may read'))
const bootAlice = (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, alice.cookie)).data
check('the search text in the bootstrap leaves the secret out', !bootAlice.pages.find((p) => p.id === plot.id).text.includes('villain'))
check('the bootstrap says what the person is in the world', bootAlice.role === 'editor' && (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, cora.cookie)).data.role === 'gm')
check('a link that only sits in a secret is left out', !bootAlice.links.some((l) => l.sourceId === plot.id && l.targetName === 'Lair'))
check('the GM sees that link', (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, gmCookie)).data.links.some((l) => l.sourceId === plot.id && l.targetName === 'Lair'))
check('a player can not change the text of a page with secrets', (await call('PATCH', `/api/pages/${plot.id}`, { content: { type: 'doc', content: [para('gone')] } }, alice.cookie)).status === 403)
check('but can still change its title', (await call('PATCH', `/api/pages/${plot.id}`, { title: 'The plot' }, alice.cookie)).status === 200)
const versions = (await call('GET', `/api/pages/${plot.id}/versions`, null, alice.cookie)).data
if (versions.length) {
  const v = (await call('GET', `/api/versions/${versions[versions.length - 1].id}`, null, alice.cookie)).data
  check('older versions leave the secret out too', !txt(v.content).includes('villain'))
}
let live = await collab(alice.cookie, plot.id)
check('a player does not join the live document of a page with a secret kept from them', !live.open)
live.sock.close()
live = await collab(cora.cookie, plot.id)
check('a GM joins it', live.open)
live.sock.close()
check('only a GM can export the world', (await call('GET', `/api/workspaces/${ws}/export`, null, alice.cookie)).status === 403)

// ---------- the world's look and the table's mood ----------
let lk = await call('PATCH', `/api/workspaces/${ws}`, { settings: { look: 'tavern', mood: 'storm' } }, gmCookie)
check('a GM sets the look and the mood of the world', lk.status === 200 && lk.data.settings.look === 'tavern' && lk.data.settings.mood === 'storm', JSON.stringify(lk.data))
check('a player sees them with the world', (await call('GET', '/api/workspaces', null, alice.cookie)).data.find((w) => w.id === ws)?.settings.mood === 'storm')
check('an editor can not change the look', (await call('PATCH', `/api/workspaces/${ws}`, { settings: { look: 'dusk' } }, alice.cookie)).status === 403)
check('an editor can not change the mood', (await call('PATCH', `/api/workspaces/${ws}`, { settings: { mood: null } }, alice.cookie)).status === 403)
check('an unknown mood is refused', (await call('PATCH', `/api/workspaces/${ws}`, { settings: { mood: 'hail' } }, gmCookie)).status === 400)
lk = await call('PATCH', `/api/workspaces/${ws}`, { settings: { look: null, mood: null } }, gmCookie)
check('look and mood can be cleared', lk.status === 200 && lk.data.settings.look === null && lk.data.settings.mood === null, JSON.stringify(lk.data.settings))
check('other settings are left alone', lk.data.settings.newPageTodo === 'Fill me')

// ---------- page rules ----------
const hidden = await page('Lair', [para('Under the castle.')])
check('a GM sets a page to GMs only', (await call('PUT', `/api/pages/${hidden.id}/access`, { rule: { everyone: 'none' } }, gmCookie)).status === 200)
check('an editor can not set rules', (await call('PUT', `/api/pages/${plot.id}/access`, { rule: { everyone: 'none' } }, alice.cookie)).status === 403)
check('a hidden page does not exist for a player', (await call('GET', `/api/pages/${hidden.id}`, null, alice.cookie)).status === 404)
check('nor can they change it', (await call('PATCH', `/api/pages/${hidden.id}`, { title: 'x' }, alice.cookie)).status === 404)
const boot2 = (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, alice.cookie)).data
check('a hidden page is not in the bootstrap', !boot2.pages.some((p) => p.id === hidden.id))
check('the GM sees it with its rule', (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, gmCookie)).data.pages.find((p) => p.id === hidden.id)?.access?.everyone === 'none')
live = await collab(alice.cookie, hidden.id)
check('a player can not open its live document', !live.open)
live.sock.close()

await call('PUT', `/api/pages/${hidden.id}/access`, { rule: { everyone: 'none', people: { [bob.id]: 'view' } } }, gmCookie)
check('a rule can open a page to one person', (await call('GET', `/api/pages/${hidden.id}`, null, bob.cookie)).status === 200)
check('who then only reads it', (await call('PATCH', `/api/pages/${hidden.id}`, { title: 'Bob was here' }, bob.cookie)).status === 403)
check('the others still do not see it', (await call('GET', `/api/pages/${hidden.id}`, null, alice.cookie)).status === 404)
check('the page says how far this person reaches', (await call('GET', `/api/pages/${hidden.id}`, null, bob.cookie)).data.level === 'view')

const open = await page('Notice board', [para('Anyone may write here.')])
await call('PUT', `/api/pages/${open.id}/access`, { rule: { everyone: 'edit' } }, gmCookie)
check('a rule can let a reader write a page', (await call('PATCH', `/api/pages/${open.id}`, { title: 'Notices' }, vera.cookie)).status === 200)
check('but only its text and sheet', (await call('PATCH', `/api/pages/${open.id}`, { tags: ['x'] }, vera.cookie)).status === 403)

// ---------- folder rules ----------
const folder = (await call('POST', `/api/workspaces/${ws}/folders`, { name: 'GM notes' }, gmCookie)).data
await call('PUT', `/api/folders/${folder.id}/access`, { rule: { everyone: 'none' } }, gmCookie)
const inFolder = await page('Next session', [para('Ambush at the bridge.')], { folderId: folder.id })
check('a page in a hidden folder is hidden', (await call('GET', `/api/pages/${inFolder.id}`, null, alice.cookie)).status === 404)
const boot3 = (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, alice.cookie)).data
check('and so is the folder', !boot3.folders.some((f) => f.id === folder.id))
check('a player can not add pages to it', (await call('POST', `/api/workspaces/${ws}/pages`, { title: 'Sneaky', folderId: folder.id }, alice.cookie)).status === 403)
const mine = (await call('POST', `/api/workspaces/${ws}/pages`, { title: 'My notes' }, alice.cookie)).data
check('a player can not move a page somewhere others see it differently', (await call('PATCH', `/api/pages/${mine.id}`, { folderId: folder.id }, alice.cookie)).status === 403)
const own = await page('Open in hidden folder', [para('ok')], { folderId: folder.id })
await call('PUT', `/api/pages/${own.id}/access`, { rule: { everyone: 'view' } }, gmCookie)
check('a page rule beats the folder rule', (await call('GET', `/api/pages/${own.id}`, null, alice.cookie)).status === 200)
check('and then the folder shows, as the way to the page', (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, alice.cookie)).data.folders.some((f) => f.id === folder.id))

// ---------- lists ----------
await page('Todo in secret', [{ type: 'callout', attrs: { kind: 'secret' }, content: [{ type: 'paragraph', content: [{ type: 'todo', attrs: { id: 'td' + suffix, message: 'plant the clue', done: false } }] }] }])
const todos = (await call('GET', `/api/workspaces/${ws}/todos`, null, alice.cookie)).data
check('a todo inside a secret is not listed for players', !todos.some((t) => t.message === 'plant the clue'))
check('nor are todos of hidden pages', !todos.some((t) => t.pageId === inFolder.id))
check('the GM sees it', (await call('GET', `/api/workspaces/${ws}/todos`, null, gmCookie)).data.some((t) => t.message === 'plant the clue'))
check('the trash leaves hidden pages out', (await call('DELETE', `/api/pages/${inFolder.id}`, null, gmCookie)).status === 200 && !(await call('GET', `/api/workspaces/${ws}/trash`, null, alice.cookie)).data.some((p) => p.id === inFolder.id))

// ---------- map markers and timeline events kept on their own ----------
await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: 'editor', set: { events: true } }, gmCookie)
const ev = (await call('POST', `/api/workspaces/${ws}/events`, { title: 'The duke poisons the king', tStart: 10 }, gmCookie)).data
check('an editor can not hide an event', (await call('PUT', `/api/events/${ev.id}/access`, { rule: { everyone: 'none' } }, alice.cookie)).status === 403)
check('a GM hides an event from players', (await call('PUT', `/api/events/${ev.id}/access`, { rule: { everyone: 'none', people: { [bob.id]: 'view' } } }, gmCookie)).status === 200)
const evFor = async (c) => (await call('GET', `/api/workspaces/${ws}/events`, null, c)).data.some((e) => e.id === ev.id)
check('the hidden event is not listed for a player', !(await evFor(alice.cookie)))
check('it is listed for the player it is shown to', await evFor(bob.cookie))
check('and for the GM, with its rule', (await call('GET', `/api/workspaces/${ws}/events`, null, gmCookie)).data.find((e) => e.id === ev.id)?.access?.everyone === 'none')
check('a player who does not see it can not change it', (await call('PATCH', `/api/events/${ev.id}`, { title: 'x' }, alice.cookie)).status === 404)
check('nor delete it', (await call('DELETE', `/api/events/${ev.id}`, null, alice.cookie)).status === 404)

const png1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const form = new FormData()
form.append('name', 'Realm')
form.append('file', new Blob([png1], { type: 'image/png' }), 'realm.png')
const map = await (await fetch(`${base}/api/workspaces/${ws}/maps`, { method: 'POST', headers: { cookie: gmCookie }, body: form })).json()
const marker = (await call('POST', `/api/maps/${map.id}/items`, { kind: 'point', title: 'Hidden cave', geometry: [0, 0], pageId: plot.id }, gmCookie)).data
const town = (await call('POST', `/api/maps/${map.id}/items`, { kind: 'point', title: 'Town', geometry: [1, 1] }, gmCookie)).data
check('a GM hides a marker from one player', (await call('PUT', `/api/items/${marker.id}/access`, { rule: { people: { [alice.id]: 'none' } } }, gmCookie)).status === 200)
const itemsFor = async (c) => (await call('GET', `/api/maps/${map.id}`, null, c)).data.items.map((i) => i.id)
check('the marker is not on the map for that player', !(await itemsFor(alice.cookie)).includes(marker.id) && (await itemsFor(alice.cookie)).includes(town.id))
check('it is for another player', (await itemsFor(bob.cookie)).includes(marker.id))
check('nor where its page is pinned', !(await call('GET', `/api/pages/${plot.id}/pins`, null, alice.cookie)).data.some((p) => p.id === marker.id))
check('a player who does not see it can not move it', (await call('PATCH', `/api/items/${marker.id}`, { geometry: [5, 5] }, alice.cookie)).status === 404)
check('a rule on a marker can not give the right to change', (await call('PUT', `/api/items/${town.id}/access`, { rule: { everyone: 'edit' } }, gmCookie)).status === 200 && (await call('GET', `/api/maps/${map.id}`, null, gmCookie)).data.items.find((i) => i.id === town.id).access === null)

await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: 'editor', set: { events: null } }, gmCookie)

// ---------- a player's own pages, characters and quick notes ----------
const sees = async (c, id) => (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, c)).data.pages.some((p) => p.id === id)
const veraNote = await call('POST', `/api/workspaces/${ws}/pages`, { title: 'Vera notes', props: { players: [alice.id] } }, vera.cookie)
check('a read-only player makes a page of their own', veraNote.status === 200)
const vnote = veraNote.data.id
check('it is theirs, private at first', (await sees(vera.cookie, vnote)) && !(await sees(alice.cookie, vnote)) && (await sees(gmCookie, vnote)))
check('it is marked as theirs', (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, vera.cookie)).data.pages.find((p) => p.id === vnote)?.mine === true)
check('they can not say who plays a page', !JSON.stringify((await call('GET', `/api/pages/${vnote}`, null, gmCookie)).data.props ?? {}).includes(alice.id))
check('they change it in full', (await call('PATCH', `/api/pages/${vnote}`, { title: 'Vera plans', tags: ['plans'] }, vera.cookie)).status === 200)
check('but do not move it', (await call('PATCH', `/api/pages/${vnote}`, { folderId: null }, vera.cookie)).status === 403)
const vchar = (await call('POST', `/api/workspaces/${ws}/pages`, { title: 'Vera the bold', props: { type: 'pc', players: [alice.id] } }, vera.cookie)).data
check('their own character is played by them alone', JSON.stringify((await call('GET', `/api/pages/${vchar.id}`, null, gmCookie)).data.props.players) === JSON.stringify([vera.id]))
check('nor can they change who plays it', (await call('PATCH', `/api/pages/${vchar.id}`, { propsPatch: { players: [alice.id] } }, vera.cookie)).status === 403)
check('another player can not open it', (await call('GET', `/api/pages/${vchar.id}`, null, alice.cookie)).status === 404)
check('they share their note', (await call('PUT', `/api/pages/${vnote}/access`, { rule: { everyone: 'view' } }, vera.cookie)).status === 200 && (await sees(alice.cookie, vnote)))
check('a player who reads it can not change it', (await call('PATCH', `/api/pages/${vnote}`, { title: 'x' }, alice.cookie)).status === 403)
check('nor set who sees it', (await call('PUT', `/api/pages/${vnote}/access`, { rule: null }, alice.cookie)).status === 403)
check('a read-only player can not set who sees a page of the GM', (await call('PUT', `/api/pages/${plot.id}/access`, { rule: null }, vera.cookie)).status !== 200)
check('nor delete it', (await call('DELETE', `/api/pages/${plot.id}`, null, vera.cookie)).status !== 200)
check('they can not put a page in a folder they only read', (await call('POST', `/api/workspaces/${ws}/pages`, { title: 'x', folderId: (await call('POST', `/api/workspaces/${ws}/folders`, { name: 'GM stuff' }, gmCookie)).data.id }, vera.cookie)).status === 403)
check('they delete their own page', (await call('DELETE', `/api/pages/${vnote}`, null, vera.cookie)).status === 200)
check('and see it in the trash as theirs', (await call('GET', `/api/workspaces/${ws}/trash`, null, vera.cookie)).data.find((p) => p.id === vnote)?.mine === true)
check('and bring it back', (await call('POST', `/api/pages/${vnote}/restore`, null, vera.cookie)).status === 200)
const qn = await call('POST', `/api/workspaces/${ws}/zettels`, { body: 'Vera thinks', tags: [] }, vera.cookie)
check('a read-only player keeps quick notes', qn.status === 200)
const notesOf = async (c) => (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, c)).data.zettels.map((z) => z.body)
check('a quick note is for its writer alone', (await notesOf(vera.cookie)).includes('Vera thinks') && !(await notesOf(alice.cookie)).includes('Vera thinks') && !(await notesOf(gmCookie)).includes('Vera thinks'))
const zid = qn.data.id
check('nobody else changes or deletes it', (await call('PATCH', `/api/zettels/${zid}`, { processed: true }, alice.cookie)).status === 404 && (await call('DELETE', `/api/zettels/${zid}`, null, gmCookie)).status === 404)

// ---------- players see only what is shared with them ----------
const openLore = await page('Open lore', [para('Everyone knows.')])
check('by default a player reads a page without a rule', await sees(alice.cookie, openLore.id))
check('only a GM turns it on', (await call('PATCH', `/api/workspaces/${ws}`, { settings: { sharedOnly: true } }, alice.cookie)).status === 403)
check('a GM turns it on', (await call('PATCH', `/api/workspaces/${ws}`, { settings: { sharedOnly: true } }, gmCookie)).status === 200)
check('then a page without a rule is hidden from players', !(await sees(alice.cookie, openLore.id)) && (await call('GET', `/api/pages/${openLore.id}`, null, alice.cookie)).status === 404)
check('a page shared with them still shows', (await sees(vera.cookie, vnote)) && (await sees(alice.cookie, vnote)))
check('their own character still shows', await sees(vera.cookie, vchar.id))
check('GMs still see everything', await sees(cora.cookie, openLore.id))
await call('PATCH', `/api/workspaces/${ws}`, { settings: { sharedOnly: false } }, gmCookie)
check('turned off, players read it again', await sees(alice.cookie, openLore.id))

// ---------- what players may make: permissions per role and per person ----------
const perms = async (c) => (await call('GET', `/api/workspaces/${ws}/bootstrap`, null, c)).data.permissions
check('players who write do not add timeline events by default', (await call('POST', `/api/workspaces/${ws}/events`, { title: 'x', tStart: 1 }, bob.cookie)).status === 403 && (await perms(bob.cookie)).events === false)
check('but make pages', (await perms(bob.cookie)).pages === true)
check('only a GM sees the permissions', (await call('GET', `/api/workspaces/${ws}/permissions`, null, alice.cookie)).status === 403 && (await call('GET', `/api/workspaces/${ws}/permissions`, null, gmCookie)).status === 200)
check('only a GM changes them', (await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: bob.id, set: { events: true } }, alice.cookie)).status === 403)
check('a GM allows one player timeline events', (await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: bob.id, set: { events: true } }, gmCookie)).status === 200)
check('then they add one', (await call('POST', `/api/workspaces/${ws}/events`, { title: 'Bob was here', tStart: 2 }, bob.cookie)).status === 200)
check('another player still can not', (await call('POST', `/api/workspaces/${ws}/events`, { title: 'x', tStart: 1 }, alice.cookie)).status === 403)
check('a GM lets a read-only player add relations', (await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: vera.id, set: { relations: true } }, gmCookie)).status === 200
  && (await call('POST', `/api/workspaces/${ws}/relations`, { sourceId: vchar.id, targetId: vnote, kind: 'ally' }, vera.cookie)).status !== 403)
check('a GM turns off pages for everyone who writes', (await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: 'editor', set: { pages: false } }, gmCookie)).status === 200
  && (await call('POST', `/api/workspaces/${ws}/pages`, { title: 'x' }, alice.cookie)).status === 403)
check('a character is a permission of its own', (await call('POST', `/api/workspaces/${ws}/pages`, { title: 'Alice hero', props: { type: 'pc' } }, alice.cookie)).status === 200)
check('a setting for one person wins over their role', (await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: alice.id, set: { pages: true } }, gmCookie)).status === 200
  && (await call('POST', `/api/workspaces/${ws}/pages`, { title: 'Alice again' }, alice.cookie)).status === 200)
check('null puts it back to the role', (await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: alice.id, set: { pages: null } }, gmCookie)).status === 200 && (await perms(alice.cookie)).pages === false)
await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: 'editor', set: { pages: null } }, gmCookie)
check('an unknown permission is refused', (await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: 'editor', set: { everything: true } }, gmCookie)).status === 400)
check('GMs are not limited', (await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: cora.id, set: { pages: false } }, gmCookie)).status === 404)
check('a player can not share a page they only read, whatever they may make', (await call('POST', `/api/pages/${vnote}/share`, null, alice.cookie)).status === 403)
check('quick notes can be turned off', (await call('PUT', `/api/workspaces/${ws}/permissions`, { subject: vera.id, set: { quicknotes: false } }, gmCookie)).status === 200
  && (await call('POST', `/api/workspaces/${ws}/zettels`, { body: 'no', tags: [] }, vera.cookie)).status === 403)

await call('DELETE', `/api/workspaces/${ws}`, null, gmCookie)
await sleep(100)
console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
