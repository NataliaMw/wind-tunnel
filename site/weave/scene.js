import * as THREE from "./vendor/three.module.min.js";
import { PALETTE } from "./palette.js";
import { sampleProfile, cellFrame, BRIM_RADIUS, CROWN_HEIGHT } from "./crown.js";
import { patchedCell } from "./gestures.js";
import { VERTEX, FRAGMENT, THREAD_VERTEX, THREAD_FRAGMENT, GROUND_VERTEX, GROUND_FRAGMENT } from "./straw.glsl.js";

THREE.ColorManagement.enabled = false;

const STATE_CODE = { pass: 0, slack: 1, hole: 2, unwoven: 3 };
const NO_B = 4;

function color(hex) {
  return new THREE.Color(hex);
}

function seedNumber(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 997;
}

export function webglAvailable() {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

export function createCloth(canvas, { reducedMotion = false, onFrame = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 60);
  const profile = sampleProfile();
  const group = new THREE.Group();
  scene.add(group);

  const uniforms = {
    uKind: { value: 0 },
    uTime: { value: 0 },
    uPullRing: { value: -1 },
    uPull: { value: 0 },
    uSheet: { value: -2 },
    uHasB: { value: 0 },
    uStrands: { value: 16 },
    uRings: { value: 20 },
    uPatch: { value: new THREE.Vector2(-1, -1) },
    uSeed: { value: 0 },
    uLight: { value: 0 },
    uStrawHigh: { value: color(PALETTE.strawHigh) },
    uStrawLow: { value: color("#c9a73f") },
    uWarp: { value: color(PALETTE.blue) },
    uAccent: { value: color(PALETTE.accent) },
    uKeyDir: { value: new THREE.Vector3(-0.78, 0.52, 0.34).normalize() },
    uRimDir: { value: new THREE.Vector3(0.7, 0.3, -0.55).normalize() },
    uGlow: { value: color(PALETTE.light) },
  };

  const weftMaterial = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...uniforms, uKind: { value: 0 } }, side: THREE.DoubleSide });
  const warpMaterial = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...uniforms, uKind: { value: 1 } }, side: THREE.DoubleSide });
  const threadUniforms = { uRed: { value: color(PALETTE.red) }, uKeyDir: uniforms.uKeyDir, uLight: uniforms.uLight };
  const threadMaterial = new THREE.ShaderMaterial({ vertexShader: THREAD_VERTEX, fragmentShader: THREAD_FRAGMENT, uniforms: threadUniforms });
  const groundMaterial = new THREE.ShaderMaterial({
    vertexShader: GROUND_VERTEX,
    fragmentShader: GROUND_FRAGMENT,
    uniforms: { uShadow: { value: color("#5a4528") }, uGlow: uniforms.uGlow, uLight: uniforms.uLight },
    transparent: true,
    depthWrite: false,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), groundMaterial);
  ground.position.y = -0.012;
  ground.renderOrder = -1;
  group.add(ground);

  let weftMesh = null;
  let warpMesh = null;
  let threads = [];
  let state = null;
  let wovenAmount = new Float32Array(0);
  let tweens = new Map();
  let pull = { ring: -1, value: 0, target: 0 };
  let light = { value: 0, target: 0 };
  let pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let dirty = true;
  let running = false;
  let visible = true;
  let raf = 0;
  let layout = { shiftX: 0.665, radius: 0.43, mobile: false, width: 1, height: 1 };
  let sheetFraction = null;
  let lean = { value: 0 };
  const clock = performance.now();

  function disposeMeshes() {
    for (const mesh of [weftMesh, warpMesh]) {
      if (!mesh) continue;
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    clearThreads();
    weftMesh = warpMesh = null;
  }

  function build(loomA, loomB) {
    disposeMeshes();
    const T = loomA.strands.length;
    const R = loomA.rings.length;
    const N = T * R;
    const aP = new Float32Array(N * 3);
    const aT = new Float32Array(N * 3);
    const aW = new Float32Array(N * 3);
    const aN = new Float32Array(N * 3);
    const aDim = new Float32Array(N * 4);
    const aGeo = new Float32Array(N * 4);
    const aMeta = new Float32Array(N * 4);
    const aState = new Float32Array(N * 2);
    const aRelief = new Float32Array(N);
    const aWoven = new Float32Array(N);
    const aMend = new Float32Array(N);
    const frameList = [];
    for (let k = 0; k < R; k++) {
      for (let i = 0; i < T; i++) {
        const idx = k * T + i;
        const f = cellFrame(profile, { k, i, rings: R, strands: T });
        frameList.push(f);
        aP.set(f.P, idx * 3);
        aT.set(f.T, idx * 3);
        aW.set(f.W, idx * 3);
        aN.set(f.N, idx * 3);
        aGeo.set(f.geo, idx * 4);
        const weftLen = f.arc * 1.02;
        const weftWid = f.pitchReal * 0.95;
        const warpLen = f.pitchReal * 1.04;
        const warpWid = Math.min(f.arc * 0.5, f.pitchReal * 0.5);
        aDim.set([weftLen, weftWid, warpLen, warpWid], idx * 4);
        const lift = Math.min(f.pitchReal * 0.3, f.arc * 0.6);
        aMeta.set([k, i, 0, lift], idx * 4);
        aRelief[idx] = loomA.cells[idx].relief;
      }
    }
    const make = (array, size, dynamic = false) => {
      const attr = new THREE.InstancedBufferAttribute(array, size);
      if (dynamic) attr.setUsage(THREE.DynamicDrawUsage);
      return attr;
    };
    const attrs = {
      aP: make(aP, 3), aT: make(aT, 3), aW: make(aW, 3), aN: make(aN, 3), aDim: make(aDim, 4), aGeo: make(aGeo, 4), aMeta: make(aMeta, 4),
      aState: make(aState, 2, true), aRelief: make(aRelief, 1), aWoven: make(aWoven, 1, true), aMend: make(aMend, 1, true),
    };
    const makeGeometry = () => {
      const geometry = new THREE.InstancedBufferGeometry();
      const base = new THREE.PlaneGeometry(1, 1, 11, 3);
      geometry.index = base.index;
      geometry.setAttribute("position", base.getAttribute("position"));
      for (const [name, attr] of Object.entries(attrs)) geometry.setAttribute(name, attr);
      geometry.instanceCount = N;
      return geometry;
    };
    weftMesh = new THREE.Mesh(makeGeometry(), weftMaterial);
    warpMesh = new THREE.Mesh(makeGeometry(), warpMaterial);
    weftMesh.frustumCulled = false;
    warpMesh.frustumCulled = false;
    group.add(warpMesh, weftMesh);
    state = { T, R, N, attrs, frameList, loomA, loomB: loomB || null, aState, aWoven, aMend };
    wovenAmount = new Float32Array(R);
    for (const material of [weftMaterial, warpMaterial]) {
      material.uniforms.uStrands.value = T;
      material.uniforms.uRings.value = R;
    }
    applyStates(loomA, loomB);
  }

  function applyStates(loomA, loomB) {
    const { aState, attrs } = state;
    for (let idx = 0; idx < state.N; idx++) {
      aState[idx * 2] = STATE_CODE[loomA.cells[idx].state];
      aState[idx * 2 + 1] = loomB ? STATE_CODE[loomB.cells[idx].state] : NO_B;
    }
    attrs.aState.needsUpdate = true;
    const hasB = loomB ? 1 : 0;
    weftMaterial.uniforms.uHasB.value = hasB;
    warpMaterial.uniforms.uHasB.value = hasB;
    state.loomA = loomA;
    state.loomB = loomB || null;
    const patch = patchedCell(uniforms.uSeed.value, loomA);
    for (const material of [weftMaterial, warpMaterial]) material.uniforms.uPatch.value.set(patch.k, patch.i);
    syncThreads(loomA, loomB);
    dirty = true;
  }

  function clearThreads() {
    for (const t of threads) {
      group.remove(t.mesh);
      t.mesh.geometry.dispose();
      for (const knot of t.knots) {
        group.remove(knot);
        knot.geometry.dispose();
      }
    }
    threads = [];
  }

  function holeKey(loom) {
    return loom ? loom.holes.map((h) => `${h.k}:${h.i}`).join(",") : "";
  }

  function syncThreads(loomA, loomB) {
    const key = `${holeKey(loomA)}|${holeKey(loomB)}`;
    if (state.threadKey === key) return;
    state.threadKey = key;
    clearThreads();
    buildThreads(loomA, loomB);
  }

  function threadFor(loom, hole) {
    const f = state.frameList[hole.k * state.T + hole.i];
    const radius = Math.max(0.006, Math.min(f.arc, f.pitchReal) * 0.07);
    const gap = f.arc * 0.5;
    const lift = Math.min(f.pitchReal * 0.3, f.arc * 0.6);
    const point = (t, w, n) => new THREE.Vector3(
      f.P[0] + f.T[0] * t + f.W[0] * w + f.N[0] * n,
      f.P[1] + f.T[1] * t + f.W[1] * w + f.N[1] * n,
      f.P[2] + f.T[2] * t + f.W[2] * w + f.N[2] * n,
    );
    const curve = new THREE.CatmullRomCurve3([
      point(-gap * 1.15, -f.pitchReal * 0.22, lift * 0.4),
      point(-gap * 0.6, f.pitchReal * 0.18, lift * 1.6),
      point(-gap * 0.1, -f.pitchReal * 0.2, lift * 2.1),
      point(gap * 0.35, f.pitchReal * 0.24, lift * 1.8),
      point(gap * 0.9, -f.pitchReal * 0.1, lift * 1.2),
      point(gap * 1.2, f.pitchReal * 0.26, lift * 0.3),
    ]);
    const geometry = new THREE.TubeGeometry(curve, 36, radius, 6, false);
    const mesh = new THREE.Mesh(geometry, threadMaterial);
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    const knots = [curve.getPoint(0.02), curve.getPoint(0.98)].map((at, n) => {
      const knot = new THREE.Mesh(new THREE.SphereGeometry(radius * (n === 0 ? 2.5 : 2.0), 10, 8).scale(1.25, 0.8, 1), threadMaterial);
      knot.position.copy(at);
      knot.frustumCulled = false;
      knot.visible = false;
      group.add(knot);
      return knot;
    });
    return { mesh, knots, total: geometry.index.count, hole, center: new THREE.Vector3(...f.P) };
  }

  function buildThreads(loomA, loomB) {
    const seen = new Map();
    for (const hole of loomA.holes) seen.set(`${hole.k}:${hole.i}`, { hole, in: "A" });
    if (loomB) for (const hole of loomB.holes) {
      const key = `${hole.k}:${hole.i}`;
      seen.set(key, { hole, in: seen.has(key) ? "AB" : "B" });
    }
    for (const entry of seen.values()) {
      const t = threadFor(loomA, entry.hole);
      t.in = entry.in;
      threads.push(t);
    }
  }

  function updateThreadVisibility() {
    const { loomA, loomB } = state;
    for (const t of threads) {
      const { k, i } = t.hole;
      const growth = Math.max(0, (wovenAmount[k] - 0.8) / 0.2);
      let show = false;
      let mended = state.aMend.at(k * state.T + i) > 0.5;
      const covered = loomB && sheetFraction !== null && projectedX(t.center) < sheetNdc();
      const inA = loomA.cells[k * state.T + i].state === "hole";
      const inB = loomB ? loomB.cells[k * state.T + i].state === "hole" : false;
      if (covered) show = inB;
      else show = inA && !mended;
      t.mesh.visible = show && growth > 0.01;
      t.mesh.geometry.setDrawRange(0, Math.floor(t.total * Math.min(1, growth)));
      for (const knot of t.knots) knot.visible = show && growth > 0.97;
    }
  }

  const tmp = new THREE.Vector3();
  function projectedX(v) {
    tmp.copy(v).applyMatrix4(group.matrixWorld).project(camera);
    return tmp.x;
  }

  function sheetNdc() {
    return sheetFraction * 2 - 1;
  }

  function updateSheetUniform() {
    const value = sheetFraction === null ? -2 : sheetNdc();
    weftMaterial.uniforms.uSheet.value = value;
    warpMaterial.uniforms.uSheet.value = value;
  }

  function placeCamera() {
    const w = layout.width;
    const h = layout.height;
    const elevation = layout.mobile ? 47 : 51;
    const radiusPx = layout.mobile ? Math.min(w * 0.46, h * 0.5) : h * layout.radius;
    const fov = camera.fov;
    const dist = (BRIM_RADIUS * 0.5 * h) / (radiusPx * Math.tan((fov * Math.PI) / 360));
    const leanAmount = lean.value;
    const target = new THREE.Vector3(0, CROWN_HEIGHT * (layout.mobile ? 0.3 : 0.38), 0);
    if (pull.ring >= 0 && state) {
      const f = state.frameList[pull.ring * state.T];
      target.y += (f.P[1] - target.y) * leanAmount * 0.5;
      target.x += 0;
    }
    const d = dist * (1 - 0.16 * leanAmount);
    const el = (elevation * Math.PI) / 180 + (reducedMotion ? 0 : pointer.sy * 0.045) - leanAmount * 0.06;
    const az = (reducedMotion ? 0 : pointer.sx * 0.05);
    camera.position.set(Math.sin(az) * Math.cos(el) * d + target.x, Math.sin(el) * d + target.y, Math.cos(az) * Math.cos(el) * d + target.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    const cx = layout.mobile ? 0.5 : layout.shiftX + 0.075 * leanAmount;
    const cy = layout.mobile ? 0.5 : 0.465;
    camera.setViewOffset(w, h, (0.5 - cx) * w, (0.5 - cy) * h, w, h);
    camera.updateMatrixWorld();
    group.updateMatrixWorld(true);
  }

  function frame(now) {
    raf = 0;
    if (!state || !visible) {
      running = false;
      return;
    }
    const dt = Math.min(0.05, (now - (frame.last || now)) / 1000);
    frame.last = now;
    let moving = false;
    for (const [k, tw] of tweens) {
      tw.t += dt * 1000;
      const p = Math.min(1, tw.t / tw.ms);
      wovenAmount[k] = p;
      for (let i = 0; i < state.T; i++) state.aWoven[k * state.T + i] = p;
      if (p >= 1) tweens.delete(k);
      moving = true;
      state.attrs.aWoven.needsUpdate = true;
    }
    const easePull = 1 - Math.exp(-dt * 7);
    if (Math.abs(pull.target - pull.value) > 0.001) {
      pull.value += (pull.target - pull.value) * easePull;
      moving = true;
    } else pull.value = pull.target;
    if (Math.abs(light.target - light.value) > 0.001) {
      light.value += (light.target - light.value) * (1 - Math.exp(-dt * 6));
      moving = true;
    } else light.value = light.target;
    if (!reducedMotion) {
      const nx = pointer.sx + (pointer.x - pointer.sx) * (1 - Math.exp(-dt * 4));
      const ny = pointer.sy + (pointer.y - pointer.sy) * (1 - Math.exp(-dt * 4));
      if (Math.abs(nx - pointer.sx) > 0.0005 || Math.abs(ny - pointer.sy) > 0.0005) moving = true;
      pointer.sx = nx;
      pointer.sy = ny;
    }
    lean.value = pull.value;
    const time = (now - clock) / 1000;
    for (const material of [weftMaterial, warpMaterial]) {
      material.uniforms.uTime.value = time;
      material.uniforms.uPull.value = pull.value;
      material.uniforms.uPullRing.value = pull.ring;
      material.uniforms.uLight.value = light.value;
    }
    uniforms.uLight.value = light.value;
    updateSheetUniform();
    if (moving || dirty) {
      placeCamera();
      updateThreadVisibility();
      renderer.render(scene, camera);
      dirty = false;
      onFrame();
    }
    if (moving || tweens.size || pull.value !== pull.target || light.value !== light.target) raf = requestAnimationFrame(frame);
    else running = false;
  }

  function kick() {
    dirty = true;
    if (running || !visible) return;
    running = true;
    frame.last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function resize(width, height, mobile, dpr = window.devicePixelRatio || 1) {
    layout = { ...layout, width, height, mobile };
    renderer.setPixelRatio(Math.min(dpr, 3));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    kick();
  }

  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    if (visible) kick();
  }) : null;
  observer?.observe(canvas);

  function setLoom(loomA, loomB = null, seedKey = "") {
    uniforms.uSeed.value = seedNumber(seedKey);
    weftMaterial.uniforms.uSeed.value = uniforms.uSeed.value;
    warpMaterial.uniforms.uSeed.value = uniforms.uSeed.value;
    build(loomA, loomB);
    kick();
  }

  function update(loomA, loomB = state?.loomB || null) {
    if (!state) return;
    applyStates(loomA, loomB);
    const woven = loomA.rings.map((r) => r.woven);
    woven.forEach((isWoven, k) => {
      if (isWoven && wovenAmount[k] === 0 && !tweens.has(k)) weaveRing(k);
    });
    kick();
  }

  function weaveRing(k, ms = 1500) {
    if (!state) return;
    if (reducedMotion) {
      settleRing(k);
      return;
    }
    tweens.set(k, { t: 0, ms });
    kick();
  }

  function settleRing(k) {
    wovenAmount[k] = 1;
    for (let i = 0; i < state.T; i++) state.aWoven[k * state.T + i] = 1;
    state.attrs.aWoven.needsUpdate = true;
    kick();
  }

  function settleAll() {
    if (!state) return;
    tweens.clear();
    for (let k = 0; k < state.R; k++) if (state.loomA.rings[k].woven) settleRing(k);
    kick();
  }

  function resetWeaving() {
    if (!state) return;
    tweens.clear();
    wovenAmount.fill(0);
    state.aWoven.fill(0);
    state.attrs.aWoven.needsUpdate = true;
    kick();
  }

  function setPull(ring) {
    if (ring === null || ring === undefined || ring < 0) {
      pull.target = 0;
    } else {
      pull.ring = ring;
      pull.target = 1;
    }
    kick();
  }

  function setLight(on) {
    light.target = on ? 1 : 0;
    kick();
  }

  function setSheet(fraction) {
    sheetFraction = fraction;
    kick();
  }

  function setLoomB(loomB) {
    if (!state) return;
    applyStates(state.loomA, loomB);
    kick();
  }

  function mend(k, i, on = true) {
    if (!state) return;
    state.aMend[k * state.T + i] = on ? 1 : 0;
    state.attrs.aMend.needsUpdate = true;
    kick();
  }

  function setPointer(nx, ny) {
    pointer.x = nx;
    pointer.y = ny;
    if (!reducedMotion) kick();
  }

  function pick(clientX, clientY) {
    if (!state) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best = null;
    let bestDistance = 26;
    const v = new THREE.Vector3();
    for (let k = 0; k < state.R; k++) {
      if (!state.loomA.rings[k].woven) continue;
      for (let i = 0; i < state.T; i++) {
        const f = state.frameList[k * state.T + i];
        v.set(f.P[0], f.P[1], f.P[2]).applyMatrix4(group.matrixWorld).project(camera);
        const px = (v.x * 0.5 + 0.5) * rect.width;
        const py = (-v.y * 0.5 + 0.5) * rect.height;
        const d = Math.hypot(px - x, py - y);
        if (d < bestDistance) {
          bestDistance = d;
          best = { k, i };
        }
      }
    }
    return best;
  }

  function project(k, i) {
    if (!state || !state.frameList[k * state.T + i]) return null;
    const f = state.frameList[k * state.T + i];
    const rect = canvas.getBoundingClientRect();
    const v = new THREE.Vector3(f.P[0], f.P[1], f.P[2]).applyMatrix4(group.matrixWorld).project(camera);
    return { x: (v.x * 0.5 + 0.5) * rect.width, y: (-v.y * 0.5 + 0.5) * rect.height };
  }

  function renderNow() {
    if (!state) return;
    placeCamera();
    updateThreadVisibility();
    renderer.render(scene, camera);
  }

  function dispose() {
    observer?.disconnect();
    cancelAnimationFrame(raf);
    disposeMeshes();
    renderer.dispose();
  }

  return { setLoom, update, setLoomB, weaveRing, settleAll, resetWeaving, setPull, setLight, setSheet, mend, setPointer, pick, project, resize, renderNow, dispose, info: () => ({ instances: state ? state.N : 0, quadsPerInstance: 11 * 3, strands: state ? state.T : 0, rings: state ? state.R : 0, threads: threads.map((t) => ({ k: t.hole.k, i: t.hole.i, visible: t.mesh.visible, drawn: t.mesh.geometry.drawRange.count, total: t.total })) }) };
}
