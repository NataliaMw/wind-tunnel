import * as THREE from "./vendor/three.module.min.js";
import { PALETTE } from "./palette.js";
import { TUNNEL } from "./flow.js";

THREE.ColorManagement.enabled = false;

const FOV = 18;
const DOLLY_MS = 700;
const LAUNCH_GAP = 0.14;
const BASE_DURATION = 3.4;
const SPAN_DEPTH = TUNNEL.halfSpan * 2;

const RIBBON_VERT = `
attribute vec3 prevP;
attribute vec3 nextP;
attribute float side;
attribute float sCoord;
uniform vec2 uRes;
uniform float uWidth;
uniform float uHot;
uniform float uSplit;
uniform vec2 uDepth;
varying float vS;
varying float vAcross;
varying float vDepth;
void main() {
  mat4 mvp = projectionMatrix * modelViewMatrix;
  float viewZ = -(modelViewMatrix * vec4(position, 1.0)).z;
  vDepth = clamp((viewZ - uDepth.x) / (uDepth.y - uDepth.x), 0.0, 1.0);
  vec4 c = mvp * vec4(position, 1.0);
  vec4 p = mvp * vec4(prevP, 1.0);
  vec4 n = mvp * vec4(nextP, 1.0);
  vec2 sc = c.xy / c.w * uRes * 0.5;
  vec2 sp = p.xy / p.w * uRes * 0.5;
  vec2 sn = n.xy / n.w * uRes * 0.5;
  vec2 dir = sn - sp;
  float dl = length(dir);
  dir = dl > 0.0001 ? dir / dl : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float taper = 0.38 + 0.62 * smoothstep(0.0, 0.1, sCoord);
  taper *= 1.0 - 0.55 * smoothstep(0.9, 1.0, sCoord);
  float spread = uSplit > 0.5 ? smoothstep(0.26, 0.42, sCoord) : 0.0;
  float w = uWidth * taper * (1.0 + uHot) * (1.0 + spread * 5.5) * mix(1.3, 0.62, vDepth);
  vec2 pos = sc + nrm * side * w * 0.5;
  vS = sCoord;
  vAcross = side;
  gl_Position = vec4(pos / (uRes * 0.5) * c.w, c.z, c.w);
}`;

const RIBBON_FRAG = `
precision highp float;
uniform float uHead;
uniform float uTime;
uniform float uSepS;
uniform float uBreakS;
uniform float uSplit;
uniform float uSpotPass;
uniform float uGhost;
uniform float uAlpha;
uniform float uWakeAlpha;
uniform float uLive;
uniform vec3 uPaper;
uniform vec3 uRed;
uniform vec3 uAqua;
varying float vS;
varying float vAcross;
varying float vDepth;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  if (vS > uHead) discard;
  bool wake = uSepS >= 0.0 && vS >= uSepS;
  bool tip = uLive > 0.5 && uHead < 0.999 && vS > uHead - 0.028;
  if (uSplit > 0.5) {
    float k = smoothstep(0.28, 0.4, vS);
    if (abs(vAcross) < 0.6 * k) discard;
  }
  if (uBreakS >= 0.0) {
    float d = abs(vS - uBreakS);
    if (d < 0.07 && fract(vS * 210.0) < 0.55) discard;
  }
  vec3 col = uPaper;
  bool spot = false;
  float a = uAlpha;
  if (wake) { col = uRed; spot = true; a = uAlpha * uWakeAlpha; }
  if (tip) { col = uAqua; spot = true; a = 1.0; }
  if ((uSpotPass > 0.5) != spot) discard;
  float g = hash(floor(gl_FragCoord.xy * 0.75) + floor(vS * 331.0));
  a *= 0.78 + 0.22 * g;
  if (!tip) {
    float wave = sin((vS * 7.0 - uTime * 0.55) * 6.2831853) * 0.5 + 0.5;
    a *= 0.84 + 0.16 * wave;
  }
  if (uGhost > 0.5) {
    if (fract(vS * 64.0) > 0.52) discard;
    a *= 0.7;
  }
  a *= 1.0 - smoothstep(0.7, 1.0, abs(vAcross));
  a *= mix(1.0, 0.38, vDepth);
  gl_FragColor = vec4(col * a, a);
}`;

