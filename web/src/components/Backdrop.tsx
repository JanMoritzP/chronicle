import { useEffect, useRef } from 'react'
import { pointer } from '../lib/depth'
import type { Backdrop as Kind } from '../themes'

// The live light behind a dark theme: one fragment shader on a full-window canvas, six moods (nebula, cave caustics, firelight,
// flowing ink, aurora, mist). It draws at a quarter of the pixels and at most 30 frames a second, stops while the window is hidden
// or the tabletop is open, and draws a single frame at the Still atmosphere. Colours come from the theme (--bg, --amb-1, --amb-2),
// and the pointer is the light the glass panels in front of it are lit by. Without WebGL nothing is drawn and <html> never gets
// data-backdrop-live, which is what makes the panels translucent, so they stay solid.

const MODES: Kind[] = ['nebula', 'caustic', 'fire', 'ink', 'aurora', 'mist']

const VERT = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }'
const FRAG = `precision mediump float;
uniform vec2 uRes; uniform float uTime; uniform float uMode; uniform vec2 uMouse; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uBg;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.02 + vec2(1.7, 9.2); a *= .5; } return v; }
float star(vec2 p, float s, float t) {
  vec2 g = floor(p * s), f = fract(p * s) - .5; float h = hash(g);
  float d = length(f + (vec2(hash(g + 1.), hash(g + 2.)) - .5) * .6);
  return step(.94, h) * smoothstep(.13, .0, d) * (.5 + .5 * sin(t * (1. + h * 3.) + h * 40.));
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes; float asp = uRes.x / uRes.y;
  vec2 p = vec2((uv.x - .5) * asp, uv.y - .5);
  vec2 m = vec2((uMouse.x - .5) * asp, .5 - uMouse.y);
  float t = uTime;
  // calmer in the middle, where the text is
  float edge = smoothstep(.12, .85, length(vec2((uv.x - .5) * 1.1, (uv.y - .5) * .9)));
  float calm = .3 + .7 * edge;
  vec3 col = uBg;
  if (uMode < .5) {
    vec2 q = p * 1.6; vec2 w = vec2(fbm(q + t * .03), fbm(q + vec2(5.2, 1.3) - t * .025));
    float n = fbm(q + 2.2 * w);
    col += mix(uC1, uC2, smoothstep(.3, .8, fbm(q * 1.3 - w))) * pow(n, 2.2) * .6 * calm;
    col += uC2 * (star(p + m * .02, 46., t) + star(p + m * .04, 80., t * 1.3) * .7) * .9;
  } else if (uMode < 1.5) {
    vec2 q = p * 3.; float a = fbm(q + vec2(t * .05, -t * .04)); float b = fbm(q * 1.4 - a * 1.5 + t * .03);
    float r = pow(1. - abs(2. * b - 1.), 6.);
    col += uC1 * r * .6 * calm + uC2 * pow(a, 3.) * .28 * calm + uC1 * smoothstep(.6, -.5, p.y) * .1;
  } else if (uMode < 2.5) {
    float flick = .86 + .14 * sin(t * 7. + sin(t * 13.) * 2.);
    float n = fbm(vec2(p.x * 2.4, p.y * 1.7 - t * .35));
    float plume = smoothstep(.6, -.5, p.y + (n - .5) * .55) * smoothstep(1.2, .1, abs(p.x) * .9);
    col += mix(uC2, uC1, smoothstep(-.5, .3, p.y)) * plume * .55 * flick * (.45 + .55 * edge) + uC1 * pow(n, 3.) * .12 * calm;
  } else if (uMode < 3.5) {
    vec2 q = p * 1.8; vec2 w = vec2(fbm(q + t * .04), fbm(q + 3.1 - t * .03));
    vec2 w2 = vec2(fbm(q + 3. * w + t * .02), fbm(q + 3. * w + 7.));
    float f = fbm(q + 3. * w2);
    float vein = smoothstep(.48, .5, f) - smoothstep(.52, .57, f);
    col += mix(uC1, uC2, w.x) * (f * f * .26 + vein * .38) * calm;
  } else if (uMode < 4.5) {
    float x = p.x * 2.;
    float curtain = sin(x * 3. + t * .15 + fbm(vec2(x * 1.5, t * .05)) * 4.) * .5 + .5;
    float band = smoothstep(-.15, .4, p.y) * smoothstep(.62, .15, p.y);
    col += mix(uC1, uC2, curtain) * band * pow(curtain, 1.4) * (.6 + .4 * fbm(vec2(x * 3., p.y * 2. - t * .05))) * .6;
    col += uC2 * star(p + m * .03, 60., t) * .8;
  } else {
    vec2 q = p * 2.; float fog = fbm(q + vec2(t * .03, 0.)) * fbm(q * 1.7 - vec2(0., t * .02));
    col += uC2 * fog * .45 * calm;
    float ang = atan(p.y - .7, p.x + .6);
    float rays = pow(.5 + .5 * sin(ang * 14. + fbm(vec2(ang * 3., t * .05)) * 3.), 3.) * smoothstep(1.5, .1, length(p - vec2(-.6, .7)));
    col += uC1 * rays * .18 * calm;
  }
  // the pointer's light
  col += mix(uC1, vec3(1.), .25) * .13 / (1. + 14. * dot(p - m, p - m));
  gl_FragColor = vec4(min(col, vec3(1.)), 1.);
}`

