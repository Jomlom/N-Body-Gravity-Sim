// starfield
// distant background stars that move with camera rotation but not zoom
// they live on a unit sphere so rotating the camera shifts them correctly
// zoom changes the view distance but not the direction so stars stay fixed

import { mkProg } from './gl-utils.js'
import { SF_VS, SF_FS } from './shaders.js'

const NSTARS   = 2048
const SF_FLOATS = 7  // ndc xy, size, opacity, rgb

const starDirs   = new Float32Array(NSTARS * 3)  // unit sphere direction per star
const starProps  = new Float32Array(NSTARS * 4)  // size, base opacity, twinkle speed, twinkle phase
const starColour = new Float32Array(NSTARS * 3)  // rgb tint

// regenerate all star directions and properties
// called on init and on double click reset
export function genStarfield() {
  for (let s = 0; s < NSTARS; s++) {
    // uniform distribution on sphere via rejection sampling
    let x, y, z, len
    do {
      x = Math.random()*2-1; y = Math.random()*2-1; z = Math.random()*2-1
      len = Math.sqrt(x*x + y*y + z*z)
    } while (len > 1 || len < 0.001)
    starDirs[s*3+0] = x/len; starDirs[s*3+1] = y/len; starDirs[s*3+2] = z/len

    starProps[s*4+0] = 1.5 + Math.random() * 1.4    // size
    starProps[s*4+1] = 0.1 + Math.random() * 0.2    // base opacity
    starProps[s*4+2] = 0.011 + Math.random() * 0.01  // twinkle speed, very slow
    starProps[s*4+3] = Math.random() * Math.PI * 2   // twinkle phase offset

    // mostly white with occasional warm or cool tint
    const tint = Math.random()
    if (tint < 0.15) {
      starColour[s*3+0]=0.85; starColour[s*3+1]=0.90; starColour[s*3+2]=1.00
    } else if (tint < 0.28) {
      starColour[s*3+0]=1.00; starColour[s*3+1]=0.90; starColour[s*3+2]=0.75
    } else {
      starColour[s*3+0]=0.95; starColour[s*3+1]=0.95; starColour[s*3+2]=0.95
    }
  }
}

export function initStarfield(gl, pxScale, W, H) {
  genStarfield()
  const sfVAO = gl.createVertexArray()
  const sfProg = mkProg(gl, SF_VS, SF_FS)
  const vboBuf = gl.createBuffer()
  const vboData = new Float32Array(NSTARS * SF_FLOATS)

  // project all star sphere directions onto screen ndc using rotation only
  // zoom is excluded because stars are at infinity and dont move with distance
  function updateVBO(rx, ry, time, sfAlpha) {
    const cx = Math.cos(rx), sx = Math.sin(rx)
    const cy = Math.cos(ry), sy = Math.sin(ry)
    const fov = Math.PI / 3.2
    const aspect = W / H
    const f = 1 / Math.tan(fov / 2)

    let count = 0
    for (let s = 0; s < NSTARS; s++) {
      const dx = starDirs[s*3+0], dy = starDirs[s*3+1], dz = starDirs[s*3+2]

      // apply roty then rotx to the star direction vector
      const rx1 = dx*cy + dz*sy
      const ry1 = dy
      const rz1 = -dx*sy + dz*cy
      const vx  = rx1
      const vy  = ry1*cx - rz1*sx
      const vz  = ry1*sx + rz1*cx

      // skip stars behind the camera
      if (vz >= -0.1) continue

      const ndcX = (vx / -vz) * (f / aspect)
      const ndcY = (vy / -vz) * f
      if (ndcX < -1.2 || ndcX > 1.2 || ndcY < -1.2 || ndcY > 1.2) continue

      // gentle sine wave twinkle using per star speed and phase
      const twinkle = 1.0 + 0.28 * Math.sin(time * starProps[s*4+2] + starProps[s*4+3])
      const op = starProps[s*4+1] * twinkle * sfAlpha
      const sz = starProps[s*4+0] * pxScale

      const b = count * SF_FLOATS
      vboData[b+0] = ndcX; vboData[b+1] = ndcY
      vboData[b+2] = sz;   vboData[b+3] = op
      vboData[b+4] = starColour[s*3+0]
      vboData[b+5] = starColour[s*3+1]
      vboData[b+6] = starColour[s*3+2]
      count++
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, vboBuf)
    gl.bufferData(gl.ARRAY_BUFFER, vboData, gl.DYNAMIC_DRAW)
    return count
  }

  function draw(rx, ry, time, sfAlpha, targetFBO) {
    const count = updateVBO(rx, ry, time, sfAlpha)
    if (count === 0) return

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO)
    gl.useProgram(sfProg)

    gl.bindVertexArray(sfVAO)
    gl.bindBuffer(gl.ARRAY_BUFFER, vboBuf)
    const stride   = SF_FLOATS * 4
    const aPosSize = gl.getAttribLocation(sfProg, 'a_posSize')
    const aCol     = gl.getAttribLocation(sfProg, 'a_col')
    gl.enableVertexAttribArray(aPosSize)
    gl.vertexAttribPointer(aPosSize, 4, gl.FLOAT, false, stride, 0)
    gl.enableVertexAttribArray(aCol)
    gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, stride, 16)

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.drawArrays(gl.POINTS, 0, count)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(null)
  }

  return { draw }
}