const BODY_VERT = `
varying vec3 vN;
varying vec3 vP;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const BODY_FRAG = `
precision highp float;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uPaper;
uniform float uSpotPass;
varying vec3 vN;
varying vec3 vP;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  if (uSpotPass > 0.5) discard;
  vec3 light = normalize(vec3(-0.35, 0.9, 0.1));
  vec3 n = normalize(vN);
  float d = dot(n, light);
  float face = step(0.9, abs(n.z));
  float side = step(0.18, d) * (1.0 - face);
  vec3 col = mix(uShade, uLit, side);
  float g = hash(floor(gl_FragCoord.xy * 0.7));
  col *= 0.93 + 0.12 * g;
  float rows = fract((vP.x * 0.9 + vP.y * 1.3) * 11.0);
  float engrave = smoothstep(0.0, 0.1, rows) * (1.0 - smoothstep(0.14, 0.26, rows));
  col = mix(col, uLit, engrave * face * 0.55);
  float rim = smoothstep(0.55, 1.0, 1.0 - abs(n.z)) * 0.12;
  col = mix(col, uPaper, rim * (1.0 - face));
  gl_FragColor = vec4(col, 1.0);
}`;

const EDGE_VERT = `
void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const EDGE_FRAG = `
precision highp float;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uDash;
uniform float uSpotPass;
void main() {
  if (uSpotPass > 0.5) discard;
  if (uDash > 0.0 && mod(gl_FragCoord.x + gl_FragCoord.y, uDash * 2.0) > uDash) discard;
  gl_FragColor = vec4(uColor, uAlpha);
}`;

const SURFACE_FRAG = `
precision highp float;
uniform sampler2D uMap;
uniform float uSpotPass;
varying vec2 vUv;
void main() {
  if (uSpotPass > 0.5) discard;
  gl_FragColor = vec4(texture2D(uMap, vUv).rgb, 1.0);
}`;

