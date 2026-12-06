// npx tsx scripts/test-height.ts
// Height in distances, reach, spell areas and sight; shown areas of any shape and rooms found from their walls.
import { inTemplate, tokenDistance, withHeight, type GridSpec } from '../web/src/tabletop/grid'
import { boundsOf, inReveal, roomAt, simplify } from '../web/src/tabletop/reveal'
import { leftReach } from '../server/src/rules5e'
import { buildSight, canSee } from '../server/src/sight'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

const g = (diagonal: GridSpec['diagonal'], grid: GridSpec['grid'] = 'square'): GridSpec => ({ grid, gridSize: 100, dist: 5, unit: 'ft', diagonal })
check('5-5-5: thirty feet up and twenty across is thirty', withHeight(20, 30, g('5-5-5')) === 30)
check('5-10-5: every second step up or across costs double', withHeight(20, 30, g('5-10-5')) === 40)
check('straight lines: Pythagoras', Math.abs(withHeight(30, 40, g('euclid')) - 50) < 1e-9)
check('no height changes nothing', withHeight(25, 0, g('5-10-5')) === 25)
check('a flying token is as far as it is high', tokenDistance({ x: 0, y: 0, data: { elevation: 30 } }, { x: 100, y: 0, data: {} }, g('5-5-5')) === 30)

// a burst is a sphere, a cone widens upward too
const a = { x: 0, y: 0 }, b = { x: 400, y: 0 }
check('a burst reaches a creature above it within its radius', inTemplate('blast', a, b, { x: 100, y: 0 }, 100, 300))
check('a burst misses a creature flying above its radius', !inTemplate('blast', a, b, { x: 100, y: 0 }, 100, 450))
check('a cone catches a flyer near its far end', inTemplate('cone', a, b, { x: 380, y: 0 }, 100, 150))
check('a cone misses a flyer close to its origin', !inTemplate('cone', a, b, { x: 100, y: 0 }, 100, 150))
check('a ray is a cell high', inTemplate('beam', a, b, { x: 200, y: 0 }, 100, 40) && !inTemplate('beam', a, b, { x: 200, y: 0 }, 100, 80))

// reach: a creature two cells up is out of reach; flying off provokes as walking off does
check('flying straight up out of reach provokes', leftReach({ id: 'm', x: 0, y: 0, z: 0 }, { id: 'm', x: 0, y: 0, z: 200 }, [{ id: 'f', x: 100, y: 0, z: 0 }], 100).join() === 'f')
check('staying next to it in the air does not', leftReach({ id: 'm', x: 0, y: 0, z: 0 }, { id: 'm', x: 0, y: 0, z: 100 }, [{ id: 'f', x: 100, y: 0, z: 0 }], 100).length === 0)

// sight: a low wall hides a token from one on the ground, not from one flying over it
const scene = { width: 1000, height: 1000, gridSize: 100, dist: 5, fog: true, darkness: 0 }
const wall = { x1: 500, y1: 0, x2: 500, y2: 1000, top: 10 }
const target = { id: 't', x: 800, y: 500, owners: [], data: {} }
const sightOf = (elevation: number) => buildSight(scene, [wall], [{ id: 'me', x: 200, y: 500, owners: ['u'], data: { elevation } }, target], 'u')
check('a low wall hides what is behind it', !canSee(sightOf(0), target))
check('flying over a low wall sees past it', canSee(sightOf(15), target))
check('a wall up to the ceiling hides it whatever the height', !canSee(buildSight(scene, [{ ...wall, top: undefined }], [{ id: 'me', x: 200, y: 500, owners: ['u'], data: { elevation: 50 } }, target], 'u'), target))

// shown areas of any shape
const tri = { kind: 'poly' as const, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }] }
check('a point inside a shape is shown', inReveal({ ...boundsOf(tri), shape: tri }, { x: 20, y: 20 }))
check('a point in its box but outside the shape is not', !inReveal({ ...boundsOf(tri), shape: tri }, { x: 90, y: 90 }))
const brush = { kind: 'brush' as const, r: 20, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }] }
check('a brush stroke shows along its line', inReveal({ ...boundsOf(brush), shape: brush }, { x: 100, y: 15 }) && !inReveal({ ...boundsOf(brush), shape: brush }, { x: 100, y: 25 }))
check('a long wobbly stroke keeps few points', simplify(Array.from({ length: 200 }, (_, i) => ({ x: i, y: Math.sin(i / 3) * 0.5 })), 2).length < 10)

// rooms
const box = [
  { x1: 100, y1: 100, x2: 500, y2: 100 }, { x1: 500, y1: 100, x2: 500, y2: 400 },
  { x1: 500, y1: 400, x2: 100, y2: 400 }, { x1: 100, y1: 400, x2: 100, y2: 100 },
]
const room = roomAt({ x: 250, y: 250 }, box, { size: 100, x: 0, y: 0, width: 1000, height: 1000 })
const area = (room ?? []).reduce((n, [, , w, h]) => n + w * h, 0)
check('a closed room is found whole', area === 400 * 300, `(${area})`)
check('a room is a handful of rectangles', !!room && room.length <= 4)
check('a room with a gap in its walls is not a room', roomAt({ x: 250, y: 250 }, box.slice(1), { size: 100, x: 0, y: 0, width: 1000, height: 1000 }) === null)
check('outside every room is not a room', roomAt({ x: 800, y: 800 }, box, { size: 100, x: 0, y: 0, width: 1000, height: 1000 }) === null)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
