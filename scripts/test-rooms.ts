import { boxOf, chunksOf, roomRects } from '../web/src/tabletop/rooms'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

// a 10-column map: an L of cells (2,1) (3,1) (4,1) and (2,2), and a gap on row 3: (2,3) (4,3)
const cells = [12, 13, 14, 22, 32, 34]
const r = roomRects(cells, { cols: 10, size: 70 })
check('runs along a row become one rectangle', JSON.stringify(r[0]) === JSON.stringify([140, 70, 210, 70]), JSON.stringify(r))
check('a gap in a row makes two', r.length === 4 && r[2][2] === 70 && r[3][0] === 280)
check('the grid may start elsewhere', roomRects([0], { cols: 10, size: 50, x: 5, y: 7 })[0].join() === '5,7,50,50')
const b = boxOf(r)
check('the box round them', b.x === 140 && b.y === 70 && b.w === 210 && b.h === 210)
const long = 'The door opens on a cold hall. '.repeat(40).trim()
const parts = chunksOf(long, 600)
check('long text is cut into chat lines', parts.length > 1 && parts.every((p) => p.length <= 600), String(parts.map((p) => p.length)))
check('at the end of a sentence', parts.slice(0, -1).every((p) => p.endsWith('.')))
check('paragraphs stay apart', chunksOf('One.\n\nTwo.').length === 2 && chunksOf('  ').length === 0)
check('a word longer than a line is still cut', chunksOf('x'.repeat(1300), 600).length === 3)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
