// node scripts/test-migrate.mjs   (needs `npm run build` first)
// An install made by an earlier release must keep working after an update: the database is rolled back to what each
// release had, the server is started on it, and the tabletop is used.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { WebSocket } from 'ws'

let failed = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const root = path.resolve(import.meta.dirname, '..')
const PORT = 3299

async function start(dir) {
  const proc = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(root, 'server'), stdio: 'ignore',
    env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), ADMIN_PASSWORD: 'testpass123', ADMIN_PORT: String(PORT + 1) },
  })
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`http://localhost:${PORT}/api/health`)).ok) return proc } catch { /* not up yet */ }
    await sleep(250)
  }
  proc.kill()
  throw new Error('the server did not start')
}
const stop = async (proc) => { proc.kill(); await new Promise((r) => proc.once('exit', r)); await sleep(300) }

/** What each earlier release had: the later tables and columns are taken away again. */
const SCENARIOS = {
  'a 0.24 install (walls and fog, nothing after)': (d) => { d.exec('DROP TABLE IF EXISTS encounters; DROP TABLE IF EXISTS drawings; DROP TABLE IF EXISTS scene_tiles; ALTER TABLE table_state DROP COLUMN combat') },
  'a 0.25 install (with combat)': (d) => { d.exec('DROP TABLE IF EXISTS encounters; DROP TABLE IF EXISTS drawings; DROP TABLE IF EXISTS scene_tiles') },
  'a 0.28 install (with drawings and encounters)': (d) => { d.exec('DROP TABLE IF EXISTS scene_tiles') },
}

for (const [name, rollBack] of Object.entries(SCENARIOS)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chronicle-migrate-'))
  try {
    let proc = await start(dir)
    await stop(proc)
    const d = new Database(path.join(dir, 'dnd.db'))
    const version = Number(d.prepare("SELECT value FROM meta WHERE key='schema_version'").get().value)
    // the steps after the one that adds the tabletop tiles (invite links, macros and handouts, roll tables and decks) are taken away too: an older install has not run them
    d.exec('DROP TABLE IF EXISTS invites; DROP TABLE IF EXISTS macros; DROP TABLE IF EXISTS handouts; DROP TABLE IF EXISTS roll_tables; DROP TABLE IF EXISTS decks; DROP TABLE IF EXISTS tracks; DROP TABLE IF EXISTS triggers; DROP TABLE IF EXISTS system_packs; DROP TABLE IF EXISTS map_docs')
    d.exec('DROP TABLE IF EXISTS scene_reveals; DROP TABLE IF EXISTS scene_pins; ALTER TABLE scene_tiles DROP COLUMN flip; DROP TABLE IF EXISTS session_events; ALTER TABLE uploads DROP COLUMN tags; ALTER TABLE scene_walls DROP COLUMN locked')
    d.exec('ALTER TABLE scene_tiles DROP COLUMN layer_id; ALTER TABLE scenes DROP COLUMN layers')
    d.exec('ALTER TABLE scenes DROP COLUMN weather')
    d.exec('ALTER TABLE scenes DROP COLUMN lighting')
    d.exec('ALTER TABLE workspace_members DROP COLUMN gm; ALTER TABLE pages DROP COLUMN access; ALTER TABLE folders DROP COLUMN access')
    d.exec('ALTER TABLE map_items DROP COLUMN access; ALTER TABLE events DROP COLUMN access; ALTER TABLE drawings DROP COLUMN terrain')
    d.exec('DROP TABLE IF EXISTS tables; ALTER TABLE scenes DROP COLUMN table_id; ALTER TABLE chat_messages DROP COLUMN table_id')
    for (const col of ['folder', 'notes', 'grid_color', 'grid_opacity', 'ambient', 'grid_x', 'grid_y']) d.exec(`ALTER TABLE scenes DROP COLUMN ${col}`)
    d.exec('DROP TABLE IF EXISTS asset_packs; DROP TABLE IF EXISTS dungeon_presets; DROP TABLE IF EXISTS world_permissions; DROP TABLE IF EXISTS user_world_prefs; DROP TABLE IF EXISTS boards')
    d.exec('DROP TABLE IF EXISTS scene_fog_forget')
    d.exec('ALTER TABLE scene_walls DROP COLUMN top; ALTER TABLE drawings DROP COLUMN token_id')
    d.exec('DROP TABLE IF EXISTS jukebox_playing; DROP TABLE IF EXISTS page_discoveries; DROP TABLE IF EXISTS cues; DROP TABLE IF EXISTS notices; DROP TABLE IF EXISTS downtime')
    d.exec('ALTER TABLE pages DROP COLUMN created_by; ALTER TABLE zettels DROP COLUMN created_by; ALTER TABLE todos DROP COLUMN due; ALTER TABLE todos DROP COLUMN assignee; ALTER TABLE pages DROP COLUMN position')
    rollBack(d)
    // the ninth step from the end only adds the page on what Chronicle can do to the worlds there are (none yet here)
    d.prepare("UPDATE meta SET value = ? WHERE key = 'schema_version'").run(String(version - 38))
    d.close()

    proc = await start(dir)
    const base = `http://localhost:${PORT}`
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'gm', password: 'testpass123' }) })
    const cookie = login.headers.get('set-cookie').split(';')[0]
    const ws = (await (await fetch(`${base}/api/workspaces`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'Upgrade test' }) })).json()).id
    const enc = await fetch(`${base}/api/workspaces/${ws}/encounters`, { headers: { cookie } })
    check(`${name}: encounters can be read`, enc.status === 200)

    const sock = new WebSocket(`ws://localhost:${PORT}/api/table/${ws}`, { headers: { cookie, origin: base } })
    const msgs = []
    sock.on('message', (m) => msgs.push(JSON.parse(m.toString())))
    await new Promise((r) => sock.on('open', r))
    await sleep(300)
    sock.send(JSON.stringify({ t: 'scene.create', name: 'After the update', op: 'a' }))
    await sleep(500)
    const snap = msgs.find((m) => m.t === 'snapshot')
    check(`${name}: the table opens with walls, drawings, tiles and combat`, snap && Array.isArray(snap.tiles) && Array.isArray(snap.drawings) && snap.combat)
    check(`${name}: a scene can be created`, msgs.some((m) => m.t === 'scene' && m.scene.name === 'After the update') && !msgs.some((m) => m.t === 'nack'))
    const sceneId = msgs.find((m) => m.t === 'scene')?.scene.id
    sock.send(JSON.stringify({ t: 'draw.add', sceneId, kind: 'line', points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], color: '#fff', width: 3, op: 'b' }))
    sock.send(JSON.stringify({ t: 'combat.control', action: 'clear', op: 'c' }))
    await sleep(400)
    check(`${name}: drawing and combat work`, msgs.some((m) => m.t === 'draw') && msgs.some((m) => m.t === 'combat') && !msgs.some((m) => m.t === 'nack'))
    sock.close()
    await stop(proc)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
