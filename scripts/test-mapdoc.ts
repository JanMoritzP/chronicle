import { defaultOptions, generateDungeon } from '../web/src/tabletop/dungeon'
import {
  cellsBetween, cleanDoc, copyItems, deleteItems, emptyDoc, floodFill, isFloor, itemAt, itemsIn, materialAt, moveItems, newObject, openingFromDrag, paintBrush, paintCorridor,
  paintEllipse, paintPolygon, paintRect, pasteItems, placeOpening, resizeDoc, rotateItems, scaleItems, tableLights, terrainAreas, terrainAt, wallSegments, type MapDoc,
  floorWalls,
} from '../web/src/tabletop/mapdoc'
import { regionLoops } from '../web/src/tabletop/outline'
import { CATALOG, CATEGORIES, searchCatalog } from '../web/src/tabletop/mapObjects'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }
const count = (d: MapDoc) => d.floor.join('').replace(/0/g, '').length
const json = (x: unknown) => JSON.parse(JSON.stringify(x))

// painting
const empty = emptyDoc(10, 8)
check('an empty map is the size asked, with no floor or terrain', empty.cols === 10 && empty.rows === 8 && count(empty) === 0 && empty.terrain.every((r) => r === '..........') && emptyDoc(1, 1000).cols === 5 && emptyDoc(1, 1000).rows === 150)
const room = paintRect(empty, 2, 2, 4, 3, '1')
check('a rectangle of floor is painted, corners included', isFloor(room, 2, 2) && isFloor(room, 4, 3) && !isFloor(room, 5, 3) && !isFloor(room, 1, 2) && count(room) === 6)
check('painting does not change the map it started from', count(empty) === 0)
check('a rectangle is clamped to the map and can be dragged either way', paintRect(empty, 20, 20, 8, 6, '1').floor[7].endsWith('11') && paintRect(empty, 4, 3, 2, 2, '1').floor[2] === '0011100000')
check('floor can be cleared again', paintRect(room, 3, 2, 3, 3, '0').floor[2] === '0010100000')
const planks = paintRect(room, 2, 2, 2, 2, 'c')
check('a cell can have another material, and "1" is the look\'s own', materialAt(planks, 2, 2) === 'planks' && materialAt(planks, 3, 2) === 'flagstone' && materialAt(planks, 0, 0) === null && materialAt({ ...planks, theme: 'wood' }, 3, 2) === 'planks')
check('outdoors the ground is everywhere', materialAt({ ...empty, theme: 'forest' }, 0, 0) === 'grass')
const oval = paintEllipse(emptyDoc(12, 12), 1, 1, 9, 9, '1')
check('a round room is round: its middle and edges are floor, its corners are not', isFloor(oval, 5, 5) && isFloor(oval, 5, 1) && isFloor(oval, 1, 5) && !isFloor(oval, 1, 1) && !isFloor(oval, 9, 9))
const tri = paintPolygon(emptyDoc(12, 12), [{ x: 1, y: 1 }, { x: 11, y: 1 }, { x: 1, y: 11 }], '1')
check('a room of any shape fills the cells whose middle is inside', isFloor(tri, 1, 1) && isFloor(tri, 8, 1) && isFloor(tri, 1, 8) && !isFloor(tri, 8, 8) && !isFloor(tri, 10, 10))
check('a shape with two corners paints nothing', paintPolygon(empty, [{ x: 1, y: 1 }, { x: 3, y: 3 }], '1') === empty)
const two = paintRect(paintRect(emptyDoc(12, 6), 1, 1, 3, 3, '1'), 6, 1, 8, 3, '1')
const filled = floodFill(two, 2, 2, 'h')
check('the fill paints one whole room and not the next', materialAt(filled, 1, 1) === 'marble' && materialAt(filled, 3, 3) === 'marble' && materialAt(filled, 6, 1) === 'flagstone')
check('the fill does not spill into the darkness around an indoor room', floodFill(two, 0, 0, 'h') === two)
const hall = paintCorridor(empty, 1, 1, 7, 5, 1, '1')
check('a corridor goes along then across', isFloor(hall, 1, 1) && isFloor(hall, 7, 1) && isFloor(hall, 7, 5) && !isFloor(hall, 1, 5) && !isFloor(hall, 3, 3))
check('a wide corridor has width', isFloor(paintCorridor(empty, 1, 4, 8, 4, 3, '1'), 4, 3) && isFloor(paintCorridor(empty, 1, 4, 8, 4, 3, '1'), 4, 5))
check('a mostly vertical corridor goes down first', isFloor(paintCorridor(empty, 1, 0, 3, 7, 1, '1'), 1, 5) && !isFloor(paintCorridor(empty, 1, 0, 3, 7, 1, '1'), 3, 0))
const cave = paintBrush(emptyDoc(12, 12), 6, 6, 3, '1')
check('a brush of one is one cell, a round brush a blob', count(paintBrush(emptyDoc(12, 12), 4, 4, 1, '1')) === 1 && isFloor(cave, 5, 6) && isFloor(cave, 6, 7) && !isFloor(cave, 9, 6))
check('a brush at the edge stays inside the map', paintBrush(emptyDoc(12, 12), 0, 0, 5, '1').floor.every((r) => r.length === 12))
check('a stroke has no gaps', cellsBetween(0, 0, 5, 2).length === 6 && cellsBetween(2, 2, 2, 2).length === 1)
const pond = paintBrush(room, 3, 2, 1, 'w', 'terrain')
check('terrain is painted on its own layer and leaves the floor alone', terrainAt(pond, 3, 2) === 'w' && pond.floor === room.floor && terrainAt(pond, 2, 2) === '.')