const SURFACE_VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const MARK_VERT = `
void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const MARK_FRAG = `
precision highp float;
uniform vec3 uColor;
uniform float uSpotPass;
void main() {
  if (uSpotPass < 0.5) discard;
  gl_FragColor = vec4(uColor, 1.0);
}`;

const COMPOSITE_VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMPOSITE_FRAG = `
precision highp float;
uniform sampler2D tA;
uniform sampler2D tB;
uniform vec2 uRes;
uniform vec2 uOffset;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 base = texture2D(tA, vUv).rgb;
  vec4 spot = texture2D(tB, vUv + uOffset / uRes);
  vec3 col = base * (1.0 - spot.a) + spot.rgb;
  float n = hash(gl_FragCoord.xy * 0.9);
  float m = hash(floor(gl_FragCoord.xy * 0.5) + 7.0);
  col *= 0.95 + 0.07 * n;
  col += (m - 0.5) * 0.03;
  gl_FragColor = vec4(col, 1.0);
}`;

function colorOf(hex) {
  return new THREE.Color(hex);
}

function ease(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

function paintSurface(width, height, painter) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  painter(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}

function grain(ctx, w, h, count, colour, alpha) {
  ctx.fillStyle = colour;
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (0.4 + ((i * 7919) % 100) / 160);
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 12345.6789) % 1;
    ctx.fillRect(Math.abs(x) * w, Math.abs(y) * h, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;
}

function floorTexture() {
  return paintSurface(2400, 600, (ctx, w, h) => {
    ctx.fillStyle = "#1c2140";
    ctx.fillRect(0, 0, w, h);
    grain(ctx, w, h, 16000, PALETTE.floor, 0.07);
    ctx.strokeStyle = PALETTE.floor;
    ctx.fillStyle = PALETTE.floor;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.13;
    for (let k = 1; k < 6; k++) {
      ctx.beginPath();
      ctx.moveTo(0, (k / 6) * h);
      ctx.lineTo(w, (k / 6) * h);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.85;
    ctx.font = '500 38px "IBM Plex Mono", "Courier New", monospace';
    ctx.textAlign = "center";
    for (let s = 0; s <= 12; s++) {
      const x = Math.min(w - 3, Math.max(3, (s / 12) * w));
      const tall = s % 2 === 0;
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x, h - (tall ? 46 : 24));
      ctx.lineWidth = 2;
      ctx.stroke();
      if (tall) ctx.fillText(String(s).padStart(2, "0"), x, h - 62);
    }
    ctx.globalAlpha = 0.5;
    ctx.font = '500 20px "IBM Plex Mono", "Courier New", monospace';
    ctx.textAlign = "left";
    ctx.fillText("STATION", 14, 34);
    ctx.globalAlpha = 1;
  });
}

function wallTexture() {
  return paintSurface(2400, 1000, (ctx, w, h) => {
    ctx.fillStyle = PALETTE.chamber;
    ctx.fillRect(0, 0, w, h);
    grain(ctx, w, h, 14000, PALETTE.floor, 0.05);
    ctx.strokeStyle = PALETTE.floor;
    ctx.fillStyle = PALETTE.floor;
    ctx.globalAlpha = 0.09;
    ctx.lineWidth = 1;
    for (let k = 0; k <= 9; k++) {
      ctx.beginPath();
      ctx.moveTo(0, (k / 9) * h);
      ctx.lineTo(w, (k / 9) * h);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.7;
    ctx.font = '500 32px "IBM Plex Mono", "Courier New", monospace';
    ctx.textAlign = "left";
    for (let k = 0; k <= 9; k += 3) {
      const y = (k / 9) * h;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(34, y);
      ctx.stroke();
      const value = (TUNNEL.halfHeight - (k / 9) * TUNNEL.halfHeight * 2).toFixed(1);
      ctx.fillText(value, 60, Math.min(h - 14, Math.max(34, y + 10)));
    }
    ctx.globalAlpha = 1;
  });
}

function dashedLines(points, uniforms) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(points.flat()), 3));
  return new THREE.LineSegments(geometry, new THREE.ShaderMaterial({ vertexShader: EDGE_VERT, fragmentShader: EDGE_FRAG, uniforms, transparent: true, depthWrite: false }));
}

function edgeUniforms(alpha, dash) {
  return { uColor: { value: colorOf(PALETTE.paper) }, uAlpha: { value: alpha }, uDash: { value: dash }, uSpotPass: { value: 0 } };
}

function buildEnclosure(group, uniformsList) {
  const { xMin, xMax, halfHeight: hh, halfSpan: hs } = TUNNEL;
  const length = xMax - xMin;
  const floorMat = new THREE.ShaderMaterial({ vertexShader: SURFACE_VERT, fragmentShader: SURFACE_FRAG, uniforms: { uMap: { value: floorTexture() }, uSpotPass: { value: 0 } } });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(length, hs * 2), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -hh, 0);
  group.add(floor);
  const wallMat = new THREE.ShaderMaterial({ vertexShader: SURFACE_VERT, fragmentShader: SURFACE_FRAG, uniforms: { uMap: { value: wallTexture() }, uSpotPass: { value: 0 } } });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(length, hh * 2), wallMat);
  wall.position.set(0, 0, -hs);
  group.add(wall);
  uniformsList.push(floorMat.uniforms, wallMat.uniforms);
  const corners = {
    bl: [xMin, -hh, -hs], br: [xMax, -hh, -hs], tl: [xMin, hh, -hs], tr: [xMax, hh, -hs],
    fbl: [xMin, -hh, hs], fbr: [xMax, -hh, hs], ftl: [xMin, hh, hs], ftr: [xMax, hh, hs],
  };
  const edges = [
    [corners.bl, corners.br], [corners.tl, corners.tr], [corners.bl, corners.tl], [corners.br, corners.tr],
    [corners.fbl, corners.fbr], [corners.bl, corners.fbl], [corners.br, corners.fbr],
    [corners.ftl, corners.ftr], [corners.tl, corners.ftl], [corners.tr, corners.ftr],
    [corners.fbl, corners.ftl], [corners.fbr, corners.ftr],
  ].flat();
  const solid = edgeUniforms(0.8, 0);
  const dashed = edgeUniforms(0.55, 5);
  const front = [[corners.fbl, corners.fbr], [corners.fbl, corners.ftl], [corners.fbr, corners.ftr], [corners.ftl, corners.ftr]].flat();
  const back = edges.filter((p) => !front.includes(p));
  group.add(dashedLines(back, dashed));
  group.add(dashedLines(front, solid));
  uniformsList.push(solid, dashed);
}

function buildBody(body, uniformsList) {
  const shape = new THREE.Shape();
  body.points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: SPAN_DEPTH, bevelEnabled: false, curveSegments: 1, steps: 1 });
  geometry.translate(0, 0, -TUNNEL.halfSpan);
  const uniforms = { uLit: { value: colorOf(PALETTE.blue) }, uShade: { value: colorOf(PALETTE.ink) }, uPaper: { value: colorOf(PALETTE.paper) }, uSpotPass: { value: 0 } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader: BODY_VERT, fragmentShader: BODY_FRAG, uniforms }));
  const group = new THREE.Group();
  group.add(mesh);
  const edgeU = edgeUniforms(0.85, 0);
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 28), new THREE.ShaderMaterial({ vertexShader: EDGE_VERT, fragmentShader: EDGE_FRAG, uniforms: edgeU, transparent: true, depthWrite: false }));
  group.add(lines);
  group.add(buildShadow(body, uniformsList));
  uniformsList.push(uniforms, edgeU);
  return group;
}

const SHADOW_VERT = `
varying vec3 vP;
void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const SHADOW_FRAG = `
precision highp float;
uniform vec3 uColor;
uniform float uSpotPass;
varying vec3 vP;
void main() {
  if (uSpotPass > 0.5) discard;
  float h = fract((vP.x + vP.y * 0.7) * 7.0);
  if (h > 0.2) discard;
  gl_FragColor = vec4(uColor, 0.7);
}`;

