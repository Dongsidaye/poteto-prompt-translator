/**
 * Poteto Orb — 1:1 React Bits WebGL2 (#version 300 es, snoise3) Floating Luminous Ring
 * - Transparent background (premultiplied alpha, zero black circle artifacts)
 * - Reacts to hover pull, typing energy, thinking spin acceleration, and light/dark palette
 * - Zero-idle scheduling: sleeps at 0 FPS when calm, unhovered, and settled
 * - Automatic 2D Canvas graceful fallback when WebGL2 is unavailable
 */

const VERT_SRC = `#version 300 es
precision highp float;
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform float iTime;
uniform vec3 iResolution;
uniform float hue;
uniform float hover;
uniform float rot;
uniform float hoverIntensity;
uniform float energy;
uniform float uDark;

in vec2 vUv;
out vec4 fragColor;

vec3 rgb2yiq(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  float i = dot(c, vec3(0.596, -0.274, -0.322));
  float q = dot(c, vec3(0.211, -0.523, 0.312));
  return vec3(y, i, q);
}

vec3 yiq2rgb(vec3 c) {
  float r = c.x + 0.956 * c.y + 0.621 * c.z;
  float g = c.x - 0.272 * c.y - 0.647 * c.z;
  float b = c.x - 1.106 * c.y + 1.703 * c.z;
  return vec3(r, g, b);
}

vec3 adjustHue(vec3 color, float hueDeg) {
  float hueRad = hueDeg * 3.14159265 / 180.0;
  vec3 yiq = rgb2yiq(color);
  float cosA = cos(hueRad);
  float sinA = sin(hueRad);
  float i = yiq.y * cosA - yiq.z * sinA;
  float q = yiq.y * sinA + yiq.z * cosA;
  yiq.y = i;
  yiq.z = q;
  return yiq2rgb(yiq);
}

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.11369, 0.13787));
  p3 += dot(p3, p3.yxz + 19.19);
  return -1.0 + 2.0 * fract(vec3(
    p3.x + p3.y,
    p3.x + p3.z,
    p3.y + p3.z
  ) * p3.zyx);
}

float snoise3(vec3 p) {
  const float K1 = 0.333333333;
  const float K2 = 0.166666667;
  vec3 i = floor(p + (p.x + p.y + p.z) * K1);
  vec3 d0 = p - (i - (i.x + i.y + i.z) * K2);
  vec3 e = step(vec3(0.0), d0 - d0.yzx);
  vec3 i1 = e * (1.0 - e.zxy);
  vec3 i2 = 1.0 - e.zxy * (1.0 - e);
  vec3 d1 = d0 - (i1 - K2);
  vec3 d2 = d0 - (i2 - K1);
  vec3 d3 = d0 - 0.5;
  vec4 h = max(0.6 - vec4(
    dot(d0, d0),
    dot(d1, d1),
    dot(d2, d2),
    dot(d3, d3)
  ), 0.0);
  vec4 n = h * h * h * h * vec4(
    dot(d0, hash33(i)),
    dot(d1, hash33(i + i1)),
    dot(d2, hash33(i + i2)),
    dot(d3, hash33(i + 1.0))
  );
  return dot(vec4(31.316), n);
}

vec4 extractAlpha(vec3 colorIn) {
  float a = max(max(colorIn.r, colorIn.g), colorIn.b);
  return vec4(colorIn.rgb / (a + 1e-5), a);
}

// Restrained Warm Gallery Palette (Light: richer studio mineral ink | Dark: warm luminous glass)
const vec3 lightColor1 = vec3(0.76, 0.34, 0.16);
const vec3 lightColor2 = vec3(0.14, 0.48, 0.38);
const vec3 lightColor3 = vec3(0.20, 0.30, 0.44);
const vec3 darkColor1 = vec3(0.88, 0.56, 0.36);
const vec3 darkColor2 = vec3(0.36, 0.68, 0.56);
const vec3 darkColor3 = vec3(0.24, 0.32, 0.46);
const float innerRadius = 0.54;
const float noiseScale = 0.68;

float light1(float intensity, float attenuation, float dist) {
  return intensity / (1.0 + dist * attenuation);
}

float light2(float intensity, float attenuation, float dist) {
  return intensity / (1.0 + dist * dist * attenuation);
}

vec4 draw(vec2 uv) {
  vec3 c1 = mix(lightColor1, darkColor1, uDark);
  vec3 c2 = mix(lightColor2, darkColor2, uDark);
  vec3 c3 = mix(lightColor3, darkColor3, uDark);
  vec3 color1 = adjustHue(c1, hue);
  vec3 color2 = adjustHue(c2, hue);
  vec3 color3 = adjustHue(c3, hue);

  float ang = atan(uv.y, uv.x);
  float len = length(uv);
  float invLen = len > 0.0 ? 1.0 / len : 0.0;

  float n0 = snoise3(vec3(uv * noiseScale, iTime * 0.5)) * 0.5 + 0.5;
  float r0 = mix(mix(innerRadius, 1.0, 0.42), mix(innerRadius, 1.0, 0.62), n0);
  float d0 = distance(uv, (r0 * invLen) * uv);
  float v0 = light1(1.15 + energy * 0.25, 9.0, d0);
  v0 *= smoothstep(r0 * 1.08, r0, len);
  float cl = cos(ang + iTime * 1.8) * 0.5 + 0.5;

  float a = iTime * -1.0;
  vec2 pos = vec2(cos(a), sin(a)) * r0;
  float d = distance(uv, pos);
  float v1 = light2(1.45 + energy * 0.35, 5.2, d);
  v1 *= light1(1.0, 44.0, d0);

  float v2 = smoothstep(1.0, mix(innerRadius, 1.0, n0 * 0.5), len);
  float v3 = smoothstep(innerRadius, mix(innerRadius, 1.0, 0.52), len);

  vec3 col = mix(color1, color2, cl);
  col = mix(color3, col, v0);
  col = (col + v1 * mix(0.45, 1.0, uDark)) * v2 * v3;
  col = clamp(col, 0.0, 1.0);

  vec4 res = extractAlpha(col);
  // Boost ring alpha slightly in light mode so jewel ring stays crisp on #F6F3EC
  res.a = clamp(res.a * mix(1.38, 1.0, uDark), 0.0, 1.0);
  return res;
}

vec4 mainImage(vec2 fragCoord) {
  vec2 center = iResolution.xy * 0.5;
  float size = min(iResolution.x, iResolution.y);
  vec2 uv = (fragCoord - center) / size * 2.0;

  float angle = rot;
  float s = sin(angle);
  float c = cos(angle);
  uv = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y);

  uv.x += hover * hoverIntensity * 0.11 * sin(uv.y * 9.0 + iTime);
  uv.y += hover * hoverIntensity * 0.11 * cos(uv.x * 9.0 + iTime);

  return draw(uv);
}

void main() {
  vec2 fragCoord = vUv * iResolution.xy;
  vec4 col = mainImage(fragCoord);
  fragColor = vec4(col.rgb * col.a, col.a);
}
`;