// walls
const w = wallSegments(room, 50)
check('a room has four walls, each joined into one line', w.length === 4 && w.every((s) => s.kind === 'wall'))
check('they run along the edge of the floor', w.some((s) => s.y1 === 100 && s.y2 === 100 && s.x1 === 100 && s.x2 === 250) && w.some((s) => s.x1 === 250 && s.y1 === 100 && s.y2 === 200))
check('materials do not make walls between them', wallSegments(planks, 50).length === 4)
check('an empty map has no walls, and an L shaped room six', wallSegments(empty, 50).length === 0 && wallSegments(paintRect(paintRect(empty, 1, 1, 4, 1, '1'), 1, 1, 1, 4, '1'), 10).length === 6)
check('an outdoor map makes no walls from its floor', wallSegments({ ...room, theme: 'forest' }, 50).length === 0)

// openings
const big = paintRect(emptyDoc(12, 10), 2, 2, 8, 6, '1')
const door = placeOpening(big, { x: 4, y: 2, side: 'n', len: 1, kind: 'door' })
const dw = wallSegments(door, 10)
check('a door on the wall splits it: a door and the wall on each side', dw.filter((s) => s.kind === 'door').length === 1 && dw.filter((s) => s.kind === 'wall').length === 5 && dw.find((s) => s.kind === 'door')!.x1 === 40)
const wide = placeOpening(big, { x: 3, y: 2, side: 'n', len: 3, kind: 'door' })
check('a door can be three cells wide: one door the width of three cells', (() => { const d = wallSegments(wide, 10).filter((s) => s.kind === 'door'); return d.length === 1 && d[0].x1 === 30 && d[0].x2 === 60 })())
const dbl = wallSegments(placeOpening(big, { x: 3, y: 2, side: 'n', len: 2, kind: 'double' }), 10).filter((s) => s.kind === 'door')
check('a double door is two doors meeting in the middle', dbl.length === 2 && dbl[0].x2 === 40 && dbl[1].x1 === 40)
const arch = wallSegments(placeOpening(big, { x: 3, y: 2, side: 'n', len: 2, kind: 'arch' }), 10)
check('an archway leaves the way open: no wall and no door there', !arch.some((s) => s.kind !== 'wall') && arch.filter((s) => s.y1 === 20 && s.y2 === 20).every((s) => s.x2 <= 30 || s.x1 >= 50))
check('a portcullis, bars and a window let sight through but not feet', ['portcullis', 'bars', 'window'].every((k) => wallSegments(placeOpening(big, { x: 3, y: 2, side: 'n', len: 2, kind: k as 'bars' }), 10).some((s) => s.kind === 'window')))
check('a secret door is a secret door on the table', wallSegments(placeOpening(big, { x: 3, y: 2, side: 'n', len: 1, kind: 'secret' }), 10).some((s) => s.kind === 'secret'))
check('an opening touching no floor is refused', placeOpening(big, { x: 10, y: 9, side: 'n', len: 1, kind: 'door' }) === big)
check('the same click again takes it away, another kind changes it', placeOpening(door, { x: 4, y: 2, side: 'n', len: 1, kind: 'door' }).openings.length === 0 && placeOpening(door, { x: 4, y: 2, side: 'n', len: 1, kind: 'window' }).openings[0].kind === 'window')
check('a new opening replaces those it overlaps on the same line', (() => { const d = placeOpening(placeOpening(big, { x: 3, y: 2, side: 'n', len: 1, kind: 'door' }), { x: 2, y: 2, side: 'n', len: 3, kind: 'window' }); return d.openings.length === 1 && d.openings[0].len === 3 })())
check('a drag along a wall gives the opening its width', (() => { const o = openingFromDrag(big, 3.5, 2.05, 6.4, 2.3); return o.side === 'n' && o.x === 3 && o.y === 2 && o.len === 4 })() && (() => { const o = openingFromDrag(big, 2.02, 5.5, 2.4, 3.2); return o.side === 'w' && o.x === 2 && o.y === 3 && o.len === 3 })())

