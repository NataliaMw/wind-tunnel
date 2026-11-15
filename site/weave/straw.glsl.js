export const VERTEX = `
precision highp float;
attribute vec3 aP;
attribute vec3 aT;
attribute vec3 aW;
attribute vec3 aN;
attribute vec4 aDim;
attribute vec4 aGeo;
attribute vec4 aMeta;
attribute vec2 aState;
attribute float aRelief;
attribute float aWoven;
attribute float aMend;
uniform float uKind;
uniform float uTime;
uniform float uPullRing;
uniform float uPull;
uniform float uSheet;
uniform float uHasB;
uniform float uStrands;
uniform float uSeed;
uniform float uRings;
uniform vec2 uPatch;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vTone;
varying float vTint;
varying float vRing;
varying float vGrow;
varying float vShade;
varying vec2 vFibre;
varying float vSlack;
varying float vGhost;
varying float vPatch;
varying float vTail;
varying vec3 vAcross;
varying float vV;

float hash11(float n) { return fract(sin(n * 127.1 + uSeed) * 43758.5453); }

void main() {
  float stA = aState.x;
  float stB = aState.y;
  vec4 centre = projectionMatrix * viewMatrix * modelMatrix * vec4(aP, 1.0);
  float covered = (uHasB > 0.5 && centre.x / centre.w < uSheet) ? 1.0 : 0.0;
  float st = (covered > 0.5 && stB < 2.5) ? stB : stA;
  float repaired = covered > 0.5 && stA > 1.5 && stA < 2.5 && st < 1.5 ? 1.0 : 0.0;
  float mended = aMend > 0.5 ? 1.0 : 0.0;
  if (mended > 0.5 && st > 1.5 && st < 2.5) st = 0.0;
  float weftGrow = smoothstep(0.0, 1.0, clamp(aWoven * 1.75 - (aMeta.y / uStrands) * 0.75, 0.0, 1.0));
  float grow = uKind > 0.5 ? 1.0 : weftGrow;
  float ghost = (uKind < 0.5 && (st > 2.5 || grow < 0.002)) ? 1.0 : 0.0;
  float hidden = 0.0;
  if (uKind < 0.5 && st > 1.5 && st < 2.5) hidden = 1.0;
  float slack = (st > 0.5 && st < 1.5) ? 1.0 : 0.0;
  float cellHash = hash11(aMeta.x * 13.0 + aMeta.y * 7.0 + 3.0);
  float mendedStrip = (uKind < 0.5 && ghost < 0.5 && abs(aMeta.x - uPatch.x) < 0.5 && abs(aMeta.y - uPatch.y) < 0.5) ? 1.0 : 0.0;

  float len = (uKind < 0.5 ? aDim.x : aDim.z);
  float wid = (uKind < 0.5 ? aDim.y : aDim.w);
  float u = position.x;
  float v = position.y;
  if (uKind < 0.5) {
    wid *= 0.86 + 0.26 * cellHash;
    wid *= 1.0 - 0.36 * pow(abs(u * 2.0), 4.0);
    wid *= 1.0 + 0.24 * mendedStrip;
    if (ghost > 0.5) wid *= 0.13;
  } else {
    float tail = aMeta.x > uRings - 1.5 ? 1.0 : 0.0;
    wid *= 1.0 - tail * 0.8 * smoothstep(0.15, 0.5, u);
  }
  float h = aMeta.w * (1.0 + 0.9 * slack + 0.55 * mendedStrip) * (uKind > 0.5 ? smoothstep(0.0, 0.6, weftGrow) : 1.0);
  if (ghost > 0.5) h = 0.0;
  float sgn = uKind < 0.5 ? aRelief : -aRelief;

  float ux = uKind < 0.5 ? (u + 0.5) * grow - 0.5 : u;
  if (ghost > 0.5) ux = u;
  float scaleLen = uKind < 0.5 ? 1.0 : grow;
  float lift = sgn * h * cos(3.14159265 * ux);
  float bulge = 0.5 * h * (1.0 - 4.0 * v * v) * 0.55;
  float dLift = -sgn * h * 3.14159265 * sin(3.14159265 * ux);
  float pulled = (uKind < 0.5 && ghost < 0.5 && abs(aMeta.x - uPullRing) < 0.5) ? 1.0 : 0.0;
  float pullLift = pulled * uPull * (0.17 + 0.09 * sin(aMeta.y * 0.9 + uTime * 2.2) + 0.05 * cos(aMeta.y * 0.35));

  float theta0 = atan(aP.z, aP.x);
  vec2 prof = aGeo.zw;
  vec2 nrm = vec2(dot(aN, vec3(cos(theta0), 0.0, sin(theta0))), aN.y);
  vec3 pos;
  vec3 nn;
  vec3 alongDir;
  vec3 acrossDir;
  if (uKind < 0.5) {
    float ang = theta0 + ux * len / max(aGeo.x, 0.03);
    float wobbleAmp = hash11(aMeta.x * 3.1 + 1.7) > 0.8 ? 0.026 : 0.005;
    float wobble = wobbleAmp * sin(ang * 2.0 + aMeta.x * 1.3) * (ghost > 0.5 ? 0.0 : 1.0);
    float lf = lift + bulge + pullLift;
    float rad = aGeo.x + wobble + v * wid * prof.x + lf * nrm.x;
    float yy = aGeo.y + v * wid * prof.y + lf * nrm.y;
    pos = vec3(rad * cos(ang), yy, rad * sin(ang));
    nn = vec3(nrm.x * cos(ang), nrm.y, nrm.x * sin(ang));
    alongDir = vec3(-sin(ang), 0.0, cos(ang));
    acrossDir = vec3(prof.x * cos(ang), prof.y, prof.x * sin(ang));
  } else {
    alongDir = aW;
    acrossDir = aT;
    pos = aP + alongDir * (ux * len * scaleLen) + acrossDir * (v * wid) + aN * (lift + bulge);
    nn = aN;
  }
  if (hidden > 0.5) pos = aP - aN * 4.0;
  vec3 n = normalize(nn - alongDir * dLift / max(len, 0.01) * 0.6);
  vec4 world = modelMatrix * vec4(pos, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * n);
  vAcross = normalize(mat3(modelMatrix) * acrossDir);
  vV = v;
  vUv = vec2(u + 0.5, v + 0.5);
  vTone = hash11(aMeta.x * 37.0 + aMeta.y * 11.0 + uKind * 5.0);
  vTint = max(max(repaired, mended), pulled * uPull);
  vRing = aMeta.x;
  vGrow = grow;
  vShade = sgn;
  vSlack = slack;
  vGhost = ghost;
  vPatch = mendedStrip;
  vTail = (uKind > 0.5 && aMeta.x > uRings - 1.5) ? 1.0 : 0.0;
  float offA = hash11(aMeta.x * 91.0 + aMeta.y * 17.0 + uKind * 3.0) * 70.0;
  float offB = hash11(aMeta.x * 53.0 + aMeta.y * 29.0 + 9.0) * 90.0;
  vFibre = vec2(v * wid * 150.0 + vTone * 40.0 + offB, (u + 0.5) * len * 9.0 + aMeta.y * 3.0 + offA);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const FRAGMENT = `