// worlds made before the page on what Chronicle can do get it once, at the top, and keep it as they left it
{
  const GUIDE = 'What’s possible in Chronicle'
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chronicle-migrate-'))
  try {
    let proc = await start(dir)
    const base = `http://localhost:${PORT}`
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'gm', password: 'testpass123' }) })
    const cookie = login.headers.get('set-cookie').split(';')[0]
    const make = async (name) => (await (await fetch(`${base}/api/workspaces`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name }) })).json()).id
    const a = await make('Old world'), b = await make('Older world'), gone = await make('Deleted world')
    await stop(proc)
    // as it was before the step: no such pages, one world deleted
    let d = new Database(path.join(dir, 'dnd.db'))
    const version = Number(d.prepare("SELECT value FROM meta WHERE key='schema_version'").get().value)
    d.prepare('DELETE FROM pages WHERE title = ?').run(GUIDE)
    d.prepare('UPDATE workspaces SET deleted_at = 1 WHERE id = ?').run(gone)
    d.prepare("INSERT INTO pages(id,workspace_id,title,content,props,created_at,updated_at) VALUES('mine',?,'My notes','{\"type\":\"doc\",\"content\":[]}','{}',1,1)").run(a)
    // (and before the steps after it: shapes of shown areas, wall heights and spell areas on a token, regions, the kept jukebox, pins that lead to a scene)
    d.exec('DROP TABLE scene_fog_forget; ALTER TABLE scene_reveals DROP COLUMN shape; ALTER TABLE scene_walls DROP COLUMN top; ALTER TABLE drawings DROP COLUMN token_id')
    for (const col of ['shape', 'behaviours', 'terrain', 'no_weather']) d.exec(`ALTER TABLE triggers DROP COLUMN ${col}`)
    d.exec('DROP TABLE jukebox_playing; ALTER TABLE tracks DROP COLUMN volume; ALTER TABLE tracks DROP COLUMN board; DROP TABLE page_discoveries; DROP TABLE cues; DROP TABLE notices; DROP TABLE downtime')
    d.exec('ALTER TABLE scene_pins DROP COLUMN goes_to')
    d.prepare("UPDATE meta SET value = ? WHERE key = 'schema_version'").run(String(version - 9))
    d.close()

    const guidesIn = (ws) => { const db2 = new Database(path.join(dir, 'dnd.db'), { readonly: true }); const r = db2.prepare('SELECT folder_id, deleted_at FROM pages WHERE workspace_id = ? AND title = ?').all(ws, GUIDE); db2.close(); return r }
    proc = await start(dir); await stop(proc)
    check('an old world gets the page on what Chronicle can do', guidesIn(a).length === 1 && guidesIn(b).length === 1)
    check('at the top of the world', guidesIn(a)[0]?.folder_id === null)
    check('a deleted world gets none', guidesIn(gone).length === 0)
    // deleted by someone, it does not come back on the next start
    d = new Database(path.join(dir, 'dnd.db'))
    d.prepare('DELETE FROM pages WHERE workspace_id = ? AND title = ?').run(b, GUIDE)
    d.close()
    proc = await start(dir); await stop(proc)
    check('it is added only once', guidesIn(a).length === 1 && guidesIn(b).length === 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