/** Any CSS colour, as 0 to 1 channels: --amb-2 of a custom theme is a color-mix(), which only a real element resolves. */
function colour(probe: HTMLElement, name: string, fallback: [number, number, number]): [number, number, number] {
  probe.style.color = `var(${name})`
  const v = getComputedStyle(probe).color
  const n = (v.match(/-?\d*\.?\d+/g) ?? []).map(Number)
  if (n.length < 3) return fallback
  return v.startsWith('color(') ? [n[0], n[1], n[2]] : [n[0] / 255, n[1] / 255, n[2] / 255]
}

export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const root = document.documentElement
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' })
    if (!gl) return
    const compile = (type: number, src: string) => { const sh = gl.createShader(type)!; gl.shaderSource(sh, src); gl.compileShader(sh); return sh }
    const prog = gl.createProgram()!
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return
    gl.useProgram(prog)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'a')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const u = (n: string) => gl.getUniformLocation(prog, n)
    const [uRes, uTime, uMode, uMouse, uC1, uC2, uBg] = ['uRes', 'uTime', 'uMode', 'uMouse', 'uC1', 'uC2', 'uBg'].map(u)
    const probe = document.createElement('span')
    probe.style.display = 'none'
    document.body.appendChild(probe)

    let mode = -1, c1: [number, number, number] = [1, 1, 1], c2: [number, number, number] = [1, 1, 1], bg: [number, number, number] = [0, 0, 0]
    let raf = 0, last = 0
    const t0 = performance.now()

    const refresh = () => {
      const kind = root.dataset.backdrop as Kind | undefined
      mode = kind ? MODES.indexOf(kind) : -1
      if (mode < 0) { delete root.dataset.backdropLive; return }
      c1 = colour(probe, '--amb-1', [1, 1, 1]); c2 = colour(probe, '--amb-2', [1, 1, 1]); bg = colour(probe, '--bg', [0, 0, 0])
      const scale = 0.5
      const w = Math.max(2, Math.round(window.innerWidth * scale)), h = Math.max(2, Math.round(window.innerHeight * scale))
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h) }
      root.dataset.backdropLive = '1'
      draw(performance.now())
    }
    const still = () => root.dataset.atmosphere === 'still' || matchMedia('(prefers-reduced-motion: reduce)').matches
    const draw = (now: number) => {
      if (mode < 0 || document.querySelector('.tt-bar')) return
      gl.uniform2f(uRes, canvas.width, canvas.height)
      gl.uniform1f(uTime, still() ? 14 : (now - t0) / 1000 + 14)
      gl.uniform1f(uMode, mode)
      gl.uniform2f(uMouse, pointer.x, pointer.y)
      gl.uniform3f(uC1, ...c1); gl.uniform3f(uC2, ...c2); gl.uniform3f(uBg, ...bg)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (document.hidden || mode < 0 || still() || now - last < 33) return
      last = now
      draw(now)
    }
    refresh()
    raf = requestAnimationFrame(loop)
    window.addEventListener('chronicle-look', refresh)
    window.addEventListener('resize', refresh)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('chronicle-look', refresh)
      window.removeEventListener('resize', refresh)
      delete root.dataset.backdropLive
      probe.remove()
    }
  }, [])
  return <canvas ref={ref} className="backdrop" aria-hidden="true" />
}
