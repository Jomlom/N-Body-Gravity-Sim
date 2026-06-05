// main
// entry point, ties everything together
// settings, camera state, input handlers, tick loop

import { initRenderer } from './renderer.js'
import { initStarfield, genStarfield } from './starfield.js'
import { makeGalaxy, randomVividHue, theme } from './galaxy.js'

const canvas = document.getElementById('c')
canvas.width  = window.innerWidth
canvas.height = window.innerHeight
let W = canvas.width, H = canvas.height
let PX_SCALE = Math.min(W, H) / 1080

const gl = canvas.getContext('webgl2')
if (!gl) { alert('webgl2 not supported, try chrome or firefox'); throw 0 }
if (!gl.getExtension('EXT_color_buffer_float')) { alert('float textures not supported'); throw 0 }
gl.getExtension('OES_texture_float_linear')

const DT    = 0.0008
const SOFT2 = 0.002
const G     = 1.0

// body count options as powers of two
// tw and th are texture dimensions where tw * th = n
const BODY_OPTIONS = [
  { N:   2048, TW:  64, TH:  32 },
  { N:   4096, TW: 128, TH:  32 },
  { N:   8192, TW: 128, TH:  64 },
  { N:  16384, TW: 256, TH:  64 },
  { N:  32768, TW: 256, TH: 128 },
  { N:  65536, TW: 256, TH: 256 },
  { N: 131072, TW: 512, TH: 256 },
]

// default to 16384
let activeCfg  = BODY_OPTIONS[3]
let pendingCfg = BODY_OPTIONS[3]

// colour options, null means random each reset
const COLOUR_OPTIONS = [
  { label: 'random',  hue: null },
  { label: 'purple',  hue: 270  },
  { label: 'blue',    hue: 220  },
  { label: 'cyan',    hue: 185  },
  { label: 'green',   hue: 130  },
  { label: 'yellow',  hue:  55  },
  { label: 'orange',  hue:  30  },
  { label: 'red',     hue:   0  },
  { label: 'pink',    hue: 320  },
]

let pendingHue  = null   // null means random
let appliedHue  = null   // what hue was used for the current galaxy
let settingsDirty = false

// pending changes hint
const hint = document.getElementById('pending-hint')

function checkDirty() {
  // settings are dirty if either body count or colour differs from what is currently running
  const nDirty   = pendingCfg.N !== activeCfg.N
  // for colour: active hue is whatever theme.hueBase is, pending null means random
  // we track the last applied hue separately to compare against
  const hueDirty = pendingHue !== appliedHue
  settingsDirty = nDirty || hueDirty
  hint.style.opacity = settingsDirty ? '1' : '0'
}

function markDirty() { checkDirty() }

// body count slider
const bodySlider  = document.getElementById('bodyslider')
const bodyValEl   = document.getElementById('bodyval')
bodySlider.min    = 0
bodySlider.max    = BODY_OPTIONS.length - 1
bodySlider.value  = 3  // 16384
bodySlider.step   = 1

function updateBodySlider() {
  pendingCfg = BODY_OPTIONS[parseInt(bodySlider.value)]
  bodyValEl.textContent = pendingCfg.N.toLocaleString()
}
bodySlider.addEventListener('input', () => { pendingCfg = BODY_OPTIONS[parseInt(bodySlider.value)]; bodyValEl.textContent = pendingCfg.N.toLocaleString(); checkDirty() })
updateBodySlider()

// colour dropdown
const colourSelect = document.getElementById('colourselect')
COLOUR_OPTIONS.forEach((opt, i) => {
  const el = document.createElement('option')
  el.value = i
  el.textContent = opt.label
  colourSelect.appendChild(el)
})
colourSelect.addEventListener('change', () => {
  pendingHue = COLOUR_OPTIONS[parseInt(colourSelect.value)].hue
  checkDirty()
})

// speed slider
const speedSlider = document.getElementById('speed')
const speedVal    = document.getElementById('speedval')
let dtMult     = 0.20
let autoRotate = false

function updateSpeed() {
  const v = parseInt(speedSlider.value)
  dtMult = v * 0.05
  speedVal.textContent = dtMult.toFixed(2) + 'x'
  autoRotate = v === 0
}
speedSlider.value = 4
speedSlider.addEventListener('input', updateSpeed)
updateSpeed()

// init renderer with default body count
let { N, TW, TH } = activeCfg
let renderer  = initRenderer(gl, N, TW, TH, W, H, PX_SCALE, DT, SOFT2, G)
let starfield = initStarfield(gl, PX_SCALE, W, H)

// set starting hue and generate first galaxy
theme.hueBase = 270  // purple on first load
let currentGalaxy = makeGalaxy(N, SOFT2, G)
renderer.loadGalaxy(currentGalaxy)
document.getElementById('bodycount').textContent = N.toLocaleString()

// camera state
let rotXVal = 0, rotYVal = -0.5, zoom = 1.2
let rotVel  = 0
const ROT_SPEED = 0.00018

// galaxy fade
let fadeAlpha = 1.0, fadingOut = false, pendingReset = false

// starfield fade
let sfAlpha = 1.0, sfFadingOut = false, sfPendingRegen = false

// drag rotate
let drag = false, lx = 0, ly = 0
canvas.addEventListener('mousedown',  e => { drag=true; lx=e.clientX; ly=e.clientY })
window.addEventListener('mouseup',    () => drag=false)
window.addEventListener('mousemove',  e => {
  if (!drag) return
  rotYVal += (e.clientX-lx)*0.005; lx=e.clientX
  rotXVal += (e.clientY-ly)*0.005; ly=e.clientY
})
canvas.addEventListener('wheel', e => {
  zoom *= 1 - e.deltaY*0.001
  zoom = Math.max(0.05, Math.min(8.0, zoom))
}, { passive: true })