precision highp float;
uniform float uKind;
uniform float uLight;
uniform float uPullRing;
uniform float uPull;
uniform vec3 uStrawHigh;
uniform vec3 uStrawLow;
uniform vec3 uWarp;
uniform vec3 uAccent;
uniform vec3 uKeyDir;
uniform vec3 uRimDir;
uniform vec3 uGlow;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vTone;
varying float vTint;
varying float vRing;
varying float vGrow;
varying float vShade;
varying vec2 vFibre;
varying float vSlack;
varying float vGhost;
varying float vPatch;
varying float vTail;
varying vec3 vAcross;
varying float vV;

float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  float end = 1.0 - abs(vUv.x * 2.0 - 1.0);
  if (vGhost > 0.5) {
    if (fract(vUv.x * 5.0) > 0.52) discard;
    gl_FragColor = vec4(uAccent * mix(0.92, 0.7, uLight) + uLight * 0.15, 1.0);
    return;
  }
  float filament = vnoise(vec2(vFibre.x * 2.4, 5.0 + vTone * 30.0));
  if (uKind < 0.5 && end < 0.035 + 0.13 * filament * filament) discard;
  if (vTail > 0.5 && (1.0 - vUv.x) < 0.05 + 0.22 * filament) discard;

  vec3 n = normalize(vNormal + vAcross * (vV * 0.85));
  vec3 viewDir = normalize(cameraPosition - vWorld);
  if (dot(n, viewDir) < 0.0) n = -n;
  float fw = fwidth(vFibre.x);
  float fibreFade = 1.0 - smoothstep(0.35, 1.1, fw);
  float fine = vnoise(vFibre) * 0.78 + vnoise(vFibre * vec2(2.3, 0.45) + 7.0) * 0.22;
  float streak = (fine - 0.5) * 0.62 * fibreFade;
  float edge = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float endDark = 0.88 + 0.12 * vnoise(vec2(vFibre.x * 0.3, vTone * 50.0));
  float body = mix(0.55, 1.0, smoothstep(0.0, 0.3, edge)) * mix(endDark, 1.0, smoothstep(0.0, 0.22, end));

  vec3 straw = mix(uStrawLow, uStrawHigh, clamp(0.62 + (vTone - 0.5) * 0.5 + streak, 0.0, 1.0));
  if (vPatch > 0.5) straw = mix(straw, uStrawHigh * 1.04, 0.72);
  vec3 warp = uWarp * (0.82 + (vTone - 0.5) * 0.35 + streak * 0.55);
  vec3 base = uKind < 0.5 ? straw : warp;
  if (vSlack > 0.5) base = mix(base, uStrawLow, 0.45);
  base = mix(base, uAccent * 1.15, vTint * 0.55);
  float dim = 1.0;
  if (uKind < 0.5 && uPull > 0.01) dim = mix(1.0, abs(vRing - uPullRing) < 0.5 ? 1.0 : 0.74, uPull);
  if (uKind > 0.5 && uPull > 0.01) dim = mix(1.0, 0.7, uPull);

  float wrap = 0.45;
  float key = max(0.0, (dot(n, uKeyDir) + wrap) / (1.0 + wrap));
  float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 2.4) * (0.5 + 0.5 * dot(n, uRimDir));
  float thin = 0.55 + 0.6 * (1.0 - edge);

  vec3 lit = base * (0.34 + 0.86 * key) * body * dim;
  lit += uAccent * rim * 0.34;
  float occlusion = mix(0.8, 1.0, step(0.0, vShade));
  lit *= occlusion;
  if (vPatch > 0.5) lit *= 0.94 + 0.1 * smoothstep(0.0, 0.12, edge);

  float transmit = clamp((0.5 + streak) * thin * body, 0.0, 1.3);
  vec3 through = uKind < 0.5
    ? mix(base, uGlow * vec3(1.0, 0.8, 0.42), 0.62) * (0.4 + 0.95 * transmit) * dim
    : uWarp * 0.34 + uAccent * rim * 0.18;
  through = mix(through, uAccent * 1.4, vTint * 0.5);
  lit = mix(lit, through, uLight);
  lit += vTint * (1.0 - vGrow) * uAccent * 0.9;
  gl_FragColor = vec4(lit, 1.0);
}
`;

export const THREAD_VERTEX = `
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const THREAD_FRAGMENT = `
precision highp float;
uniform vec3 uRed;
uniform vec3 uKeyDir;
uniform float uLight;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vec3 n = normalize(vNormal);
  float key = max(0.0, (dot(n, uKeyDir) + 0.4) / 1.4);
  vec3 c = uRed * (0.55 + 0.6 * key) + uRed * uLight * 0.25;
  gl_FragColor = vec4(c, 1.0);
}
`;

export const GROUND_VERTEX = `
varying vec2 vPlane;
void main() {
  vPlane = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const GROUND_FRAGMENT = `
precision highp float;
uniform vec3 uShadow;
uniform vec3 uGlow;
uniform float uLight;
varying vec2 vPlane;
void main() {
  float r = length(vPlane);
  float dropShade = smoothstep(2.75, 1.85, length(vPlane - vec2(0.32, 0.1))) * 0.13;
  float contact = smoothstep(2.32, 2.06, r) * 0.1 + smoothstep(1.3, 0.2, r) * 0.07;
  float shadow = clamp(dropShade + contact, 0.0, 0.22);
  float lit = smoothstep(2.9, 1.55, r);
  vec3 color = mix(uShadow, uGlow, uLight);
  float alpha = mix(shadow, lit, uLight);
  gl_FragColor = vec4(color, alpha);
}
`;
