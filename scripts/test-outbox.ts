import { KEEP_MS, MAX_WAITING, Outbox } from '../web/src/tabletop/outbox'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

const box = new Outbox()
check('chat waits', box.add({ t: 'chat', text: 'hello' }, 0))
check('a roll on a target does not', !box.add({ t: 'attack', from: 'a', targets: ['b'] }, 0) && box.size === 1)
box.add({ t: 'token.move', moves: [{ id: 'a', x: 1, y: 1 }, { id: 'b', x: 5, y: 5 }] }, 10)
box.add({ t: 'chat', text: 'second' }, 20)
box.add({ t: 'token.move', moves: [{ id: 'a', x: 2, y: 2 }] }, 30)
const out = box.take(100)
check('a token moved twice is sent to where it went last, once', JSON.stringify(out.filter((m) => m.t === 'token.move')) === JSON.stringify([{ t: 'token.move', moves: [{ id: 'b', x: 5, y: 5 }] }, { t: 'token.move', moves: [{ id: 'a', x: 2, y: 2 }] }]))
check('the order is kept', out.map((m) => m.t).join() === 'chat,token.move,chat,token.move')
check('the box is empty after', box.size === 0 && box.take().length === 0)

box.add({ t: 'chat', text: 'old' }, 0)
box.add({ t: 'chat', text: 'new' }, KEEP_MS)
check('what waited too long is dropped', JSON.stringify(box.take(KEEP_MS + 10)) === JSON.stringify([{ t: 'chat', text: 'new' }]))
for (let i = 0; i < MAX_WAITING + 10; i++) box.add({ t: 'chat', text: String(i) }, 0)
const many = box.take(1)
check('only the last ones are kept', many.length === MAX_WAITING && many[0].text === '10')

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
