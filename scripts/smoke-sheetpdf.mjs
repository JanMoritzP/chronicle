// node scripts/smoke-sheetpdf.mjs http://localhost:3222 gm testpass123
// The blank character sheet PDF the owner uploads for Export as PDF. Leaves the server without one, as a fresh install is.
const [base = 'http://localhost:3000', user = 'gm', pass] = process.argv.slice(2)
async function call(method, url, body, cookie = '', type = 'application/json') {
  const r = await fetch(base + url, { method, headers: { ...(body != null ? { 'content-type': type } : {}), ...(cookie ? { cookie } : {}) }, body: body == null ? undefined : type === 'application/json' ? JSON.stringify(body) : body })
  const buf = Buffer.from(await r.arrayBuffer())
  let data = null
  try { data = JSON.parse(buf.toString('utf8')) } catch { data = buf }
  return { status: r.status, data, headers: r.headers }
}
let failed = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }
const login = async (u, p) => { const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: p }) }); return r.headers.get('set-cookie')?.split(';')[0] ?? '' }

const owner = await login(user, pass)
const name = 'pdf' + Math.floor(Math.random() * 1e6)
await call('POST', '/api/users', { username: name, password: 'firstpass1', role: 'editor' }, owner)
const editor = await login(name, 'firstpass1')
const pdf = Buffer.from('%PDF-1.4\n% a stand-in: the server only checks that it is a PDF; the app checks its fields before it uploads\n%%EOF\n')

await call('DELETE', '/api/sheet-pdf', null, owner)
check('status needs a login', (await call('GET', '/api/sheet-pdf/status')).status === 401)
check('the sheet needs a login', (await call('GET', '/api/sheet-pdf')).status === 401)
check('none at first', (await call('GET', '/api/sheet-pdf/status', null, editor)).data?.uploaded === false)
check('asking for a missing sheet says so', (await call('GET', '/api/sheet-pdf', null, editor)).status === 404)
check('an editor may not upload', (await call('PUT', '/api/sheet-pdf', pdf, editor, 'application/pdf')).status === 403)
check('a file that is no PDF is refused', (await call('PUT', '/api/sheet-pdf', Buffer.from('<html>nope</html>'), owner, 'application/pdf')).status === 415)
check('an empty body is refused', (await call('PUT', '/api/sheet-pdf', Buffer.alloc(0), owner, 'application/pdf')).status === 400)
check('an image type is not taken as a PDF', (await call('PUT', '/api/sheet-pdf', pdf, owner, 'image/png')).status === 415)
const up = await call('PUT', '/api/sheet-pdf', pdf, owner, 'application/pdf')
check('the owner uploads', up.status === 200 && up.data.uploaded === true && up.data.size === pdf.length, JSON.stringify(up.data))
const st = (await call('GET', '/api/sheet-pdf/status', null, editor)).data
check('everyone sees that there is one', st.uploaded === true && st.size === pdf.length && st.at > 0)
const got = await call('GET', '/api/sheet-pdf', null, editor)
check('anyone signed in gets the same bytes', got.status === 200 && Buffer.isBuffer(got.data) && got.data.equals(pdf))
check('served as a PDF download', got.headers.get('content-type') === 'application/pdf' && /^attachment/.test(got.headers.get('content-disposition') ?? ''))
check('too big is refused', (await call('PUT', '/api/sheet-pdf', Buffer.concat([pdf, Buffer.alloc(11 * 1024 * 1024)]), owner, 'application/pdf')).status === 413)
check('an editor may not remove it', (await call('DELETE', '/api/sheet-pdf', null, editor)).status === 403)
check('the owner removes it', (await call('DELETE', '/api/sheet-pdf', null, owner)).data?.uploaded === false)
check('gone afterwards', (await call('GET', '/api/sheet-pdf', null, editor)).status === 404)

const id = (await call('GET', '/api/users', null, owner)).data.find((u) => u.username === name)?.id
if (id) await call('DELETE', `/api/users/${id}`, null, owner)
console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
