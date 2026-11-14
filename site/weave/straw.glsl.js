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
  float weftGrow = smoothstep(0.0, 1.0, clamp(aWoven * 1.35 - (aMeta.y / uStrands) * 0.35, 0.0, 1.0));
  float grow = uKind > 0.5 ? 1.0 : weftGrow;
  float hidden = uKind > 0.5 ? 0.0 : ((st > 2.5 || grow < 0.002) ? 1.0 : 0.0);
  if (uKind < 0.5 && st > 1.5 && st < 2.5) hidden = 1.0;
  float slack = (st > 0.5 && st < 1.5) ? 1.0 : 0.0;

  float len = (uKind < 0.5 ? aDim.x : aDim.z);
  float wid = (uKind < 0.5 ? aDim.y : aDim.w);
  float h = aMeta.w * (1.0 + 0.9 * slack) * (uKind > 0.5 ? smoothstep(0.0, 0.6, weftGrow) : 1.0);
  float sgn = uKind < 0.5 ? aRelief : -aRelief;

  float u = position.x;
  float v = position.y;
  float ux = uKind < 0.5 ? (u + 0.5) * grow - 0.5 : u;
  float scaleLen = uKind < 0.5 ? 1.0 : grow;
  float lift = sgn * h * cos(3.14159265 * ux);
  float bulge = 0.5 * h * (1.0 - 4.0 * v * v) * 0.55;
  float dLift = -sgn * h * 3.14159265 * sin(3.14159265 * ux);
  float pulled = (uKind < 0.5 && abs(aMeta.x - uPullRing) < 0.5) ? 1.0 : 0.0;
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
    float lf = lift + bulge + pullLift;
    float rad = aGeo.x + v * wid * prof.x + lf * nrm.x;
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
  vec3 n = normalize(nn + acrossDir * v * 0.85 - alongDir * dLift / max(len, 0.01) * 0.6);
  vec4 world = modelMatrix * vec4(pos, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * n);
  vUv = vec2(u + 0.5, v + 0.5);
  vTone = hash11(aMeta.x * 37.0 + aMeta.y * 11.0 + uKind * 5.0);
  vTint = max(max(repaired, mended), pulled * uPull);
  vRing = aMeta.x;
  vGrow = grow;
  vShade = sgn;
  vSlack = slack;
  vFibre = vec2(v * wid * 150.0 + vTone * 40.0, (u + 0.5) * len * 9.0 + aMeta.y * 3.0);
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

float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 viewDir = normalize(cameraPosition - vWorld);
  if (dot(n, viewDir) < 0.0) n = -n;
  float fw = fwidth(vFibre.x);
  float fibreFade = 1.0 - smoothstep(0.35, 1.1, fw);
  float fine = vnoise(vFibre) * 0.78 + vnoise(vFibre * vec2(2.3, 0.45) + 7.0) * 0.22;
  float streak = (fine - 0.5) * 0.62 * fibreFade;
  float edge = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float end = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float body = mix(0.55, 1.0, smoothstep(0.0, 0.3, edge)) * mix(0.74, 1.0, smoothstep(0.0, 0.3, end));

  vec3 straw = mix(uStrawLow, uStrawHigh, clamp(0.62 + (vTone - 0.5) * 0.5 + streak, 0.0, 1.0));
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
  float back = max(0.0, (dot(-n, uKeyDir) + 0.5) / 1.5);
  float thin = 0.5 + 0.5 * (1.0 - edge);

  vec3 lit = base * (0.34 + 0.86 * key) * body * dim;
  lit += uAccent * rim * 0.34;
  float occlusion = mix(0.8, 1.0, step(0.0, vShade));
  lit *= occlusion;
  vec3 glow = uGlow * back * thin * (0.12 + 1.15 * uLight);
  lit = lit * mix(1.0, 0.46, uLight) + glow * base * 1.2;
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
uniform vec3 uInk;
uniform vec3 uGlow;
uniform float uLight;
varying vec2 vPlane;
void main() {
  float d = length(vec2(vPlane.x - 0.34, vPlane.y - 0.16));
  float under = smoothstep(2.2, 1.2, length(vPlane));
  float soft = smoothstep(3.3, 1.7, d) * 0.2;
  float contact = smoothstep(2.4, 2.05, length(vPlane - vec2(0.12, 0.05))) * 0.26;
  float shadow = clamp(soft * 0.6 + contact * 0.4 + smoothstep(1.2, 0.2, length(vPlane)) * 0.12, 0.0, 0.26);
  float lit = smoothstep(3.8, 0.4, length(vPlane));
  vec3 color = mix(uInk, uGlow, uLight);
  float alpha = mix(shadow, lit, uLight);
  gl_FragColor = vec4(color, alpha);
}
`;