function buildShadow(body, uniformsList) {
  const xs = body.points.map(([x]) => x);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const pad = 0.5;
  const geometry = new THREE.PlaneGeometry(x1 - x0 + pad, SPAN_DEPTH);
  const uniforms = { uColor: { value: colorOf(PALETTE.blue) }, uSpotPass: { value: 0 } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader: SHADOW_VERT, fragmentShader: SHADOW_FRAG, uniforms, transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((x0 + x1) / 2 + 0.45, -TUNNEL.halfHeight + 0.01, 0);
  uniformsList.push(uniforms);
  return mesh;
}

function ribbonGeometry(line, sepIndex) {
  const n = line.points;
  const position = new Float32Array(n * 2 * 3);
  const prev = new Float32Array(n * 2 * 3);
  const next = new Float32Array(n * 2 * 3);
  const side = new Float32Array(n * 2);
  const s = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    for (let k = 0; k < 2; k++) {
      const v = i * 2 + k;
      for (let c = 0; c < 3; c++) {
        position[v * 3 + c] = line.xyz[i * 3 + c];
        prev[v * 3 + c] = line.xyz[a * 3 + c];
        next[v * 3 + c] = line.xyz[b * 3 + c];
      }
      side[v] = k === 0 ? -1 : 1;
      s[v] = i / (n - 1);
    }
  }
  const index = [];
  for (let i = 0; i < n - 1; i++) {
    const v = i * 2;
    index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("prevP", new THREE.BufferAttribute(prev, 3));
  geometry.setAttribute("nextP", new THREE.BufferAttribute(next, 3));
  geometry.setAttribute("side", new THREE.BufferAttribute(side, 1));
  geometry.setAttribute("sCoord", new THREE.BufferAttribute(s, 1));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 20);
  return geometry;
}