// double click: apply pending settings then fade to new galaxy
canvas.addEventListener('dblclick', () => {
  if (fadingOut) return

  // if body count changed, rebuild renderer entirely with new texture dimensions
  // galaxy data cant be preserved across a body count change so this is a full restart
  if (pendingCfg.N !== activeCfg.N) {
    activeCfg = pendingCfg
    N = activeCfg.N; TW = activeCfg.TW; TH = activeCfg.TH
    renderer  = initRenderer(gl, N, TW, TH, W, H, PX_SCALE, DT, SOFT2, G)
    document.getElementById('bodycount').textContent = N.toLocaleString()
  }

  // apply pending hue
  if (pendingHue !== null) {
    theme.hueBase = pendingHue
  } else {
    theme.hueBase = randomVividHue()
  }
  appliedHue = pendingHue

  settingsDirty = false
  hint.style.opacity = '0'

  fadingOut   = true
  sfFadingOut = true
  pendingReset = false
})

// detect mobile once
const isMobile = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0)

// update hint text based on device (inline script already set these, this is a fallback)
if (isMobile) {
  document.getElementById('hint').textContent = 'drag to rotate  |  pinch to zoom  |  double tap to reset'
  document.getElementById('pending-hint').textContent = 'double tap to apply changes'
}

// touch — single finger rotate, two finger pinch zoom, double tap reset
let t0x=0, t0y=0
let lastTapTime = 0
let pinchDist0 = null

function getTouchDist(e) {
  const dx = e.touches[0].clientX - e.touches[1].clientX
  const dy = e.touches[0].clientY - e.touches[1].clientY
  return Math.sqrt(dx*dx + dy*dy)
}

canvas.addEventListener('touchstart', e => {
  e.preventDefault()
  if (e.touches.length === 2) {
    // starting a pinch — stop drag rotate
    drag = false
    pinchDist0 = getTouchDist(e)
  } else if (e.touches.length === 1) {
    pinchDist0 = null
    drag = true
    t0x = e.touches[0].clientX
    t0y = e.touches[0].clientY

    // double tap detection
    const now = Date.now()
    if (now - lastTapTime < 300) {
      // fire the same logic as dblclick
      if (!fadingOut) {
        if (pendingCfg.N !== activeCfg.N) {
          activeCfg = pendingCfg
          N = activeCfg.N; TW = activeCfg.TW; TH = activeCfg.TH
          renderer = initRenderer(gl, N, TW, TH, W, H, PX_SCALE, DT, SOFT2, G)
          document.getElementById('bodycount').textContent = N.toLocaleString()
        }
        if (pendingHue !== null) {
          theme.hueBase = pendingHue
        } else {
          theme.hueBase = randomVividHue()
        }
        appliedHue = pendingHue
        settingsDirty = false
        hint.style.opacity = '0'
        fadingOut    = true
        sfFadingOut  = true
        pendingReset = false
      }
      lastTapTime = 0
    } else {
      lastTapTime = now
    }
  }
}, { passive: false })

canvas.addEventListener('touchend', e => {
  if (e.touches.length < 2) pinchDist0 = null
  if (e.touches.length === 0) drag = false
}, { passive: false })

canvas.addEventListener('touchmove', e => {
  e.preventDefault()
  if (e.touches.length === 2 && pinchDist0 !== null) {
    // pinch zoom
    const dist = getTouchDist(e)
    const scale = dist / pinchDist0
    zoom = Math.max(0.05, Math.min(8.0, zoom * scale))
    pinchDist0 = dist
  } else if (e.touches.length === 1 && drag) {
    // single finger rotate
    rotYVal += (e.touches[0].clientX - t0x) * 0.005; t0x = e.touches[0].clientX
    rotXVal += (e.touches[0].clientY - t0y) * 0.005; t0y = e.touches[0].clientY
  }
}, { passive: false })

// live resize, only recreates screen targets, galaxy state is unaffected
window.addEventListener('resize', () => {
  canvas.width  = window.innerWidth
  canvas.height = window.innerHeight
  W = canvas.width; H = canvas.height
  PX_SCALE = Math.min(W, H) / 1080
  renderer.resize(W, H, PX_SCALE)
})

let frameCount = 0

function tick() {
  requestAnimationFrame(tick)
  frameCount++

  const targetVel = autoRotate ? ROT_SPEED : 0
  rotVel += (targetVel - rotVel) * 0.04
  rotYVal += rotVel

  const FADE_SPEED = 0.055
  if (fadingOut) {
    fadeAlpha = Math.max(0, fadeAlpha - FADE_SPEED)
    if (fadeAlpha === 0 && !pendingReset) {
      currentGalaxy = makeGalaxy(N, SOFT2, G)
      renderer.loadGalaxy(currentGalaxy)
      pendingReset = true
      fadingOut    = false
    }
  } else if (pendingReset) {
    fadeAlpha = Math.min(1, fadeAlpha + FADE_SPEED)
    if (fadeAlpha >= 1) pendingReset = false
  }

  const SF_SPEED = 0.04
  if (sfFadingOut) {
    sfAlpha = Math.max(0, sfAlpha - SF_SPEED)
    if (sfAlpha === 0) {
      genStarfield()
      sfFadingOut    = false
      sfPendingRegen = true
    }
  } else if (sfPendingRegen) {
    sfAlpha = Math.min(1, sfAlpha + SF_SPEED)
    if (sfAlpha >= 1) sfPendingRegen = false
  }

  renderer.frame(
    dtMult, rotXVal, rotYVal, zoom, fadeAlpha,
    (sfFBO) => starfield.draw(rotXVal, rotYVal, frameCount, sfAlpha, sfFBO)
  )
}

tick()