// gl-utils
// low level webgl helpers i use everywhere
// shader compile, texture creation, framebuffers, uniforms, matrix math

export function mkShader(gl, type, src) {
  const s = gl.createShader(type)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
    throw gl.getShaderInfoLog(s)
  return s
}

export function mkProg(gl, vs, fs) {
  const p = gl.createProgram()
  gl.attachShader(p, mkShader(gl, gl.VERTEX_SHADER, vs))
  gl.attachShader(p, mkShader(gl, gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw gl.getProgramInfoLog(p)
  return p
}

// float32 texture for storing particle state
// nearest filter because we read exact texels not interpolated values
export function mkF32Tex(gl, w, h, data) {
  const t = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data || null)
  return t
}

// rgba16f texture for render targets like the sharp pass and bloom buffers
// linear filter because we sample these at fractional coords during blur
export function mkRGBATex(gl, w, h) {
  const t = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, null)
  return t
}

export function mkFBO(gl, tex) {
  const fb = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw 'fbo error 0x' + st.toString(16)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return fb
}

// bind a fullscreen triangle strip quad to a shader attribute
export function bindQuad(gl, buf, prog) {
  const loc = gl.getAttribLocation(prog, 'a_pos')
  if (loc < 0) return
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
}

// uniform setters that silently skip if uniform doesnt exist
export function setTex(gl, p, name, unit, tex) {
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, tex)
  const l = gl.getUniformLocation(p, name)
  if (l !== null) gl.uniform1i(l, unit)
}
export function u1f(gl, p, n, v) { const l = gl.getUniformLocation(p, n); if (l !== null) gl.uniform1f(l, v) }
export function u1i(gl, p, n, v) { const l = gl.getUniformLocation(p, n); if (l !== null) gl.uniform1i(l, v) }
export function u2f(gl, p, n, x, y) { const l = gl.getUniformLocation(p, n); if (l !== null) gl.uniform2f(l, x, y) }
export function uM4(gl, p, n, m) { const l = gl.getUniformLocation(p, n); if (l !== null) gl.uniformMatrix4fv(l, false, m) }

// column major 4x4 matrices
// perspective projection with fov in radians
export function persp(fov, asp, n, f) {
  const t = 1 / Math.tan(fov / 2), nf = 1 / (n - f)
  return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0])
}

export function mul(a, b) {
  const o = new Float32Array(16)
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      let s = 0
      for (let k = 0; k < 4; k++) s += a[r + k * 4] * b[k + c * 4]
      o[r + c * 4] = s
    }
  return o
}

export function mRotX(a) {
  const c = Math.cos(a), s = Math.sin(a)
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1])
}

export function mRotY(a) {
  const c = Math.cos(a), s = Math.sin(a)
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1])
}

export function trans(x, y, z) {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1])
}

// box muller transform for normal distribution samples
export function randn(mean, std) {
  const u = Math.random(), v = Math.random()
  return mean + std * Math.sqrt(-2 * Math.log(u + 1e-10)) * Math.cos(2 * Math.PI * v)
}