function ribbonMaterial(shared, line, plan, ghost) {
  const n = line.points;
  const uniforms = {
    uRes: shared.uRes,
    uDepth: shared.uDepth,
    uTime: shared.uTime,
    uSpotPass: shared.uSpotPass,
    uWidth: { value: 1.9 },
    uHot: { value: 0 },
    uSplit: { value: plan?.character?.split ? 1 : 0 },
    uHead: { value: 0 },
    uSepS: { value: line.sepIndex >= 0 ? line.sepIndex / (n - 1) : -1 },
    uBreakS: { value: plan?.character?.broken && line.surfaceIndex >= 0 ? line.surfaceIndex / (n - 1) : -1 },
    uGhost: { value: ghost ? 1 : 0 },
    uAlpha: { value: 0.95 },
    uWakeAlpha: { value: 1 },
    uLive: { value: 1 },
    uPaper: { value: colorOf(PALETTE.paper) },
    uRed: { value: colorOf(PALETTE.red) },
    uAqua: { value: colorOf(PALETTE.aqua) },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  return { material, uniforms };
}

export async function createScene(canvas, { onFrameRate = () => {}, onLost = () => {} } = {}) {
  if (document.fonts?.load) {
    try {
      await Promise.all([document.fonts.load('500 20px "IBM Plex Mono"'), document.fonts.ready]);
    } catch {}
  }
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.setClearColor(colorOf(PALETTE.chamber), 1);
  renderer.autoClear = true;
  const camera = new THREE.PerspectiveCamera(FOV, 2, 1, 200);
  const scene = new THREE.Scene();
  const world = new THREE.Group();
  scene.add(world);
  const shared = { uRes: { value: new THREE.Vector2(1, 1) }, uDepth: { value: new THREE.Vector2(10, 14) }, uTime: { value: 0 }, uSpotPass: { value: 0 } };
  const staticUniforms = [];
  buildEnclosure(world, staticUniforms);
  for (const u of staticUniforms) u.uSpotPass = shared.uSpotPass;
  let bodyGroup = null;
  let bodyKey = "";
  const markU = { uColor: { value: colorOf(PALETTE.aqua) }, uSpotPass: shared.uSpotPass };
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.ShaderMaterial({ vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, uniforms: markU, transparent: true, depthTest: false }));
  mark.visible = false;
  world.add(mark);
  const ribbonsGroup = new THREE.Group();
  world.add(ribbonsGroup);

  const composite = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: COMPOSITE_VERT,
    fragmentShader: COMPOSITE_FRAG,
    uniforms: { tA: { value: null }, tB: { value: null }, uRes: shared.uRes, uOffset: { value: new THREE.Vector2(1.6, -1.1) } },
    depthTest: false,
    depthWrite: false,
  }));
  const compositeScene = new THREE.Scene();
  compositeScene.add(composite);
  const compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let targetA = null;
  let targetB = null;

  const state = {
    data: { body: null, before: null, after: null, orientation: "horizontal" },
    before: new Map(),
    after: new Map(),
    launch: new Map(),
    launched: new Set(),
    ghostStart: -1,
    mode: "auto",
    progress: 1,
    selectedId: "",
    pinned: false,
    clock0: performance.now(),
    lastLinesKey: "",
    visible: true,
    running: true,
    dpr: 1,
    cssW: 1,
    cssH: 1,
    inset: 0,
    featuredId: "",
    cam: { basePos: new THREE.Vector3(), baseTarget: new THREE.Vector3(), pos: new THREE.Vector3(), target: new THREE.Vector3(), from: null, to: null, t0: 0 },
    frames: 0,
    fpsStamp: performance.now(),
  };

  function now() {
    return (performance.now() - state.clock0) / 1000;
  }

  function frameCamera() {
    const aspect = state.cssW / state.cssH;
    const vertical = state.data.orientation === "vertical";
    camera.aspect = aspect;
    const tanHalf = Math.tan((FOV * Math.PI) / 360);
    const visibleW = vertical ? 5.4 : 14.0;
    const visibleH = vertical ? 7.8 : 7.0;
    const inset = Math.min(state.inset, state.cssH * 0.55);
    const usable = state.cssH / Math.max(1, state.cssH - inset);
    const distance = Math.max(visibleW / (2 * tanHalf * aspect), (visibleH * usable) / (2 * tanHalf));
    const elevation = vertical ? 0.16 : 0.33;
    const azimuth = vertical ? 0.14 : 0.17;
    const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
    state.cam.baseTarget.set(0, vertical ? -0.7 : -0.1, 0);
    state.cam.basePos.copy(state.cam.baseTarget).addScaledVector(dir, distance);
    state.cam.baseDir = dir;
    state.cam.baseDistance = distance;
    if (!state.cam.from) {
      if (state.pinned && state.before.has(state.selectedId)) startDolly(true);
      else {
        state.cam.pos.copy(state.cam.basePos);
        state.cam.target.copy(state.cam.baseTarget);
      }
    }
    if (inset > 0) camera.setViewOffset(state.cssW, state.cssH, 0, -inset / 2, state.cssW, state.cssH);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  function applyCamera() {
    camera.position.copy(state.cam.pos);
    camera.lookAt(state.cam.target);
    camera.updateMatrixWorld(true);
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    state.cssW = Math.max(2, Math.round(rect.width));
    state.cssH = Math.max(2, Math.round(rect.height));
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(state.dpr);
    renderer.setSize(state.cssW, state.cssH, false);
    const w = Math.round(state.cssW * state.dpr);
    const h = Math.round(state.cssH * state.dpr);
    shared.uRes.value.set(w, h);
    for (const t of [targetA, targetB]) t?.dispose();
    const options = { samples: renderer.capabilities.isWebGL2 ? 4 : 0, depthBuffer: true, type: THREE.UnsignedByteType, format: THREE.RGBAFormat };
    targetA = new THREE.WebGLRenderTarget(w, h, options);
    targetB = new THREE.WebGLRenderTarget(w, h, options);
    composite.material.uniforms.tA.value = targetA.texture;
    composite.material.uniforms.tB.value = targetB.texture;
    composite.material.uniforms.uOffset.value.set(1.9 * state.dpr, -1.1 * state.dpr);
    for (const entry of [...state.before.values(), ...state.after.values()]) entry.uniforms.uWidth.value = 1.9 * state.dpr;
    state.cam.from = null;
    frameCamera();
    state.cam.pos.copy(state.cam.basePos);
    state.cam.target.copy(state.cam.baseTarget);
    if (state.selectedId && state.pinned) startDolly(true);
    applyCamera();
  }

  function setOrientation(orientation) {
    world.rotation.z = orientation === "vertical" ? -Math.PI / 2 : 0;
    world.updateMatrixWorld(true);
  }

  function rebuildBody(body) {
    const key = `${body.seed}|${state.data.orientation}`;
    if (key === bodyKey) return;
    bodyKey = key;
    if (bodyGroup) {
      world.remove(bodyGroup);
      bodyGroup.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    }
    const list = [];
    bodyGroup = buildBody(body, list);
    for (const u of list) u.uSpotPass = shared.uSpotPass;
    world.add(bodyGroup);
  }

  function clearRibbons(map) {
    for (const entry of map.values()) {
      ribbonsGroup.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      entry.material.dispose();
    }
    map.clear();
  }

  function buildRibbons(map, set, ghost) {
    clearRibbons(map);
    if (!set) return;
    const planById = new Map(set.plans.map((p) => [p.id, p]));
    for (const line of set.lines) {
      const { material, uniforms } = ribbonMaterial(shared, line, planById.get(line.id), ghost);
      uniforms.uWidth.value = 1.9 * state.dpr;
      const mesh = new THREE.Mesh(ribbonGeometry(line), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = ghost ? 1 : 2;
      ribbonsGroup.add(mesh);
      map.set(line.id, { mesh, material, uniforms, line, plan: planById.get(line.id), index: set.plans.findIndex((p) => p.id === line.id), ghost });
    }
  }

  function linesKey(set) {
    return set ? set.lines.map((l) => `${l.id}:${l.sepIndex}:${l.xyz[l.points * 3 - 3].toFixed(3)}`).join("|") : "";
  }

  function setData(data) {
    const orientationChanged = data.orientation !== state.data.orientation;
    const keyBefore = linesKey(data.before);
    const keyAfter = linesKey(data.after);
    const rebuildBefore = keyBefore !== state.keyBefore || orientationChanged;
    const rebuildAfter = keyAfter !== state.keyAfter || orientationChanged;
    state.data = { body: data.body, before: data.before, after: data.after, orientation: data.orientation };
    setOrientation(data.orientation);
    if (orientationChanged) {
      state.cam.from = null;
      frameCamera();
    }
    if (data.body) rebuildBody(data.body);
    if (rebuildBefore) {
      const t = now();
      buildRibbons(state.before, data.before, false);
      for (const id of state.before.keys()) {
        if (!state.launched.has(id)) {
          state.launched.add(id);
          if (!state.launch.has(id)) state.launch.set(id, t);
        }
      }
      state.keyBefore = keyBefore;
    }
    if (rebuildAfter) {
      const tmp = new Map();
      buildRibbons(tmp, data.after, true);
      for (const [id, entry] of [...state.after]) {
        ribbonsGroup.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        entry.material.dispose();
        state.after.delete(id);
      }
      for (const [id, entry] of tmp) state.after.set(id, entry);
      if (!data.after) state.ghostStart = -1;
      state.keyAfter = keyAfter;
    }
    frameCamera();
    applyCamera();
    updateFixed();
  }

  function updateFixed() {
    state.fixed = new Set();
    const after = state.data.after;
    if (!after) return;
    const afterFail = new Set(after.visitors.filter((v) => v.status === "fail").map((v) => v.id));
    for (const [id, entry] of state.before) if (entry.line.fail && !afterFail.has(id)) state.fixed.add(id);
  }

  function play({ instant = false } = {}) {
    state.mode = "auto";
    state.progress = 1;
    state.clock0 = performance.now();
    state.launch.clear();
    state.launched = new Set(state.before.keys());
    let i = 0;
    const ids = [...state.before.keys()];
    if (state.pinned && ids.includes(state.selectedId)) ids.splice(Math.min(5, ids.length - 1), 0, ...ids.splice(ids.indexOf(state.selectedId), 1));
    for (const id of ids) state.launch.set(id, instant ? -BASE_DURATION * 4 : 0.35 + i++ * LAUNCH_GAP);
    state.ghostStart = -1;
    for (const entry of state.after.values()) entry.uniforms.uHead.value = 0;
  }

  function playGhost() {
    state.mode = "auto";
    state.ghostStart = now();
  }

  const TOTAL = 0.35 + 20 * LAUNCH_GAP + BASE_DURATION / 0.85;

  function headFor(entry, id) {
    const t = state.mode === "scrub" ? state.progress * TOTAL : now();
    const launch = state.launch.get(id) ?? 0;
    const duration = BASE_DURATION / (entry.plan?.speed || 1);
    return clamp01((t - launch) / duration);
  }

  function updateRibbons() {
    const t = now();
    shared.uTime.value = t;
    const anySelected = !!state.selectedId;
    for (const [id, entry] of state.before) {
      const head = headFor(entry, id);
      const u = entry.uniforms;
      u.uHead.value = head;
      u.uLive.value = head < 0.999 ? 1 : 0;
      const hot = anySelected && state.selectedId === id;
      u.uHot.value = hot ? 1.4 : 0;
      u.uAlpha.value = anySelected && !hot ? 0.34 : 0.95;
      if (anySelected && !hot) u.uWidth.value = 0.75 * state.dpr;
      else u.uWidth.value = 1.9 * state.dpr;
      let wakeAlpha = 1;
      if (state.fixed?.has(id) && state.ghostStart >= 0) {
        const entryAfter = state.after.get(id);
        const g = entryAfter ? entryAfter.uniforms.uHead.value : 0;
        wakeAlpha = 1 - 0.74 * g;
      }
      u.uWakeAlpha.value = wakeAlpha;
    }
    for (const [id, entry] of state.after) {
      const u = entry.uniforms;
      if (state.ghostStart < 0) {
        u.uHead.value = 0;
        continue;
      }
      const duration = BASE_DURATION / (entry.plan?.speed || 1);
      const head = clamp01((t - state.ghostStart - Math.max(0, entry.index) * 0.09) / duration);
      u.uHead.value = head;
      u.uLive.value = head < 0.999 ? 1 : 0;
      const hot = anySelected && state.selectedId === id;
      const failedAfter = entry.line.fail;
      entry.mesh.material.uniforms.uGhost.value = failedAfter ? 0 : 1;
      u.uHot.value = hot ? 1.2 : 0;
      u.uAlpha.value = anySelected && !hot ? 0.3 : failedAfter ? 0.95 : 0.8;
      u.uWidth.value = (anySelected && !hot ? 0.7 : failedAfter ? 1.7 : 1.2) * state.dpr;
    }
  }

  function pointOf(entry, index) {
    return new THREE.Vector3(entry.line.xyz[index * 3], entry.line.xyz[index * 3 + 1], entry.line.xyz[index * 3 + 2]);
  }

  function focusIndex(entry) {
    if (entry.line.sepIndex >= 0) return entry.line.sepIndex;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < entry.line.points; i += 2) {
      const d = Math.hypot(entry.line.xyz[i * 3], entry.line.xyz[i * 3 + 1] - (entry.line.xyz[1] > 0 ? 1.2 : -1.2));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  function startDolly(immediate = false) {
    const entry = state.before.get(state.selectedId);
    const baseDist = state.cam.baseDistance;
    let toTarget;
    let toDist;
    if (state.pinned && entry) {
      const local = pointOf(entry, focusIndex(entry));
      if (entry.line.sepIndex >= 0) local.lerp(pointOf(entry, entry.line.points - 1), 0.3).multiplyScalar(0.78);
      toTarget = world.localToWorld(local.clone());
      toDist = baseDist * (state.data.orientation === "vertical" ? 0.74 : 0.8);
    } else {
      toTarget = state.cam.baseTarget.clone();
      toDist = baseDist;
    }
    const toPos = toTarget.clone().addScaledVector(state.cam.baseDir, toDist);
    if (immediate) {
      state.cam.pos.copy(toPos);
      state.cam.target.copy(toTarget);
      state.cam.from = null;
      return;
    }
    state.cam.from = { pos: state.cam.pos.clone(), target: state.cam.target.clone() };
    state.cam.to = { pos: toPos, target: toTarget };
    state.cam.t0 = performance.now();
  }

  function stepCamera() {
    if (!state.cam.from) return;
    const t = clamp01((performance.now() - state.cam.t0) / DOLLY_MS);
    const k = ease(t);
    state.cam.pos.lerpVectors(state.cam.from.pos, state.cam.to.pos, k);
    state.cam.target.lerpVectors(state.cam.from.target, state.cam.to.target, k);
    if (t >= 1) state.cam.from = null;
  }

  function updateMark() {
    const entry = state.before.get(state.selectedId || state.featuredId);
    if (!entry) {
      mark.visible = false;
      return;
    }
    const i = focusIndex(entry);
    const p = pointOf(entry, i);
    mark.position.copy(p);
    mark.visible = true;
    mark.quaternion.copy(camera.quaternion).premultiply(world.quaternion.clone().invert());
    const k = state.cam.pos.distanceTo(state.cam.target) / state.cam.baseDistance;
    mark.scale.setScalar(0.55 + 0.45 * k);
  }

  function setSelection(id, pinned) {
    const changed = id !== state.selectedId || pinned !== state.pinned;
    const wasPinned = state.pinned;
    state.selectedId = id || "";
    state.pinned = !!pinned && !!id;
    if (changed && (state.pinned || wasPinned)) startDolly(false);
  }

  function setFeatured(id) {
    state.featuredId = id || "";
  }

  function setInset(px) {
    const next = Math.max(0, Math.round(px));
    if (next === state.inset) return;
    state.inset = next;
    state.cam.from = null;
    frameCamera();
    state.cam.pos.copy(state.cam.basePos);
    state.cam.target.copy(state.cam.baseTarget);
    if (state.selectedId && state.pinned) startDolly(true);
    applyCamera();
  }

  function setProgress(p) {
    state.mode = "scrub";
    state.progress = clamp01(p);
  }

  function pick(x, y) {
    camera.updateMatrixWorld(true);
    world.updateMatrixWorld(true);
    let best = { id: "", d2: 13 * 13 };
    const v = new THREE.Vector3();
    for (const [id, entry] of state.before) {
      const head = entry.uniforms.uHead.value;
      const last = Math.floor(head * (entry.line.points - 1));
      for (let i = 0; i <= last; i += 2) {
        v.set(entry.line.xyz[i * 3], entry.line.xyz[i * 3 + 1], entry.line.xyz[i * 3 + 2]);
        world.localToWorld(v);
        v.project(camera);
        const sx = (v.x * 0.5 + 0.5) * state.cssW;
        const sy = (-v.y * 0.5 + 0.5) * state.cssH;
        const d2 = (sx - x) ** 2 + (sy - y) ** 2;
        if (d2 < best.d2) best = { id, d2 };
      }
    }
    return best.id;
  }

  function renderPass(spotPass, target) {
    shared.uSpotPass.value = spotPass;
    renderer.setRenderTarget(target);
    renderer.setClearColor(spotPass ? 0x000000 : colorOf(PALETTE.chamber), spotPass ? 0 : 1);
    renderer.clear();
    renderer.render(scene, camera);
  }

  function renderFrame() {
    stepCamera();
    applyCamera();
    const reach = state.cam.pos.distanceTo(state.cam.target);
    shared.uDepth.value.set(reach - TUNNEL.halfSpan * 0.9, reach + TUNNEL.halfSpan * 0.9);
    updateRibbons();
    updateMark();
    renderPass(0, targetA);
    renderPass(1, targetB);
    renderer.setRenderTarget(null);
    renderer.setClearColor(colorOf(PALETTE.chamber), 1);
    renderer.render(compositeScene, compositeCamera);
  }

  function snapshot() {
    renderFrame();
    return canvas.toDataURL("image/png");
  }

  function loop() {
    if (!state.running) return;
    requestAnimationFrame(loop);
    if (!state.visible || document.hidden) return;
    renderFrame();
    state.frames++;
    const t = performance.now();
    if (t - state.fpsStamp > 1500) {
      onFrameRate((state.frames * 1000) / (t - state.fpsStamp));
      state.frames = 0;
      state.fpsStamp = t;
    }
  }

  const observer = new IntersectionObserver((entries) => {
    state.visible = entries.some((e) => e.isIntersecting);
  });
  observer.observe(canvas);
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    state.running = false;
    onLost();
  });

  resize();
  requestAnimationFrame(loop);

  return {
    setData,
    setSelection,
    setFeatured,
    setInset,
    setProgress,
    play,
    playGhost,
    pick,
    resize,
    snapshot,
    pause() {
      state.visible = false;
    },
    resume() {
      state.visible = true;
    },
    info() {
      return { ribbons: state.before.size + state.after.size, vertices: [...state.before.values(), ...state.after.values()].reduce((n, e) => n + e.line.points * 2, 0), draws: renderer.info.render.calls, fovDeg: FOV };
    },
    dispose() {
      state.running = false;
      observer.disconnect();
      renderer.dispose();
    },
  };
}
