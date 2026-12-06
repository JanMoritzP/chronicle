// node scripts/load-table.mjs http://localhost:3222 gm testpass123 [players=8] [seconds=20]
// A full table under load: a GM, several players and spectators on a scene with fog, darkness, lights, walls and many tokens.
// Every player walks their token about a few times a second (faster than anyone plays) while the others watch. It measures
// how long a move takes to come back to the person who made it and to reach the GM, and how many messages each person is sent.
// Use a throwaway server: it makes a world and accounts and removes them again at the end.
import { WebSocket } from 'ws'

const [base = 'http://localhost:3000', user = 'gm', pass, playersArg = '8', secondsArg = '20'] = process.argv.slice(2)
const PLAYERS = Math.max(1, Number(playersArg) || 8)
const SECONDS = Math.max(5, Number(secondsArg) || 20)
const SPECTATORS = 2
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(method, url, body, cookie = '') {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, data: await r.json().catch(() => null), set: r.headers.get('set-cookie') }
}
// signing in is limited to a few times a minute: wait for the limit rather than fail
async function login(u, p) {
  for (let i = 0; i < 10; i++) {
    const r = await call('POST', '/api/auth/login', { username: u, password: p })
    if (r.status !== 429) return r.set?.split(';')[0]
    if (!i) console.log('waiting for the sign-in limit…')
    await sleep(10_000)
  }
  return undefined
}

function open(cookie, ws, onMessage) {
  return new Promise((resolve, reject) => {
    const sock = new WebSocket(`${base.replace('http', 'ws')}/api/table/${ws}`, { headers: { cookie, origin: base } })
    const c = { sock, count: 0, bytes: 0, msgs: [], send: (m) => sock.send(JSON.stringify(m)) }
    sock.on('message', (raw) => { c.count++; c.bytes += raw.length; const m = JSON.parse(raw.toString()); if (c.msgs.length < 200) c.msgs.push(m); onMessage?.(m) })
    sock.on('open', () => resolve(c))
    sock.on('error', reject)
  })
}
const until = async (c, pred, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { const m = c.msgs.find(pred); if (m) return m; await sleep(10) } return null }

const suffix = Math.floor(Math.random() * 1e6)
const gmCookie = await login(user, pass)
if (!gmCookie) { console.error('Could not sign in.'); process.exit(1) }
const ws = (await call('POST', '/api/workspaces', { name: 'load-test-' + suffix }, gmCookie)).data.id
const people = []
for (let i = 0; i < PLAYERS + SPECTATORS; i++) {
  const name = `load${i}x${suffix}`
  const r = await call('POST', '/api/users', { username: name, password: 'password123', role: i < PLAYERS ? 'editor' : 'viewer', worldIds: [ws] }, gmCookie)
  people.push({ id: r.data.id, cookie: await login(name, 'password123'), player: i < PLAYERS })
}

// the GM's view of when each move arrived
const sentAt = new Map()
const gmLag = []
const gm = await open(gmCookie, ws, (m) => {
  if (m.t !== 'token' || !m.token) return
  // each move counts once: a refused move puts the token back where an earlier move took it, which is not that move arriving
  const k = `${m.token.id}:${m.token.x}:${m.token.y}`
  const at = sentAt.get(k)
  if (at) { gmLag.push(performance.now() - at); sentAt.delete(k) }
})
await until(gm, (m) => m.t === 'snapshot')
gm.send({ t: 'scene.create', name: 'Load test', patch: { fog: true, lighting: true, darkness: 0.6, width: 4200, height: 2800 } })
const scene = (await until(gm, (m) => m.t === 'scene')).scene.id
await sleep(200)

// rooms: a grid of walls with a door in each, lights in half of them, and creatures everywhere
const walls = []
for (let x = 700; x < 4200; x += 700) { walls.push({ x1: x, y1: 0, x2: x, y2: 1200 }, { x1: x, y1: 1200, x2: x, y2: 1340, kind: 'door' }, { x1: x, y1: 1340, x2: x, y2: 2800 }) }
for (let y = 1400; y < 2800; y += 1400) walls.push({ x1: 0, y1: y, x2: 4200, y2: y })
gm.send({ t: 'wall.add', sceneId: scene, walls })
for (let i = 0; i < 60; i++) {
  const x = 105 + (i % 15) * 280, y = 105 + Math.floor(i / 15) * 700
  gm.send({ t: 'token.add', sceneId: scene, token: { name: `Creature ${i + 1}`, x, y, data: { hp: { value: 10, max: 10 }, ...(i % 2 ? {} : { light: { bright: 20, dim: 40 } }) } } })
}
const playerTokens = []
for (const [i, p] of people.filter((x) => x.player).entries()) {
  gm.send({ t: 'token.add', sceneId: scene, token: { name: `Hero ${i + 1}`, x: 245 + i * 140, y: 1295, owners: [p.id], data: { vision: { dark: 60 } } } })
}
for (let i = 0; i < PLAYERS; i++) playerTokens.push((await until(gm, (m) => m.t === 'token' && m.token.name === `Hero ${i + 1}`, 5000)).token)
gm.send({ t: 'scene.activate', id: scene })
await sleep(500)

