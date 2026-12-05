// npx esbuild scripts/test-picture.ts --bundle --platform=node --format=esm --outfile=$TEMP/pic.mjs && node $TEMP/pic.mjs
import { fitInside, needsPieces, pieceLimit, pieces } from '../web/src/tabletop/picture'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

check('the card limit is kept, but never above 8192 or below 1024', pieceLimit(4096) === 4096 && pieceLimit(16384) === 8192 && pieceLimit(512) === 1024 && pieceLimit(NaN) === 4096)
check('a picture the card holds is drawn whole', !needsPieces(4096, 3000, 4096) && !needsPieces(8000, 8000, 16384))
check('a larger one is cut', needsPieces(4097, 100, 4096) && needsPieces(100, 9000, 16384))
const p = pieces(10000, 5000, 4096)
check('pieces cover the picture row by row', p.length === 6 && p[0].x === 0 && p[1].x === 4096 && p[2].x === 8192 && p[2].w === 1808 && p[3].y === 4096 && p[3].h === 904)
const area = p.reduce((n, x) => n + x.w * x.h, 0)
check('without gaps or overlap', area === 10000 * 5000)
check('no piece is larger than asked', p.every((x) => x.w <= 4096 && x.h <= 4096))
check('an exact fit makes no empty pieces', pieces(8192, 4096, 4096).length === 2)
const f = fitInside(12000, 6000, 4096)
check('the small copy keeps its shape and fits', f.w === 4096 && f.h === 2048 && fitInside(100, 50, 4096).w === 100)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