// free walls and blocking objects
const withWalls: MapDoc = { ...big, walls: [{ id: 'a', x1: 2, y1: 2, x2: 7.5, y2: 4, kind: 'wall' }, { id: 'b', x1: 3, y1: 5, x2: 6, y2: 5, kind: 'low' }, { id: 'c', x1: 3, y1: 6, x2: 6, y2: 6, kind: 'glass' }] }
const ws = wallSegments(withWalls, 10)
check('walls drawn by hand are walls at any angle; low walls half block sight; glass lets it through', ws.some((s) => s.kind === 'wall' && s.x1 === 20 && s.y1 === 20 && s.x2 === 75 && s.y2 === 40) && ws.some((s) => s.kind === 'terrain' && s.y1 === 50) && ws.some((s) => s.kind === 'window' && s.y1 === 60))
const pillar = newObject('pillar', 5, 4)
const pw = wallSegments({ ...big, objects: [pillar] }, 10).length - wallSegments(big, 10).length
check('a pillar makes walls on the table, a table does not', pw === 8 && wallSegments({ ...big, objects: [newObject('table', 5, 4)] }, 10).length === wallSegments(big, 10).length)
check('an object can be told not to block', wallSegments({ ...big, objects: [{ ...pillar, blocks: false }] }, 10).length === wallSegments(big, 10).length)

// lights and terrain on the table
const lit: MapDoc = { ...room, lights: [{ id: 'l', x: 3.5, y: 2.5, radius: 4, color: '#ffaa00' }], objects: [newObject('brazier', 2.5, 3.5), { ...newObject('torch', 4.5, 3.5), lit: false }] }
const tl = tableLights(lit, 70, 5)
check('lights become bright and dim radius in the scene\'s units', JSON.stringify(tl[0]) === JSON.stringify({ x: 245, y: 175, bright: 20, dim: 40, color: '#ffaa00' }))
check('a brazier gives light by itself, a torch told not to does not', tl.length === 2 && tl[1].x === 175)
const swamp = paintRect(paintRect(paintRect(emptyDoc(10, 10), 1, 1, 4, 3, 'w', 'terrain'), 6, 6, 7, 7, 'r', 'terrain'), 8, 1, 8, 1, 'l', 'terrain')
const areas = terrainAreas(swamp, 10)
check('difficult terrain becomes as few boxes as it can, lava is not difficult', areas.length === 2 && areas.some((a) => a.kind === 'water' && a.points[0].x === 10 && a.points[1].x === 50 && a.points[1].y === 40) && areas.some((a) => a.kind === 'rubble'))
check('an odd shape is still covered exactly', (() => { const d = paintEllipse(emptyDoc(20, 20), 2, 2, 15, 12, 'm', 'terrain'); const cells = d.terrain.join('').replace(/\./g, '').length; return terrainAreas(d, 1).reduce((n, a) => n + (a.points[1].x - a.points[0].x) * (a.points[1].y - a.points[0].y), 0) === cells })())