// everyone sits down; a player hears back about their own token: where they moved it, or where it stays when the move was refused
const ownLag = []
let refused = 0
const conns = []
for (const [i, p] of people.entries()) {
  const mine = p.player ? { ...playerTokens[i], last: null } : null
  const c = await open(p.cookie, ws, (m) => {
    if (!mine || m.t !== 'token' || m.token?.id !== mine.id || !mine.last || mine.last.done) return
    mine.last.done = true
    if (m.token.x === mine.last.x && m.token.y === mine.last.y) ownLag.push(performance.now() - mine.last.at)
    else { refused++; mine.x = m.token.x; mine.y = m.token.y }
  })
  conns.push({ c, mine })
}
await sleep(1000)
for (const x of [gm, ...conns.map((y) => y.c)]) { x.count = 0; x.bytes = 0 }

// walking: each player a step every 200 to 400 ms, along the corridor and into the rooms through the doors
console.log(`${PLAYERS} players, ${SPECTATORS} spectators and the GM; 60 creatures, ${walls.length} walls, fog and darkness; ${SECONDS} s of walking`)
const end = Date.now() + SECONDS * 1000
let moves = 0
await Promise.all(conns.filter((x) => x.mine).map(async ({ c, mine }) => {
  while (Date.now() < end) {
    const dx = [70, -70, 0, 0][Math.floor(Math.random() * 4)], dy = dx ? 0 : Math.random() < 0.5 ? 70 : -70
    const x = Math.min(4130, Math.max(35, mine.x + dx)), y = Math.min(2765, Math.max(35, mine.y + dy))
    mine.x = x; mine.y = y
    const at = performance.now()
    sentAt.set(`${mine.id}:${x}:${y}`, at)
    mine.last = { x, y, at, done: false }
    c.send({ t: 'token.move', moves: [{ id: mine.id, x, y }] })
    moves++
    await sleep(200 + Math.random() * 200)
  }
}))
await sleep(1000)

const pct = (list, p) => { if (!list.length) return NaN; const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] }
const ms = (n) => (Number.isNaN(n) ? '-' : `${n.toFixed(1)} ms`)
const perSecond = (n) => (n / SECONDS).toFixed(0)
console.log(`moves sent: ${moves} (${perSecond(moves)} a second)`)
console.log(`refused (into a wall): ${refused}`)
console.log(`back to the mover: ${ownLag.length} answered, median ${ms(pct(ownLag, 50))}, 95th ${ms(pct(ownLag, 95))}, 99th ${ms(pct(ownLag, 99))}, worst ${ms(Math.max(...ownLag))}`)
console.log(`at the GM:         ${gmLag.length} seen, median ${ms(pct(gmLag, 50))}, 95th ${ms(pct(gmLag, 95))}, worst ${ms(Math.max(...gmLag))}`)
const player = conns.filter((x) => x.mine).map((x) => x.c), watchers = conns.filter((x) => !x.mine).map((x) => x.c)
const avg = (list, f) => list.reduce((n, x) => n + f(x), 0) / Math.max(1, list.length)
console.log(`messages a second: GM ${perSecond(gm.count)}, a player ${perSecond(avg(player, (x) => x.count))}, a spectator ${perSecond(avg(watchers, (x) => x.count))}`)
console.log(`kilobytes a second: GM ${(gm.bytes / 1024 / SECONDS).toFixed(1)}, a player ${(avg(player, (x) => x.bytes) / 1024 / SECONDS).toFixed(1)}, a spectator ${(avg(watchers, (x) => x.bytes) / 1024 / SECONDS).toFixed(1)}`)

for (const x of [gm, ...conns.map((y) => y.c)]) x.sock.close()
await call('DELETE', `/api/workspaces/${ws}`, null, gmCookie)
for (const p of people) await call('DELETE', `/api/users/${p.id}`, null, gmCookie)
const p95 = pct(ownLag, 95)
const ok = ownLag.length + refused > moves * 0.9 && p95 < 250
console.log(ok ? '\nwithin bounds (95th below 250 ms, nine in ten moves answered or refused)' : '\nOUT OF BOUNDS')
process.exit(ok ? 0 : 1)
