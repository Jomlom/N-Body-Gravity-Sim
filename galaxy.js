// galaxy
// generates starting positions velocities and colours for all particles
// called once at startup and again on each double click reset

import { randn } from './gl-utils.js'

// convert hsl to rgb, inputs are h in degrees s and l in percent
function hslToRgb(h, s, l) {
  s /= 100; l /= 100
  const k = n => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0), f(8), f(4)]
}

// colour theme state, exported as an object so main can mutate it on reset
export const theme = { hueBase: 270 }

// pick a new vivid hue that is noticeably different from the last one
export function randomVividHue() {
  let h
  do { h = Math.floor(Math.random() * 360) }
  while (Math.abs(h - theme.hueBase) < 40 || Math.abs(h - theme.hueBase) > 320)
  return h
}

export function makeGalaxy(N, SOFT2, G) {
  const pos = new Float32Array(N * 4)
  const vel = new Float32Array(N * 4)
  const col = new Float32Array(N * 4)

  // bh mass needs to dominate the total disc mass so orbits stay keplerian
  // star mass times N gives total disc mass around 6.5 vs bh at 40
  const BH_MASS   = 40.0
  const STAR_MASS = 0.0008
  const DISC_MASS = (N - 1) * STAR_MASS
  const R_SCALE   = 0.9

  // bh sits at texel 0,0, position origin, pinned by the force and integrate shaders
  pos[3] = BH_MASS
  col[0] = 5.5; col[1] = 1.0; col[2] = 0.98; col[3] = 1.0

  // arm structure parameters randomised per galaxy
  // arms wind in the trailing direction relative to ccw rotation
  // trailing means angle decreases as radius increases
  const numArms   = 2 + Math.floor(Math.random() * 3)
  const armTwist  = 1.6 + Math.random() * 1.4
  const armAngles = Array.from({length: numArms}, () => Math.random() * Math.PI * 2)
  const armWidths = Array.from({length: numArms}, () => 0.18 + Math.random() * 0.25)

  // clumps are placed along arm curves so clumpiness and arm shape reinforce each other
  const numClumps  = 30 + Math.floor(Math.random() * 40)
  const clumpSzMin = 0.04 + Math.random() * 0.06
  const clumpSzRng = 0.08 + Math.random() * 0.20
  const clumpOnArm = 0.70 + Math.random() * 0.25

  const clumps = []
  for (let c = 0; c < numClumps; c++) {
    let cr, ct
    if (Math.random() < clumpOnArm) {
      // place clump at a point on a random arm curve
      const u = Math.random()
      cr = Math.max(0.3, -R_SCALE * Math.log(1 - u * 0.94))
      cr = Math.min(cr, 4.5)
      const a = Math.floor(Math.random() * numArms)
      const windAngle = armAngles[a] - armTwist * Math.log(cr * 2.5 + 1.0)
      ct = windAngle + randn(0, armWidths[a] * 0.5)
    } else {
      // random disc clump for background texture
      const u = Math.random()
      cr = Math.max(0.08, -R_SCALE * Math.log(1 - u * 0.96))
      cr = Math.min(cr, 4.5)
      ct = Math.random() * Math.PI * 2
    }
    clumps.push({ r: cr, t: ct, size: clumpSzMin + Math.random() * clumpSzRng })
  }

  // most stars spawn near clumps since clumps trace arms
  // the remaining fraction fills the disc smoothly
  const clumpBias = 0.80 + Math.random() * 0.15

  // 20 degree physical slant baked into particle positions and velocities
  // not a camera trick, so dragging rotates around the slanted galaxy naturally
  const SLANT = 20 * Math.PI / 180
  const cs = Math.cos(SLANT), ss = Math.sin(SLANT)

  // theme colours computed once outside the loop
  const [hr, hg, hb]     = hslToRgb(theme.hueBase, 95, 48)
  const [lr, lg, lb]     = hslToRgb(theme.hueBase, 75, 68)
  const [a1r, a1g, a1b]  = hslToRgb((theme.hueBase + 120) % 360, 90, 55)
  const [a2r, a2g, a2b]  = hslToRgb((theme.hueBase + 210) % 360, 88, 52)
  const [a3r, a3g, a3b]  = hslToRgb((theme.hueBase +  60) % 360, 85, 60)

  const hotHue = (theme.hueBase - 30 + 360) % 360
  const [xr, xg, xb] = hslToRgb(hotHue, 100, 62)

  for (let i = 1; i < N; i++) {
    let rC, thetaFinal, clumpDensity = 0

    if (Math.random() < clumpBias) {
      const cl = clumps[Math.floor(Math.random() * clumps.length)]
      const cx = cl.r * Math.cos(cl.t) + randn(0, cl.size)
      const cz = cl.r * Math.sin(cl.t) + randn(0, cl.size)
      rC = Math.sqrt(cx * cx + cz * cz)
      thetaFinal = Math.atan2(cz, cx)
      clumpDensity = Math.max(0, 1 - cl.size / 0.25)
    } else {
      const u = Math.random()
      rC = Math.min(-R_SCALE * Math.log(1 - u * 0.96), 4.5)
      thetaFinal = Math.random() * Math.PI * 2
    }

    // soft inner exclusion zone, probabilistic rejection so no hard ring forms
    const CORE_R = 0.18
    if (rC < CORE_R) {
      const accept = (rC / CORE_R) * (rC / CORE_R)
      if (Math.random() > accept) {
        const u = Math.random()
        rC = CORE_R + (-R_SCALE * Math.log(1 - u * 0.96)) * 0.3
        rC = Math.min(rC, 4.5)
        thetaFinal = Math.random() * Math.PI * 2
        clumpDensity = 0
      }
    }
    rC = Math.max(0.06, rC)

    // halo stars are a small fraction scattered above and below the disc
    const isHalo   = Math.random() < 0.06
    const diskThick = isHalo ? rC * 0.45 : rC * 0.09 + 0.04

    const px0 = rC * Math.cos(thetaFinal)
    const pz0 = rC * Math.sin(thetaFinal)
    const py0 = rC < 0.4 ? randn(0, rC * 0.04) : randn(0, diskThick)

    // apply the slant rotation to position
    const px = px0
    const py = py0 * cs - pz0 * ss
    const pz = py0 * ss + pz0 * cs

    pos[i*4+0] = px; pos[i*4+1] = py; pos[i*4+2] = pz; pos[i*4+3] = STAR_MASS

    // keplerian circular velocity using enclosed mass at this radius
    // accounts for disc self gravity so vcirc matches the actual force the star feels
    const r3D   = Math.sqrt(px*px + py*py + pz*pz)
    const xR    = r3D / R_SCALE
    const mDisc = DISC_MASS * (1 - Math.exp(-xR) * (1 + xR))
    const mEnc  = BH_MASS + mDisc
    const d2    = r3D * r3D + SOFT2
    const vCirc = Math.sqrt(G * mEnc * r3D * r3D / (d2 * Math.sqrt(d2)))
    const sigma = vCirc * 0.012

    // tangential velocity in xz plane for ccw orbit plus tiny gaussian noise in all axes
    const vx0 = -Math.sin(thetaFinal) * vCirc + randn(0, sigma)
    const vy0 =                                  randn(0, sigma * 0.5)
    const vz0 =  Math.cos(thetaFinal) * vCirc + randn(0, sigma)

    // apply same slant rotation to velocity so orbit stays in the slanted disc plane
    vel[i*4+0] = vx0
    vel[i*4+1] = vy0 * cs - vz0 * ss
    vel[i*4+2] = vy0 * ss + vz0 * cs
    vel[i*4+3] = 0

    // render size from log normal so most stars are small with occasional larger ones
    const logSz     = randn(1.0, 0.5)
    const renderSize = Math.max(0.4, Math.min(5.0, Math.exp(logSz) * 0.52))

    const radT     = Math.min(rC / 2.5, 1.0)
    const sc       = () => (Math.random() - 0.5) * 0.10
    const specRoll = Math.random()
    let cr, cg, cb

    if (isHalo) {
      // old halo stars dimly tinted toward the theme colour
      cr = hr * 0.60 + 0.15 + sc()
      cg = hg * 0.55 + 0.10 + sc()
      cb = hb * 0.50 + 0.08 + sc()
    } else if (rC < 0.5) {
      cr = hr * 0.85 + 0.15 + sc()
      cg = hg * 0.85 + 0.12 + sc()
      cb = hb * 0.85 + 0.10 + sc()
    } else {
      // disc interpolates between muted theme colour and lighter version based on clump density
      const fade  = 1.0 - radT * 0.12
      cr = hr * fade + (lr - hr * fade) * clumpDensity + sc()
      cg = hg * fade + (lg - hg * fade) * clumpDensity + sc()
      cb = hb * fade + (lb - hb * fade) * clumpDensity + sc()

      // small chance of accent colour or white hot speck for variety
      if      (specRoll < 0.018) { cr = a1r+sc(); cg = a1g+sc(); cb = a1b+sc() }
      else if (specRoll < 0.033) { cr = a2r+sc(); cg = a2g+sc(); cb = a2b+sc() }
      else if (specRoll < 0.046) { cr = a3r+sc(); cg = a3g+sc(); cb = a3b+sc() }
      else if (specRoll < 0.062) { const w=0.85+Math.random()*0.15; cr=w+sc(); cg=w+sc(); cb=w+sc() }
      else if (specRoll < 0.074) { cr=0.95+sc(); cg=0.90+sc(); cb=0.70+sc() }
    }

    // two-zone core 'heating' keyed to the galaxy colour
    const warmT  = Math.max(0, 1 - rC / 0.55)
    const whiteT = Math.max(0, 1 - rC / 0.15)
    // pull toward hot hue colour across the warm zone
    cr = cr + (xr - cr) * warmT * 0.75
    cg = cg + (xg - cg) * warmT * 0.75
    cb = cb + (xb - cb) * warmT * 0.75
    // then bleach to white only in the very centre
    cr = cr + (1.0 - cr) * whiteT
    cg = cg + (1.0 - cg) * whiteT
    cb = cb + (1.0 - cb) * whiteT
    // boost particle size at centre for stronger bloom glow
    const coreBoom = 1 + warmT * 2.0 + whiteT * 2.5
    const bs = (0.90 + renderSize * 0.14) * coreBoom
    col[i*4+0] = renderSize * coreBoom
    col[i*4+1] = Math.max(0, cr) * bs
    col[i*4+2] = Math.max(0, cg) * bs
    col[i*4+3] = Math.max(0, cb) * bs
  }

  return { pos, vel, col }
}