// selecting and changing
const chairs: MapDoc = { ...big, objects: [newObject('chair', 3.5, 3.5), newObject('table', 5, 4), newObject('rug', 5, 4)], lights: [{ id: 'L', x: 7.5, y: 5.5, radius: 3, color: '#ffffff' }] }
const [chair, table, rug] = chairs.objects
check('the item under the pointer is found, the one on top first', itemAt(chairs, 3.5, 3.5)?.id === chair.id && itemAt(chairs, 5, 4)?.id === table.id && itemAt(chairs, 6.2, 4.8)?.id === rug.id && itemAt(chairs, 7.5, 5.5)?.t === 'light' && itemAt(chairs, 0.5, 0.5) === null)
check('a layer left out is passed over', itemAt(chairs, 5, 4, { object: true }) === null)
check('a box selects what has its middle inside', itemsIn(chairs, 3, 3, 6, 5).length === 3 && itemsIn(chairs, 0, 0, 4, 4).length === 1)
const moved = moveItems(chairs, [{ t: 'object', id: chair.id }, { t: 'light', id: 'L' }], 1.5, -1)
check('moving shifts every selected item and nothing else', moved.objects[0].x === 5 && moved.objects[0].y === 2.5 && moved.lights[0].x === 9 && moved.objects[1].x === 5)
check('turning and sizing change objects', rotateItems(chairs, [{ t: 'object', id: table.id }], -15).objects[1].rot === 345 && Math.abs(scaleItems(chairs, [{ t: 'object', id: table.id }], 2).objects[1].w - 4) < 1e-9)
check('deleting takes only the selected away', deleteItems(chairs, [{ t: 'object', id: chair.id }]).objects.length === 2)
const { doc: pasted, refs } = pasteItems(chairs, copyItems(chairs, [{ t: 'object', id: table.id }, { t: 'light', id: 'L' }]), 1, 1)
check('a copy pastes with new ids, moved over, and says what it pasted', pasted.objects.length === 4 && pasted.lights.length === 2 && refs.length === 2 && pasted.objects[3].id !== table.id && pasted.objects[3].x === 6)
const turned = { ...newObject('table', 5, 5), rot: 90 }
check('a turned object is hit along its turned length', itemAt({ ...big, objects: [turned] }, 5, 5.9)?.id === turned.id && itemAt({ ...big, objects: [turned] }, 5.9, 5) === null)

// size
const grown = resizeDoc({ ...door, objects: [newObject('chest', 3, 3)] }, 14, 12, 2, 1)
check('growing on the left and top moves everything over', grown.cols === 14 && grown.rows === 12 && isFloor(grown, 4, 3) && !isFloor(grown, 3, 3) && grown.openings[0].x === 6 && grown.openings[0].y === 3 && grown.objects[0].x === 5 && grown.terrain[0].length === 14)
const shrunk = resizeDoc({ ...door, lights: [{ id: 'x', x: 11.5, y: 9.5, radius: 2, color: '#ffffff' }] }, 6, 5)
check('shrinking drops what no longer fits', shrunk.cols === 6 && shrunk.rows === 5 && shrunk.lights.length === 0 && shrunk.openings.length === 1 && shrunk.floor.every((r) => r.length === 6))

// reading documents
check('a map survives being saved and read again', JSON.stringify(cleanDoc(json(lit))) === JSON.stringify(lit) && JSON.stringify(cleanDoc(json(withWalls))) === JSON.stringify(withWalls))
check('bad items drop and numbers are bounded', (() => {
  const c = cleanDoc({ ...json(big), openings: [{ id: 'a', x: 3, y: 2, side: 'n', len: 99, kind: 'door' }, { id: 'b', x: 3, y: 2, side: 'x', len: 1, kind: 'door' }, { id: 'c', x: 3, y: 2, side: 'n', len: 1, kind: 'lava' }], objects: [{ id: 'o', kind: 'chest', x: 1, y: 1, w: 999, h: 1, rot: 450 }, { id: 'p', kind: 'bomb', x: 1, y: 1, w: 1, h: 1, rot: 0 }, { id: 'q', kind: 'image', image: 'https://evil.example/x.png', x: 1, y: 1, w: 1, h: 1, rot: 0 }, { id: 'r', kind: 'image', image: '/api/uploads/abc-1', x: 1, y: 1, w: 2, h: 1, rot: 0 }], lights: [{ x: 2, y: 2, radius: 900, color: 'red' }], theme: 'lava' })!
  return c.openings.length === 0 && c.objects.length === 2 && c.objects[0].w === 40 && c.objects[0].rot === 90 && c.objects[1].image === '/api/uploads/abc-1' && c.lights[0].radius === 30 && c.lights[0].color === '#ffd9a0' && c.theme === 'stone'
})())
check('an opening that would run off the map is dropped', cleanDoc({ ...json(big), openings: [{ id: 'a', x: 8, y: 2, side: 'n', len: 9, kind: 'door' }] })!.openings.length === 0)
check('a picture path that climbs out of its folder is refused', cleanDoc({ ...json(big), objects: [{ id: 'z', kind: 'image', image: '/api/asset-packs/p/../../uploads/x.png', x: 1, y: 1, w: 1, h: 1, rot: 0 }] })!.objects.length === 0)
check('a document that does not fit is refused', cleanDoc(null) === null && cleanDoc({ ...json(big), floor: ['0'] }) === null && cleanDoc({ ...json(big), floor: big.floor.map((r) => r + 'x') }) === null && cleanDoc({ ...json(big), v: 3 }) === null)
check('missing terrain is filled in', cleanDoc({ ...json(big), terrain: undefined })!.terrain.length === big.rows)

