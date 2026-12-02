// node scripts/smoke-tables.mjs http://localhost:3222 gm testpass123
// More than one table in a world: each has its own scenes, chat, combat and settings; the world's things are shared.
import { WebSocket } from 'ws'

const [base = 'http://localhost:3000', user = 'gm', pass] = process.argv.slice(2)
let failed = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(method, url, body, cookie = '') {
  const r = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, data: await r.json().catch(() => null), set: r.headers.get('set-cookie') }
}
const login = async (u, p) => (await call('POST', '/api/auth/login', { username: u, password: p })).set?.split(';')[0]

function open(cookie, ws, table) {
  return new Promise((resolve, reject) => {
    const sock = new WebSocket(`${base.replace('http', 'ws')}/api/table/${ws}${table ? `?table=${table}` : ''}`, { headers: { cookie, origin: base } })
    const c = {
      sock, msgs: [], closed: null,
      send: (m) => sock.send(JSON.stringify(m)),
      async until(pred, ms = 1500) {
        const end = Date.now() + ms
        while (Date.now() < end) { const m = c.msgs.find(pred); if (m) return m; await sleep(15) }
        return null
      },
      mark: () => c.msgs.length,
      since: (n, pred) => c.msgs.slice(n).filter(pred),
    }
    sock.on('message', (raw) => c.msgs.push(JSON.parse(raw.toString())))
    sock.on('close', (code) => { c.closed = code })
    sock.on('open', () => resolve(c))
    sock.on('error', (e) => reject(e))
    sock.on('unexpected-response', (_req, res) => reject(Object.assign(new Error('refused'), { status: res.statusCode })))
  })
}
const refusedWith = async (cookie, ws, table) => { try { const c = await open(cookie, ws, table); c.sock.close(); return 101 } catch (e) { return e.status } }

const suffix = Math.floor(Math.random() * 1e6)
const gmCookie = await login(user, pass)
const ws = (await call('POST', '/api/workspaces', { name: 'tables-test-' + suffix }, gmCookie)).data.id
const ws2 = (await call('POST', '/api/workspaces', { name: 'tables-other-' + suffix }, gmCookie)).data.id
const mkUser = async (name, role, worlds) => {
  const r = await call('POST', '/api/users', { username: `${name}${suffix}`, password: 'password123', role, worldIds: worlds }, gmCookie)
  return { id: r.data.id, cookie: await login(`${name}${suffix}`, 'password123') }
}
const alice = await mkUser('talice', 'editor', [ws])
const bob = await mkUser('tbob', 'editor', [ws])

// ---------- the list ----------
let list = await call('GET', `/api/workspaces/${ws}/tables`, null, alice.cookie)
check('a world starts with its own table only', list.status === 200 && list.data.length === 1 && list.data[0].id === null)
check('a player cannot add a table', (await call('POST', `/api/workspaces/${ws}/tables`, { name: 'Mine' }, alice.cookie)).status === 403)
check('a table needs a name', (await call('POST', `/api/workspaces/${ws}/tables`, { name: ' ' }, gmCookie)).status === 400)
const side = (await call('POST', `/api/workspaces/${ws}/tables`, { name: 'Thursday group' }, gmCookie)).data
check('the GM adds a table', !!side?.id && side.name === 'Thursday group')
const other = (await call('POST', `/api/workspaces/${ws2}/tables`, { name: 'Elsewhere' }, gmCookie)).data
list = await call('GET', `/api/workspaces/${ws}/tables`, null, alice.cookie)
check('everyone in the world sees both tables', list.data.map((t) => t.name).join() === 'Main table,Thursday group')

check('a table that does not exist cannot be opened', (await refusedWith(gmCookie, ws, 'nope')) === 404)
check('a table of another world cannot be opened from this one', (await refusedWith(gmCookie, ws, other.id)) === 404)
check('a player cannot rename a table', (await call('PATCH', `/api/tables/${side.id}`, { name: 'x' }, alice.cookie)).status === 403)

// ---------- scenes are each table's own ----------
const gmMain = await open(gmCookie, ws)
const gmSide = await open(gmCookie, ws, side.id)
await gmMain.until((m) => m.t === 'snapshot'); await gmSide.until((m) => m.t === 'snapshot')
gmMain.send({ t: 'scene.create', name: 'Hall' })
const hall = (await gmMain.until((m) => m.t === 'scene'))?.scene
gmSide.send({ t: 'scene.create', name: 'Cave' })
const cave = (await gmSide.until((m) => m.t === 'scene'))?.scene
await sleep(150)
check('a scene made at one table is not shown at the other', !gmMain.msgs.some((m) => m.t === 'scene' && m.scene.id === cave?.id) && !gmSide.msgs.some((m) => m.t === 'scene' && m.scene.id === hall?.id))

const pMain = await open(alice.cookie, ws)
const pSide = await open(bob.cookie, ws, side.id)
const sm = await pMain.until((m) => m.t === 'snapshot'), ss = await pSide.until((m) => m.t === 'snapshot')
check('a player at the main table follows its scene', sm?.sceneId === hall?.id && sm.scenes.map((s) => s.name).join() === 'Hall')
check('a player at the added table follows its own', ss?.sceneId === cave?.id && ss.scenes.map((s) => s.name).join() === 'Cave')

