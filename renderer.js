// renderer
// gpu pipeline: physics ping pong, particle draw, bloom, composite
// render targets are separated into screen-size (resizable) and physics-size (fixed)
// resize() recreates only the screen targets leaving galaxy state untouched

import { mkProg, mkF32Tex, mkRGBATex, mkFBO, setTex, u1f, u1i, u2f, uM4, persp, mul, mRotX, mRotY, trans } from './gl-utils.js'
import { QUAD_VS, FORCE_FS, INTEG_FS, PART_VS, PART_FS, BLUR_FS, COMP_FS } from './shaders.js'

export function initRenderer(gl, N, TW, TH, initialW, initialH, initialPxScale, DT, SOFT2, G) {
  // compile programs once, they never need to change
  const forceProg = mkProg(gl, QUAD_VS, FORCE_FS)
  const integProg = mkProg(gl, QUAD_VS, INTEG_FS)
  const partProg  = mkProg(gl, PART_VS, PART_FS)
  const blurProg  = mkProg(gl, QUAD_VS, BLUR_FS)
  const compProg  = mkProg(gl, QUAD_VS, COMP_FS)

  // quad vao isolates attrib state so starfield draws cant corrupt it
  const quadVAO = gl.createVertexArray()
  gl.bindVertexArray(quadVAO)
  const qBuf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, qBuf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW)
  const quadLocs = [forceProg, integProg, blurProg, compProg].map(p => gl.getAttribLocation(p, 'a_pos'))
  gl.bindVertexArray(null)

  function drawQuad(progIdx) {
    gl.bindVertexArray(quadVAO)
    gl.bindBuffer(gl.ARRAY_BUFFER, qBuf)
    const loc = quadLocs[progIdx]
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(null)
  }

  // physics textures are fixed size and never change on resize
  // galaxy state lives here and survives resizes intact
  let posTex = [mkF32Tex(gl, TW, TH, null), mkF32Tex(gl, TW, TH, null)]
  let velTex = [mkF32Tex(gl, TW, TH, null), mkF32Tex(gl, TW, TH, null)]
  let posFBO = [mkFBO(gl, posTex[0]), mkFBO(gl, posTex[1])]
  let velFBO = [mkFBO(gl, velTex[0]), mkFBO(gl, velTex[1])]
  let colTex = null
  let ping = 0

  // screen-size render targets, recreated on resize
  // using let so resize can replace them
  let W, H, PX_SCALE, BW, BH
  let sharpTex, sharpFBO, sfTex, sfFBO, blurTexA, blurTexB, blurFBOA, blurFBOB

  function createScreenTargets(w, h, pxScale) {
    // delete old textures and fbos to free gpu memory before making new ones
    if (sharpTex) {
      gl.deleteTexture(sharpTex); gl.deleteFramebuffer(sharpFBO)
      gl.deleteTexture(sfTex);    gl.deleteFramebuffer(sfFBO)
      gl.deleteTexture(blurTexA); gl.deleteFramebuffer(blurFBOA)
      gl.deleteTexture(blurTexB); gl.deleteFramebuffer(blurFBOB)
    }
    W = w; H = h; PX_SCALE = pxScale
    BW = Math.floor(w / 2); BH = Math.floor(h / 2)
    sharpTex = mkRGBATex(gl, W, H);  sharpFBO = mkFBO(gl, sharpTex)
    sfTex    = mkRGBATex(gl, W, H);  sfFBO    = mkFBO(gl, sfTex)
    blurTexA = mkRGBATex(gl, BW, BH); blurFBOA = mkFBO(gl, blurTexA)
    blurTexB = mkRGBATex(gl, BW, BH); blurFBOB = mkFBO(gl, blurTexB)
  }

  // initialise with starting size
  createScreenTargets(initialW, initialH, initialPxScale)

  function loadGalaxy(galaxyData) {
    gl.bindTexture(gl.TEXTURE_2D, posTex[0])
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TW, TH, gl.RGBA, gl.FLOAT, galaxyData.pos)
    gl.bindTexture(gl.TEXTURE_2D, velTex[0])
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TW, TH, gl.RGBA, gl.FLOAT, galaxyData.vel)
    if (colTex) {
      gl.bindTexture(gl.TEXTURE_2D, colTex)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TW, TH, gl.RGBA, gl.FLOAT, galaxyData.col)
    } else {
      colTex = mkF32Tex(gl, TW, TH, galaxyData.col)
    }
    ping = 0
  }

  const B1 = 2.2, B2 = 4.4

  function frame(dtMult, rotXVal, rotYVal, zoom, fadeAlpha, drawStarfield) {
    const pong = 1 - ping

    if (dtMult > 0) {
      const dt = DT * dtMult

      gl.bindFramebuffer(gl.FRAMEBUFFER, velFBO[pong])
      gl.viewport(0, 0, TW, TH)
      gl.useProgram(forceProg)
      setTex(gl, forceProg, 'u_pos', 0, posTex[ping])
      setTex(gl, forceProg, 'u_vel', 1, velTex[ping])
      u1f(gl, forceProg, 'u_dt',    dt)
      u1f(gl, forceProg, 'u_soft2', SOFT2)
      u1f(gl, forceProg, 'u_G',     G)
      u1i(gl, forceProg, 'u_tw',    TW)
      u1i(gl, forceProg, 'u_th',    TH)
      drawQuad(0)

      gl.bindFramebuffer(gl.FRAMEBUFFER, posFBO[pong])
      gl.viewport(0, 0, TW, TH)
      gl.useProgram(integProg)
      setTex(gl, integProg, 'u_pos', 0, posTex[ping])
      setTex(gl, integProg, 'u_vel', 1, velTex[pong])
      u1f(gl, integProg, 'u_dt', dt)
      u1i(gl, integProg, 'u_tw', TW)
      u1i(gl, integProg, 'u_th', TH)
      drawQuad(1)

      ping = pong
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, sfFBO)
    gl.viewport(0, 0, W, H)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    drawStarfield(sfFBO)

    gl.bindFramebuffer(gl.FRAMEBUFFER, sharpFBO)
    gl.viewport(0, 0, W, H)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.useProgram(partProg)
    setTex(gl, partProg, 'u_pos', 0, posTex[ping])
    setTex(gl, partProg, 'u_col', 1, colTex)
    u1i(gl, partProg, 'u_tw',      TW)
    u1i(gl, partProg, 'u_th',      TH)
    u1f(gl, partProg, 'u_pxScale', PX_SCALE)
    const proj = persp(Math.PI / 3.2, W / H, 0.01, 300.0)
    const view = mul(trans(0, 0, -7.0 / zoom), mul(mRotX(rotXVal), mRotY(rotYVal)))
    uM4(gl, partProg, 'u_mvp', mul(proj, view))
    gl.drawArrays(gl.POINTS, 0, N)
    gl.disable(gl.BLEND)

    gl.useProgram(blurProg)

    gl.bindFramebuffer(gl.FRAMEBUFFER, blurFBOA)
    gl.viewport(0, 0, BW, BH)
    setTex(gl, blurProg, 'u_tex', 0, sharpTex)
    u2f(gl, blurProg, 'u_dir', (B1*PX_SCALE)/W, 0.0)
    drawQuad(2)

    gl.bindFramebuffer(gl.FRAMEBUFFER, blurFBOB)
    setTex(gl, blurProg, 'u_tex', 0, blurTexA)
    u2f(gl, blurProg, 'u_dir', 0.0, (B1*PX_SCALE)/H)
    drawQuad(2)

    gl.bindFramebuffer(gl.FRAMEBUFFER, blurFBOA)
    setTex(gl, blurProg, 'u_tex', 0, blurTexB)
    u2f(gl, blurProg, 'u_dir', (B2*PX_SCALE)/W, 0.0)
    drawQuad(2)

    gl.bindFramebuffer(gl.FRAMEBUFFER, blurFBOB)
    setTex(gl, blurProg, 'u_tex', 0, blurTexA)
    u2f(gl, blurProg, 'u_dir', 0.0, (B2*PX_SCALE)/H)
    drawQuad(2)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, W, H)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(compProg)
    setTex(gl, compProg, 'u_sf',    0, sfTex)
    setTex(gl, compProg, 'u_sharp', 1, sharpTex)
    setTex(gl, compProg, 'u_bloom', 2, blurTexB)
    u1f(gl, compProg, 'u_alpha', fadeAlpha)
    drawQuad(3)
  }

  function benchmark() {
    const t0 = performance.now()
    gl.bindFramebuffer(gl.FRAMEBUFFER, velFBO[1])
    gl.viewport(0, 0, TW, TH)
    gl.useProgram(forceProg)
    setTex(gl, forceProg, 'u_pos', 0, posTex[0])
    setTex(gl, forceProg, 'u_vel', 1, velTex[0])
    u1f(gl, forceProg, 'u_dt',    0)
    u1f(gl, forceProg, 'u_soft2', SOFT2)
    u1f(gl, forceProg, 'u_G',     G)
    u1i(gl, forceProg, 'u_tw',    TW)
    u1i(gl, forceProg, 'u_th',    TH)
    drawQuad(0)
    gl.finish()
    return performance.now() - t0
  }

  // called from main on every resize event
  // recreates screen targets at new size, galaxy data is untouched
  function resize(w, h, pxScale) {
    createScreenTargets(w, h, pxScale)
  }

  return { loadGalaxy, frame, benchmark, resize }
}