// maps from the first editor open as they were
const v1 = {
  v: 1, cols: 10, rows: 8, theme: 'cave', floor: room.floor,
  doors: [{ x: 3, y: 2, side: 'n' }, { x: 2, y: 2, side: 'w', kind: 'secret' }],
  diag: [{ x1: 2, y1: 2, x2: 5, y2: 4 }],
  props: [{ x: 2, y: 2, kind: 'pillar', turn: 1 }, { x: 3, y: 3, kind: 'fire', turn: 0 }, { x: 4, y: 3, kind: 'picture', turn: 0, image: '/api/uploads/abc-123', size: 3 }, { x: 1, y: 1, kind: 'bomb', turn: 0 }],
  lights: [{ x: 3, y: 2, radius: 4, color: '#ffaa00' }],
}
const up = cleanDoc(v1)!
check('an old map is read: floor, theme, doors one cell wide and secret ones', up.v === 2 && up.theme === 'cave' && count(up) === 6 && up.openings.length === 2 && up.openings.every((o) => o.len === 1) && up.openings[1].kind === 'secret')
check('its props become objects in the middle of their cells, turned the same', up.objects.length === 3 && up.objects[0].x === 2.5 && up.objects[0].rot === 90 && up.objects[1].kind === 'fire-pit' && up.objects[2].kind === 'image' && up.objects[2].w === 3)
check('its diagonal walls are walls, its lights sit in the middle of their cells', up.walls.length === 1 && up.walls[0].kind === 'wall' && up.lights[0].x === 3.5)
check('and it plays as before: the old pillar makes no walls, the old fire no light', wallSegments(up, 10).length === wallSegments({ ...up, objects: [] }, 10).length && tableLights(up, 10, 5).length === 1)