export function createPotetoOrb(canvas) {
  if (!canvas) return { setMode() {}, pulse() {}, setDark() {}, destroy() {} };

  const reducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: 'low-power',
  });

  const state = {
    mode: 'idle', // 'idle' | 'typing' | 'thinking'
    dark: false,
    hover: 0,
    targetHover: 0,
    hue: 0,
    targetHue: 0,
    energy: 0.1,
    targetEnergy: 0.1,
    rot: 0,
    simTime: 1.4,
    pulseUntil: 0,
    rafId: 0,
    lastTs: 0,
    destroyed: false,
  };

  let renderer = null;
  if (gl) {
    renderer = initWebGL2(gl);
  }
  if (!renderer) {
    renderer = initCanvas2DFallback(canvas);
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(36, Math.round((canvas.clientWidth || 42) * dpr));
    const h = Math.max(36, Math.round((canvas.clientHeight || 42) * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (gl && renderer.type === 'webgl2') {
      gl.viewport(0, 0, w, h);
    }
  }

  function renderOnce() {
    resize();
    renderer.draw(state, canvas.width, canvas.height);
  }

  function shouldStayAwake(now) {
    if (reducedMotion()) return false;
    if (state.mode === 'thinking') return true;
    if (now < state.pulseUntil) return true;
    if (state.targetHover > 0.01) return true;
    if (Math.abs(state.hover - state.targetHover) > 0.005) return true;
    if (Math.abs(state.hue - state.targetHue) > 0.15) return true;
    if (Math.abs(state.energy - state.targetEnergy) > 0.008) return true;
    return false;
  }

  function tick(ts) {
    if (state.destroyed) return;
    const dt = state.lastTs ? Math.min(0.05, (ts - state.lastTs) / 1000) : 1 / 60;
    state.lastTs = ts;

    const speed =
      state.mode === 'thinking'
        ? 3.2
        : state.mode === 'typing' || ts < state.pulseUntil
          ? 1.5
          : state.targetHover > 0.5
            ? 1.1
            : 0.45;

    state.simTime += dt * speed;
    state.rot += dt * (state.mode === 'thinking' ? 1.85 : state.targetHover > 0.5 ? 0.55 : 0.2);

    const k = Math.min(1, dt * 8);
    state.hover += (state.targetHover - state.hover) * k;
    state.hue += (state.targetHue - state.hue) * k;
    state.energy += (state.targetEnergy - state.energy) * k;

    renderOnce();

    if (shouldStayAwake(ts)) {
      state.rafId = requestAnimationFrame(tick);
    } else {
      state.rafId = 0;
      state.lastTs = 0;
    }
  }

  function wake(durationMs = 0) {
    if (state.destroyed) return;
    if (durationMs > 0) {
      state.pulseUntil = Math.max(state.pulseUntil, performance.now() + durationMs);
    }
    if (reducedMotion()) {
      state.hover = state.targetHover;
      state.hue = state.targetHue;
      state.energy = state.targetEnergy;
      renderOnce();
      return;
    }
    if (!state.rafId) {
      state.rafId = requestAnimationFrame(tick);
    }
  }

  function syncTargetPalette() {
    const baseHue = state.dark ? 18 : 0;
    if (state.mode === 'thinking') {
      state.targetHue = baseHue + 42;
      state.targetEnergy = 0.85;
    } else if (state.mode === 'typing') {
      state.targetHue = baseHue - 14;
      state.targetEnergy = 0.42;
    } else {
      state.targetHue = baseHue;
      state.targetEnergy = 0.12;
    }
  }

  const onEnter = () => {
    state.targetHover = 1;
    wake(600);
  };
  const onLeave = () => {
    state.targetHover = 0;
    wake(700);
  };
  const onResize = () => renderOnce();

  canvas.addEventListener('pointerenter', onEnter);
  canvas.addEventListener('pointerleave', onLeave);
  window.addEventListener('resize', onResize);

  // Paint initial static hero frame, then rest at 0 FPS
  syncTargetPalette();
  renderOnce();

  return {
    backend: renderer.type,
    setMode(mode) {
      state.mode = mode;
      syncTargetPalette();
      wake(mode === 'thinking' ? 4000 : 900);
    },
    pulse(ms = 1100) {
      wake(ms);
    },
    setDark(isDark) {
      state.dark = Boolean(isDark);
      syncTargetPalette();
      wake(750);
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      canvas.removeEventListener('pointerenter', onEnter);
      canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', onResize);
      if (renderer.destroy) renderer.destroy();
    },
  };
}

function initWebGL2(gl) {
  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };

  const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) return null;

  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const posLoc = gl.getAttribLocation(program, 'aPosition');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const loc = {
    iTime: gl.getUniformLocation(program, 'iTime'),
    iResolution: gl.getUniformLocation(program, 'iResolution'),
    hue: gl.getUniformLocation(program, 'hue'),
    hover: gl.getUniformLocation(program, 'hover'),
    rot: gl.getUniformLocation(program, 'rot'),
    hoverIntensity: gl.getUniformLocation(program, 'hoverIntensity'),
    energy: gl.getUniformLocation(program, 'energy'),
    uDark: gl.getUniformLocation(program, 'uDark'),
  };

  return {
    type: 'webgl2',
    draw(state, w, h) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform1f(loc.iTime, state.simTime);
      gl.uniform3f(loc.iResolution, w, h, w / Math.max(1, h));
      gl.uniform1f(loc.hue, state.hue);
      gl.uniform1f(loc.hover, state.hover);
      gl.uniform1f(loc.rot, state.rot);
      gl.uniform1f(loc.hoverIntensity, 0.34);
      gl.uniform1f(loc.energy, state.energy);
      gl.uniform1f(loc.uDark, state.dark ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    },
    destroy() {
      gl.deleteBuffer(vbo);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    },
  };
}

function initCanvas2DFallback(canvas) {
  const ctx = canvas.getContext('2d');
  return {
    type: '2d-fallback',
    draw(state, w, h) {
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      const r = Math.min(w, h) * 0.34;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(state.rot);
      const grad = ctx.createLinearGradient(-r, -r, r, r);
      grad.addColorStop(0, state.dark ? '#e09a6f' : '#a65d37');
      grad.addColorStop(0.55, state.dark ? '#73c2a1' : '#2e6b54');
      grad.addColorStop(1, state.dark ? '#8fb3d4' : '#3d5a73');
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(3, w * 0.09);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    },
    destroy() {},
  };
}
