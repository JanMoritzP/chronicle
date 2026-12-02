// node scripts/smoke-party.mjs http://localhost:3222 gm testpass123
// The party overview: every player character with its sheet, the conditions on its tokens, and hit points that reach the tokens.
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
function open(cookie, ws) {
  return new Promise((resolve, reject) => {
    const sock = new WebSocket(`${base.replace('http', 'ws')}/api/table/${ws}`, { headers: { cookie, origin: base } })
    const c = { sock, msgs: [], send: (m) => sock.send(JSON.stringify(m)), async until(pred, ms = 1500) { const end = Date.now() + ms; while (Date.now() < end) { const m = c.msgs.find(pred); if (m) return m; await sleep(15) } return null } }
    sock.on('message', (raw) => c.msgs.push(JSON.parse(raw.toString())))
    sock.on('open', () => resolve(c)); sock.on('error', reject)
  })
}

const suffix = Math.floor(Math.random() * 1e6)
const gm = await login(user, pass)
const ws = (await call('POST', '/api/workspaces', { name: 'party-test-' + suffix }, gm)).data.id
const r = await call('POST', '/api/users', { username: `pal${suffix}`, password: 'password123', role: 'editor', worldIds: [ws] }, gm)
const player = { id: r.data.id, cookie: await login(`pal${suffix}`, 'password123') }

const sheet = (name, hp) => ({ v: 1, kind: 'character', ruleset: '5e', name, size: 'Medium', type: 'humanoid', alignment: '', abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 14, cha: 10 },
  ac: { value: 15, note: '' }, hp: { max: hp, formula: '', current: hp, temp: 0 }, speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
  features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] }, classes: [{ name: 'Ranger', level: 2 }], profs: { saves: [], skills: { perception: 'p' } } })
const ranger = (await call('POST', `/api/workspaces/${ws}/pages`, { title: 'Arwen', props: { type: 'pc', sheet: sheet('Arwen', 20), players: [player.id] } }, gm)).data
await call('POST', `/api/workspaces/${ws}/pages`, { title: 'Borin', props: { type: 'pc', sheet: sheet('Borin', 30) } }, gm)
const npc = (await call('POST', `/api/workspaces/${ws}/pages`, { title: 'Goblin', props: { type: 'monster', sheet: { ...sheet('Goblin', 7), kind: 'creature' } } }, gm)).data

let party = await call('GET', `/api/workspaces/${ws}/party`, null, gm)
check('the GM sees the player characters, and no monsters', party.status === 200 && party.data.map((p) => p.title).join() === 'Arwen,Borin')
check('with their sheets and who plays them', party.data[0].sheet.ac.value === 15 && party.data[0].players.join() === `pal${suffix}`)
check('a player does not see the overview', (await call('GET', `/api/workspaces/${ws}/party`, null, player.cookie)).status === 403)

// a token of the character, with a condition
const table = await open(gm, ws)
await table.until((m) => m.t === 'snapshot')
table.send({ t: 'scene.create', name: 'Road' })
const scene = (await table.until((m) => m.t === 'scene'))?.scene
table.send({ t: 'token.add', sceneId: scene.id, token: { name: 'Arwen', x: 70, y: 70, pageId: ranger.id, data: { hp: { value: 20, max: 20 }, conditions: ['Poisoned'] } } })
const tok = (await table.until((m) => m.t === 'token' && m.token.name === 'Arwen'))?.token
party = await call('GET', `/api/workspaces/${ws}/party`, null, gm)
const arwen = party.data.find((p) => p.title === 'Arwen')
check('the conditions of its token are shown, and where it stands', arwen.conditions.join() === 'Poisoned' && arwen.at?.scene === 'Road' && arwen.at.table === null)

// hit points
await call('PATCH', `/api/pages/${ranger.id}`, { propsPatch: { sheet: { 'hp.temp': 5 } } }, gm)
let hp = await call('POST', `/api/pages/${ranger.id}/hp`, { damage: 8 }, gm)
check('damage takes the temporary hit points first', hp.status === 200 && hp.data.current === 17 && hp.data.temp === 0, JSON.stringify(hp.data))
const moved = await table.until((m) => m.t === 'token' && m.token.id === tok.id && m.token.data.hp?.value === 17, 2000)
check('the token at the table shows the new hit points', !!moved)
hp = await call('POST', `/api/pages/${ranger.id}/hp`, { damage: -50 }, gm)
check('healing stops at the maximum', hp.data.current === 20)
const page = await call('GET', `/api/pages/${ranger.id}`, null, gm)
check('the sheet keeps them', page.data.props.sheet.hp.current === 20)
check('the player of the character may change them', (await call('POST', `/api/pages/${ranger.id}/hp`, { damage: 1 }, player.cookie)).status === 200)
check('a page without a character sheet is refused', (await call('POST', `/api/pages/${npc.id}/hp`, { damage: 1 }, gm)).status === 409)
check('nonsense is refused', (await call('POST', `/api/pages/${ranger.id}/hp`, { damage: 'lots' }, gm)).status === 400)

table.sock.close()
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