// edges cut at an angle, or smooth
{
  const ends = (d: MapDoc) => { const m = new Map<string, number>(); for (const w of floorWalls(d)) for (const k of [`${w.x1},${w.y1}`, `${w.x2},${w.y2}`]) m.set(k, (m.get(k) ?? 0) + 1); return m }
  const closed = (d: MapDoc) => [...ends(d).values()].every((n) => n % 2 === 0)
  const diag = (d: MapDoc) => floorWalls(d).filter((w) => w.x1 !== w.x2 && w.y1 !== w.y2)
  const bend = paintCorridor(emptyDoc(12, 12), 2, 2, 6, 6, 1, '1')
  const cutBend = diag({ ...bend, edges: 'cut' })
  check('square edges run along the grid', diag(bend).length === 0)
  check('a corridor bends at 45 degrees: its outer corner cut and its inner corner filled', cutBend.length === 2 && cutBend.every((w) => Math.abs(w.x2 - w.x1) === Math.abs(w.y2 - w.y1)))
  check('a room keeps its square corners', diag({ ...paintRect(emptyDoc(12, 12), 2, 2, 6, 4, '1'), edges: 'cut' }).length === 0)
  const stairs: MapDoc = { ...emptyDoc(12, 12), floor: Array.from({ length: 12 }, (_, y) => (y >= 1 && y < 10 ? '1'.repeat(y + 1).padEnd(12, '0') : '0'.repeat(12))), edges: 'cut' }
  check('a stepped edge becomes one straight diagonal', diag(stairs).length === 1 && diag(stairs)[0].x2 - diag(stairs)[0].x1 >= 7)
  const cave: MapDoc = { ...paintBrush(paintBrush(emptyDoc(20, 20), 7, 8, 7, '1'), 12, 11, 5, '1'), edges: 'smooth' }
  check('smooth edges are many short lines', floorWalls(cave).length > 16 && diag(cave).length > floorWalls(cave).length / 2)
  check('cut and smooth walls close all round', closed({ ...bend, edges: 'cut' }) && closed(stairs) && closed(cave) && closed({ ...cave, edges: 'cut' }))
  const door = { id: 'd1', x: 6, y: 2, side: 'n' as const, len: 1, kind: 'door' as const }
  const withDoor: MapDoc = { ...bend, edges: 'cut', openings: [door] }
  check('a doorway is never cut away: walls meet both its ends', diag(withDoor).length === 0 && ends(withDoor).has('6,2') && ends(withDoor).has('7,2'))
  check('two cells touching at a corner stay two rooms', regionLoops(4, 4, (x, y) => (x === 1 && y === 1) || (x === 2 && y === 2), 'cut').length === 2)
  check('the edges are kept with the map, and nothing else is', cleanDoc(json({ ...bend, edges: 'smooth' }))?.edges === 'smooth' && cleanDoc(json({ ...bend, edges: 'wobbly' }))?.edges === undefined && !('edges' in cleanDoc(json(bend))!))
  check('the table gets the same walls as the picture', wallSegments({ ...bend, edges: 'cut' }, 10).filter((w) => w.x1 !== w.x2 && w.y1 !== w.y2).length === 2)
}

// the catalog
check('every object has a name, a known category, tags and a size', CATALOG.every((c) => c.name && (CATEGORIES as readonly string[]).includes(c.category) && c.tags.length >= 2 && c.w > 0 && c.h > 0))
check('object ids are unique', new Set(CATALOG.map((c) => c.id)).size === CATALOG.length)
check('every category has objects', CATEGORIES.every((cat) => CATALOG.some((c) => c.category === cat)))
check('the catalog is searched by name, category and tag', searchCatalog('barrel').some((c) => c.id === 'barrel') && searchCatalog('crypt').some((c) => c.id === 'sarcophagus') && searchCatalog('lighting').length >= 5 && searchCatalog('', 'Nature').every((c) => c.category === 'Nature') && searchCatalog('zzzz').length === 0)

// a dungeon made by itself still makes a usable map
const a = generateDungeon(40, 28, defaultOptions(7)).doc, b = generateDungeon(40, 28, defaultOptions(7)).doc
check('a generated dungeon survives cleaning and makes walls (scripts/test-dungeon.ts has the rest)', JSON.stringify(a.floor) === JSON.stringify(b.floor) && cleanDoc(json(a))?.objects.length === a.objects.length && wallSegments(a, 70).length > 10)

// the room key goes with the map: kept when the map is read, moved when it grows
{
  const d: MapDoc = { ...emptyDoc(10, 10), rooms: [{ n: 1, name: 'Hall', role: 'entrance', cells: [11, 12, 99], text: 'Dust.', notes: '' }] }
  const kept = cleanDoc(JSON.parse(JSON.stringify(d)))!
  check('a map read again keeps its rooms and their text', kept.rooms?.[0]?.text === 'Dust.' && kept.rooms[0].cells.length === 3 && kept.rooms[0].notes === undefined)
  const grown = resizeDoc(d, 12, 10, 2, 0)
  check('a map grown on the left moves the rooms with it', JSON.stringify(grown.rooms?.[0].cells) === JSON.stringify([15, 16, 119]), JSON.stringify(grown.rooms?.[0].cells))
  const cut = resizeDoc(d, 9, 9, 0, 0)
  check('cells cut off are dropped', JSON.stringify(cut.rooms?.[0].cells) === JSON.stringify([10, 11]), JSON.stringify(cut.rooms?.[0].cells))
  const r = generateDungeon(40, 30, { ...defaultOptions(7), rooms: [5, 6] })
  check('a generated dungeon writes its room key into the map', (r.doc.rooms?.length ?? 0) === r.rooms.length && r.doc.rooms!.every((x, i) => x.n === r.rooms[i].n && x.cells.length > 0))
}

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