gmMain.send({ t: 'view', sceneId: cave.id, op: 'v' })
check('the GM cannot look at a scene of another table from this one', !!(await gmMain.until((m) => m.t === 'nack' && m.op === 'v')))

gmSide.send({ t: 'token.add', sceneId: cave.id, token: { name: 'Bat', x: 70, y: 70 } })
const bat = (await gmSide.until((m) => m.t === 'token' && m.token.name === 'Bat'))?.token
check('a token goes on the added table\'s scene', !!bat && !gmMain.msgs.some((m) => m.t === 'token' && m.token.name === 'Bat'))
gmMain.send({ t: 'token.update', id: bat.id, patch: { name: 'Hacked' }, op: 'tu' })
check('a token of another table cannot be changed from this one', !!(await gmMain.until((m) => m.t === 'nack' && m.op === 'tu')))

// ---------- chat, combat and settings are each table's own ----------
const nMain = pMain.mark()
pSide.send({ t: 'chat', text: 'Hello from Thursday' })
check('chat at one table is heard there', !!(await pSide.until((m) => m.t === 'chat.msg' && m.msg.parts.some((p) => p.text?.includes('Thursday')))))
await sleep(150)
check('and not at the other', !pMain.since(nMain, (m) => m.t === 'chat.msg').length)
const again = await open(alice.cookie, ws)
const againSnap = await again.until((m) => m.t === 'snapshot')
check('the main table\'s chat history does not hold it', !againSnap.chat.some((m) => m.parts.some((p) => p.text?.includes('Thursday'))))
again.sock.close()

gmSide.send({ t: 'combat.add', tokenIds: [bat.id] })
gmSide.send({ t: 'combat.control', action: 'start' })
const sideCombat = await gmSide.until((m) => m.t === 'combat' && m.combat.list.some((x) => x.tokenId === bat.id))
await sleep(150)
check('a fight at one table does not start one at the other', !!sideCombat && !gmMain.msgs.some((m) => m.t === 'combat' && (m.combat.active || m.combat.list.length)))

gmSide.send({ t: 'settings.set', patch: { playersDraw: false } })
await gmSide.until((m) => m.t === 'settings')
const fresh = await open(gmCookie, ws)
const freshSnap = await fresh.until((m) => m.t === 'snapshot')
check('settings are each table\'s own', freshSnap?.settings.playersDraw !== false)
fresh.sock.close()

// ---------- the world's things are shared ----------
const nSide = pSide.mark()
gmMain.send({ t: 'handout.save', title: 'The map', text: 'Old and torn', image: '' })
check('a handout made at one table reaches the GM at the other', !!(await gmSide.until((m) => m.t === 'handouts' && m.handouts.some((h) => h.title === 'The map'))))
await sleep(100)
check('a player at the other table is not shown what was not revealed', !pSide.since(nSide, (m) => m.t === 'handouts' && m.handouts.length).length)

// ---------- replay and the admin's view ----------
const replay = await call('GET', `/api/workspaces/${ws}/replay?table=${side.id}`, null, gmCookie)
check('the replay of the added table has its scene and its moves', replay.status === 200 && replay.data.scenes.map((s) => s.name).join() === 'Cave' && replay.data.events.some((e) => e.name === 'Bat'))
const replayMain = await call('GET', `/api/workspaces/${ws}/replay`, null, gmCookie)
check('the main table\'s replay leaves them out', !replayMain.data.events.some((e) => e.name === 'Bat') && replayMain.data.scenes.map((s) => s.name).join() === 'Hall')
const recap = await call('GET', `/api/workspaces/${ws}/recap?table=${side.id}`, null, gmCookie)
check('the recap of a table is its own chat', recap.data.lines.some((l) => l.includes('Thursday')))
list = await call('GET', `/api/workspaces/${ws}/tables`, null, gmCookie)
check('the list says who sits at each table and how many scenes it has', list.data.find((t) => t.id === side.id)?.online.includes(`tbob${suffix}`) && list.data.find((t) => t.id === side.id)?.scenes === 1)

// ---------- rename and remove ----------
const nm = pMain.mark()
check('the GM renames the table', (await call('PATCH', `/api/tables/${side.id}`, { name: 'Friday group' }, gmCookie)).status === 200)
check('everyone in the world is told the tables changed', !!(await pMain.until((m, i) => m.t === 'tables' && pMain.msgs.indexOf(m) >= nm)))
check('the GM removes the table', (await call('DELETE', `/api/tables/${side.id}`, null, gmCookie)).status === 200)
await sleep(200)
check('the people at it are sent away', pSide.closed === 4004 && gmSide.closed === 4004)
check('its scenes go with it', (await call('GET', `/api/workspaces/${ws}/replay?table=${side.id}`, null, gmCookie)).data.scenes.length === 0)
list = await call('GET', `/api/workspaces/${ws}/tables`, null, gmCookie)
check('the world is back to its own table', list.data.length === 1)
check('the main table carries on', !pMain.closed && !gmMain.closed)

for (const c of [gmMain, pMain]) c.sock.close()
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
