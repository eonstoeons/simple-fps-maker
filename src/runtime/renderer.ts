/**
 * The game's WebGL2 renderer.
 *
 * The world is drawn into a small off-screen picture (its size set by the
 * visual style) and then scaled up to the screen with hard pixel edges, so
 * the game keeps its early-90s look on any screen:
 *
 *   Authentic DOS Era: about 200 lines, colours reduced with ordered dither.
 *   Enhanced 90s: about 400 lines, smoother distant textures.
 *   High-Resolution Retro: full screen resolution, still crisp pixel textures.
 */
import { SKIES, type SkyId } from '../project/skies';
import type { Environment } from '../project/types';
import { compile, hexToRgb, invert, lookDir, multiply, perspective, uniforms, type Mat4 } from './gl';
import { REACH_SIZE, type ReachTile } from './lightReach';
import { MeshBuilder, VERTEX_FLOATS } from './mesh';

export type Preset = 'dos' | 'enhanced' | 'hires';

export const PRESETS: { id: Preset; name: string; lines: number | null }[] = [
  { id: 'dos', name: 'Authentic DOS Era', lines: 200 },
  { id: 'enhanced', name: 'Enhanced 90s', lines: 400 },
  { id: 'hires', name: 'High-Resolution Retro', lines: null },
];

export const TEX_SIZE = 64;
/** Creators' pictures bigger than TEX_SIZE keep their pixels, up to this size, in a set of bigger layers. */
export const BIG_TEX_SIZE = 256;
/** Graphics memory the bigger layers may take (bigger pictures beyond it are shrunk, smoothly, to TEX_SIZE). */
const BIG_BUDGET = 64 * 1024 * 1024;
/**
 * Texture arrays of TEX_SIZE pictures. A graphics card may hold as few as 256 layers in one array;
 * a map with more pictures than that (many creatures, a boss) spills into the next array. Every
 * WebGL 2 card gives the world shader at least 16 texture units: up to 14 arrays, the bigger
 * pictures and the lamps' reach.
 */
const BANKS = 14;
/** Texture units: the world's arrays are on 0 … BANKS - 1, the bigger pictures next, then the lamps' reach. */
const BIG_UNIT = BANKS;
const REACH_UNIT = BANKS + 1;
/** Slots of REACH_SIZE × REACH_SIZE cells in the lamps' reach texture. */
const REACH_SLOTS = [16, 8] as const;

/**
 * Pretend the graphics card is smaller (tests: sfm.play.limitGpu): at most this many layers in one
 * texture array, from the next game started. null: as the card says.
 */
export const gpuLimits: { layers: number | null } = { layers: null };

/** One texture array: the pictures with the world's layer numbers start … start + count - 1. */
interface Bank {
  tex: WebGLTexture;
  size: number;
  start: number;
  count: number;
}

// The world's pictures in one texture array (as almost always): one plain lookup.
const PICK_ONE = `vec4 pick(vec2 uv, float layer) { return texture(uTex, vec3(uv, layer)); }`;
// `n` arrays (a very full map on a small graphics card) and the creator's big pictures after them: the layer
// number says which. Gradients are taken once, outside the choice, so every array is sampled alike.
const pickMany = (n: number) => `
${Array.from({ length: n - 1 }, (_, i) => `uniform sampler2DArray uTex${i + 1};`).join('\n')}
uniform sampler2DArray uTexBig;
uniform float uBank[${n}];
vec4 pick(vec2 uv, float layer) {
  vec2 gx = dFdx(uv);
  vec2 gy = dFdy(uv);
  if (layer < uBank[0]) return textureGrad(uTex, vec3(uv, layer), gx, gy);
${Array.from({ length: n - 1 }, (_, i) => `  if (layer < uBank[${i + 1}]) return textureGrad(uTex${i + 1}, vec3(uv, layer - uBank[${i}]), gx, gy);`).join('\n')}
  return textureGrad(uTexBig, vec3(uv, layer - uBank[${n - 1}]), gx, gy);
}`;

const WORLD_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in float aLayer;
layout(location=3) in float aLight;
layout(location=4) in float aOutdoor;
layout(location=5) in float aFx;
uniform mat4 uViewProj;
uniform float uTime;
// 1 while drawing the water's surface: it waves gently.
uniform float uWater;
out vec2 vUV;
flat out float vLayer;
out float vLight;
out float vOutdoor;
out vec3 vWorld;
float hash(float n) { return fract(sin(n) * 43758.5453); }
// Light effects (mesh.ts lightFxCode): 1 flicker, 2 pulse, 3 strobe, 4 fire, 5 glow; +8 flowing liquid; phase = floor(fx / 16).
float fxLight(float kind, float phase, float t) {
  if (kind < 0.5) return 1.0;
  if (kind < 1.5) {
    float k = floor(t * 9.0 + phase * 13.0);
    return hash(k + phase) < 0.22 ? 0.3 : (hash(k * 1.7) < 0.1 ? 0.65 : 1.0);
  }
  if (kind < 2.5) return 0.62 + 0.38 * sin(t * 2.6 + phase * 6.2832);
  if (kind < 3.5) return fract(t * 1.3 + phase) < 0.16 ? 1.15 : 0.28;
  if (kind < 4.5) {
    float k = floor(t * 14.0 + phase * 7.0);
    return 0.78 + 0.22 * hash(k) + 0.08 * sin(t * 5.0 + phase);
  }
  return 0.9 + 0.1 * sin(t * 1.8 + phase * 6.2832);
}
void main() {
  vUV = aUV;
  vLayer = aLayer;
  float fx = aFx;
  float phase = floor(fx / 16.0);
  float low = fx - phase * 16.0;
  float flow = low >= 7.5 ? 1.0 : 0.0;
  float kind = low - flow * 8.0;
  vLight = aLight * fxLight(kind, phase / 64.0, uTime);
  if (flow > 0.5) vUV += vec2(uTime * 0.045, uTime * 0.025);
  vOutdoor = aOutdoor;
  vec3 pos = aPos;
  if (uWater > 0.5) pos.y += (sin(pos.x * 3.1 + uTime * 1.7) + sin(pos.z * 2.7 + uTime * 1.3)) * 0.012;
  vWorld = pos;
  gl_Position = uViewProj * vec4(pos, 1.0);
}`;

const SHADE = `
uniform vec3 uEye;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uAmbient;
uniform vec3 uTint;
uniform float uDither;
uniform float uFlash;
// "Change the darkness" (a story action): the map's own light (its cells, the sky, the ambient floor) times this.
uniform float uDim;
float bayer4(vec2 p) {
  ivec2 i = ivec2(mod(p, 4.0));
  int idx = i.x + i.y * 4;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[idx]) + 0.5) / 16.0;
}
vec3 finish(vec3 c, vec3 world) {
  float d = distance(world, uEye);
  float fog = 1.0 - exp(-pow(d * uFogDensity, 2.0));
  c = mix(c, uFogColor, clamp(fog, 0.0, 1.0));
  if (uDither > 0.0) {
    float levels = 20.0;
    c = floor(c * levels + bayer4(gl_FragCoord.xy)) / levels;
  }
  return c;
}`;

const WORLD_FS = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uTex;
in vec2 vUV;
flat in float vLayer;
in float vLight;
in float vOutdoor;
in vec3 vWorld;
uniform vec3 uSkyLight;
// The player's flashlight: colour × brightness (zero when off), where it shines from and to,
// and its cone (cosine of the outer edge, cosine where it is full strength) and reach.
uniform vec3 uTorchColor;
uniform vec3 uTorchPos;
uniform vec3 uTorchDir;
uniform vec3 uTorchCone;
// Lamps and other glowing things near the player: position and reach, and colour × strength.
#define MAX_LIGHTS 16
uniform int uLightCount;
uniform vec4 uLightPos[MAX_LIGHTS];
uniform vec3 uLightColor[MAX_LIGHTS];
// Where each lamp's light can get to through open space (see lightReach.ts): x, y the first map
// cell of its window, z, w that window's corner in uReach (z < 0: no window, it reaches everywhere).
// uReach holds, for each cell of a window, the lowest and highest height the light reaches there.
#define REACH_SIZE ${REACH_SIZE}.0
uniform vec4 uLightReach[MAX_LIGHTS];
uniform highp sampler2D uReach;
uniform float uWater;
uniform float uTime;
out vec4 outColor;
${SHADE}
/*PICK*/
float reaches(int i, vec3 p) {
  vec4 r = uLightReach[i];
  if (r.z < 0.0) return 1.0;
  vec2 c = floor(p.xz) - r.xy;
  if (c.x < 0.0 || c.y < 0.0 || c.x >= REACH_SIZE || c.y >= REACH_SIZE) return 0.0;
  vec2 band = texelFetch(uReach, ivec2(c + r.zw), 0).rg;
  return p.y >= band.x && p.y <= band.y ? 1.0 : 0.0;
}
// probe: the point looked at, nudged towards the viewer, so it is in the open cell the surface faces.
vec3 glows(vec3 world, vec3 probe) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < MAX_LIGHTS; i++) {
    if (i >= uLightCount) break;
    float k = clamp(1.0 - length(world - uLightPos[i].xyz) / uLightPos[i].w, 0.0, 1.0);
    if (k > 0.0) sum += uLightColor[i] * k * k * reaches(i, probe);
  }
  return sum;
}
vec3 torch(vec3 world) {
  vec3 to = world - uTorchPos;
  float dist = max(length(to), 0.001);
  float c = dot(to / dist, uTorchDir);
  float cone = smoothstep(uTorchCone.x, uTorchCone.y, c);
  float reach = clamp(1.0 - dist / uTorchCone.z, 0.0, 1.0);
  // A soft spill around the beam so the edge of the cone is not the only thing lit.
  float spill = 0.12 * smoothstep(uTorchCone.x - 0.25, uTorchCone.x, c);
  return uTorchColor * (cone + spill) * reach * reach;
}
void main() {
  // The surface's facing side (towards the viewer), from how the position changes across the screen.
  vec3 across = cross(dFdx(vWorld), dFdy(vWorld));
  float al = length(across);
  vec3 probe = al > 1e-12 ? vWorld + across * (sign(dot(across, uEye - vWorld)) * 0.02 / al) : vWorld;
  vec4 t = pick(vUV, vLayer);
  // Water: two layers of ripples drifting across each other, and see-through.
  if (uWater > 0.5) t = mix(t, pick(vUV * 0.8 + vec2(-uTime * 0.03, uTime * 0.05), vLayer), 0.5);
  else if (t.a < 0.5) discard;
  float d = distance(vWorld, uEye);
  float lit = vLight * clamp(1.18 - d * 0.045, 0.35, 1.0);
  // Under the open sky, the sky's own light (bright sun, grey cloud, warm dusk, dark night).
  vec3 light = max(vec3(lit) * mix(vec3(1.0), uSkyLight, vOutdoor), vec3(uAmbient)) * uDim;
  // Muzzle flash: a quick warm light around the player (it, the flashlight and lamps are not dimmed).
  light += uFlash * clamp(1.0 - d * 0.16, 0.0, 1.0);
  if (uTorchColor.r + uTorchColor.g + uTorchColor.b > 0.0) light += torch(vWorld);
  if (uLightCount > 0) light += glows(vWorld, probe);
  vec3 c = t.rgb * light * uTint * mix(vec3(1.0), vec3(1.12, 1.0, 0.8), clamp(uFlash, 0.0, 1.0));
  outColor = vec4(finish(c, vWorld), uWater > 0.5 ? t.a : 1.0);
}`;

const LINE_VS = `#version 300 es
layout(location=0) in vec4 aPos;
uniform mat4 uViewProj;
out float vAlpha;
out vec3 vWorld;
void main() {
  vAlpha = aPos.w;
  vWorld = aPos.xyz;
  gl_Position = uViewProj * vec4(aPos.xyz, 1.0);
}`;

const LINE_FS = `#version 300 es
precision highp float;
in float vAlpha;
in vec3 vWorld;
uniform vec3 uColor;
out vec4 outColor;
${SHADE}
void main() {
  outColor = vec4(finish(uColor, vWorld), vAlpha);
}`;

// Specks (weather, fireflies, dust motes): square points sized by distance, corners cut off when large.
const POINT_VS = `#version 300 es
layout(location=0) in vec4 aPos;
layout(location=1) in vec4 aColor;
uniform mat4 uViewProj;
uniform float uPixels;
out vec3 vColor;
out vec3 vWorld;
void main() {
  vColor = aColor.rgb;
  vWorld = aPos.xyz;
  gl_Position = uViewProj * vec4(aPos.xyz, 1.0);
  gl_PointSize = clamp(aPos.w * uPixels / max(gl_Position.w, 0.05), 1.0, 6.0);
}`;

const POINT_FS = `#version 300 es
precision highp float;
in vec3 vColor;
in vec3 vWorld;
out vec4 outColor;
${SHADE}
void main() {
  vec2 q = abs(gl_PointCoord - 0.5);
  if (q.x + q.y > 0.8) discard;
  outColor = vec4(finish(vColor, vWorld), 1.0);
}`;

const SKY_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vNdc;
void main() {
  vNdc = P[gl_VertexID];
  gl_Position = vec4(P[gl_VertexID], 0.9999, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat4 uInvViewProj;
uniform float uTime;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform float uSunSize;
uniform float uSunGlow;
uniform float uClouds;
uniform vec3 uCloudColor;
uniform float uStars;
uniform float uDither;
// The map's own sky picture (Environment.skyPicture): a panorama all the way round, its horizon 68% of the way down.
uniform sampler2D uSkyPic;
uniform float uHasPic;
uniform float uPicHaze;
uniform float uPicFlash;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
float bayer4(vec2 p) {
  ivec2 i = ivec2(mod(p, 4.0));
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i.x + i.y * 4]) + 0.5) / 16.0;
}
void main() {
  vec4 far = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec4 near = uInvViewProj * vec4(vNdc, -1.0, 1.0);
  vec3 dir = normalize(far.xyz / far.w - near.xyz / near.w);
  float up = clamp(dir.y, -0.2, 1.0);
  vec3 c = mix(uHorizon, uZenith, smoothstep(-0.05, 0.6, up));
  // Glow around the sun (or the moon), then its disc with a hard edge, like pixel art.
  float s = max(dot(dir, uSunDir), 0.0);
  c += uSun * uSunGlow * (pow(s, 6.0) * 0.45 + pow(s, 48.0) * 0.6);
  float disc = step(uSunSize, s);
  // Clouds drifting across a flat sky plane; uClouds is how much of the sky they cover.
  vec2 uv = dir.xz / max(0.08, dir.y + 0.12) * 0.6 + vec2(uTime * 0.012, uTime * 0.004);
  float n = fbm(uv * 1.4);
  float cl = smoothstep(0.78 - uClouds * 0.6, 0.98 - uClouds * 0.3, n) * smoothstep(-0.02, 0.2, up);
  c = mix(c + uSun * disc, uCloudColor * (0.82 + 0.36 * n), cl * 0.92);
  // Stars: one small round dot in some cells of a 3D grid around the viewer, so they
  // are spread evenly over the sky. Hidden by cloud and wherever the sky is bright.
  vec3 sp = dir * 90.0;
  vec3 g = floor(sp);
  vec3 pos = vec3(hash3(g + 1.3), hash3(g + 7.7), hash3(g + 3.1)) * 0.6 + 0.2;
  float st = step(0.94, hash3(g)) * step(length(fract(sp) - pos), 0.3) * (0.45 + 0.55 * hash3(g + 9.1));
  st *= (1.0 - cl) * uStars * smoothstep(0.02, 0.25, up) * (1.0 - smoothstep(0.1, 0.28, dot(c, vec3(0.3, 0.55, 0.15))));
  c += vec3(0.78, 0.82, 0.95) * st;
  if (uHasPic > 0.5) {
    float e = asin(clamp(dir.y, -1.0, 1.0)) / 1.5707963;
    vec2 puv = vec2(atan(dir.z, dir.x) / 6.2831853 + 0.5, clamp(0.68 * (1.0 - e), 0.0, 0.999));
    // Rain, weather and lightning change it as they change the drawn skies.
    c = mix(texture(uSkyPic, puv).rgb, uHorizon, uPicHaze) + uPicFlash * vec3(0.7, 0.74, 0.86);
  }
  if (uDither > 0.0) c = floor(c * 20.0 + bayer4(gl_FragCoord.xy)) / 20.0;
  outColor = vec4(c, 1.0);
}`;

/** Screen-space pictures (the weapon in the player's hands), drawn over the world. */
const OVERLAY_VS = `#version 300 es
uniform vec4 uRect;
// A turn: cosine, sine (of the angle in clip space), and the point it turns about (clip space); uHalf: half the screen in pixels.
uniform vec4 uTurn;
uniform vec2 uHalf;
out vec2 vUV;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vUV = c;
  vec2 p = vec2(mix(uRect.x, uRect.z, c.x), mix(uRect.y, uRect.w, c.y));
  if (uTurn.y != 0.0) {
    vec2 d = (p - uTurn.zw) * uHalf;
    d = vec2(d.x * uTurn.x - d.y * uTurn.y, d.x * uTurn.y + d.y * uTurn.x);
    p = uTurn.zw + d / uHalf;
  }
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const OVERLAY_FS = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform float uLight;
uniform vec3 uTint;
uniform float uDither;
in vec2 vUV;
out vec4 outColor;
float bayer4(vec2 p) {
  ivec2 i = ivec2(mod(p, 4.0));
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i.x + i.y * 4]) + 0.5) / 16.0;
}
void main() {
  vec4 t = texture(uImage, vUV);
  if (t.a < 0.5) discard;
  vec3 c = t.rgb * uLight * uTint;
  if (uDither > 0.0) c = floor(c * 20.0 + bayer4(gl_FragCoord.xy)) / 20.0;
  outColor = vec4(c, 1.0);
}`;

const BLIT_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUV;
void main() {
  vUV = P[gl_VertexID] * 0.5 + 0.5;
  gl_Position = vec4(P[gl_VertexID], 0.0, 1.0);
}`;

const BLIT_FS = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 uScale;
// Underwater: the picture wobbles.
uniform float uWobble;
uniform float uTime;
// Screen effects: fear (a dark red edge), heat haze (a shimmer about the horizon), grain.
uniform float uVignette;
uniform float uHeat;
uniform float uGrain;
in vec2 vUV;
out vec4 outColor;
void main() {
  vec2 uv = vUV;
  if (uWobble > 0.0) uv = clamp(uv + vec2(sin(uv.y * 23.0 + uTime * 3.1), cos(uv.x * 19.0 + uTime * 2.6)) * 0.0045 * uWobble, 0.002, 0.998);
  if (uHeat > 0.0) {
    float band = 1.0 - smoothstep(0.04, 0.3, abs(vUV.y - 0.42));
    uv.x += sin(vUV.y * 140.0 + uTime * 6.0) * 0.0018 * uHeat * band;
    uv.y += sin(vUV.x * 70.0 + uTime * 4.3) * 0.001 * uHeat * band;
    uv = clamp(uv, 0.002, 0.998);
  }
  vec4 c = texture(uImage, uv * uScale);
  if (uVignette > 0.0) {
    float e = smoothstep(0.25, 0.75, length((vUV - 0.5) * vec2(1.0, 0.85)));
    c.rgb = mix(c.rgb, c.rgb * vec3(0.32, 0.06, 0.06), e * uVignette);
  }
  if (uGrain > 0.0) {
    float n = fract(sin(dot(floor(gl_FragCoord.xy / 3.0) + floor(uTime * 12.0) * 7.0, vec2(12.9898, 78.233))) * 43758.5453);
    c.rgb = mix(c.rgb, vec3(n * 0.5), uGrain * 0.16);
  }
  outColor = c;
}`;

const WORLD_UNIFORMS = [
  'uViewProj',
  'uTex',
  'uEye',
  'uFogColor',
  'uFogDensity',
  'uAmbient',
  'uDim',
  'uTint',
  'uDither',
  'uFlash',
  'uSkyLight',
  'uTime',
  'uTorchColor',
  'uLightCount',
  'uLightPos',
  'uLightColor',
  'uTorchPos',
  'uTorchDir',
  'uTorchCone',
  'uWater',
  'uLightReach',
  'uReach',
  'uBank',
  'uTexBig',
  // The arrays after the first, one per bank (BANKS - 1 of them).
  'uTex1',
  'uTex2',
  'uTex3',
  'uTex4',
  'uTex5',
  'uTex6',
  'uTex7',
  'uTex8',
  'uTex9',
  'uTex10',
  'uTex11',
  'uTex12',
  'uTex13',
] as const;
const BANK_SAMPLERS = [
  'uTex',
  'uTex1',
  'uTex2',
  'uTex3',
  'uTex4',
  'uTex5',
  'uTex6',
  'uTex7',
  'uTex8',
  'uTex9',
  'uTex10',
  'uTex11',
  'uTex12',
  'uTex13',
] as const;
const SKY_UNIFORMS = [
  'uInvViewProj',
  'uTime',
  'uZenith',
  'uHorizon',
  'uSun',
  'uSunDir',
  'uSunSize',
  'uSunGlow',
  'uClouds',
  'uCloudColor',
  'uStars',
  'uDither',
  'uSkyPic',
  'uHasPic',
  'uPicHaze',
  'uPicFlash',
] as const;
const LINE_UNIFORMS = ['uViewProj', 'uColor', 'uEye', 'uFogColor', 'uFogDensity', 'uAmbient', 'uTint', 'uDither', 'uFlash'] as const;
const POINT_UNIFORMS = ['uViewProj', 'uPixels', 'uEye', 'uFogColor', 'uFogDensity', 'uAmbient', 'uTint', 'uDither', 'uFlash'] as const;
const BLIT_UNIFORMS = ['uImage', 'uScale', 'uWobble', 'uTime', 'uVignette', 'uHeat', 'uGrain'] as const;
const OVERLAY_UNIFORMS = ['uRect', 'uTurn', 'uHalf', 'uImage', 'uLight', 'uTint', 'uDither'] as const;

type Vec3 = [number, number, number];
const mixV = (a: readonly number[], b: readonly number[], t: number): Vec3 => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Vec3;
const greyOf = (c: readonly number[], k: number): Vec3 => {
  const g = (c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15) * k;
  return [g, g * 1.02, g * 1.06];
};

/** What the sky shader and the outdoor light use for a sky; rain pulls any sky towards a dark overcast. */
export function skyLook(id: SkyId, rain: boolean) {
  const s = SKIES[id] ?? SKIES.night;
  const h = s.sunHeight;
  const az = 0.75;
  const sunDir: Vec3 = [Math.cos(az) * Math.sqrt(1 - h * h), h, Math.sin(az) * Math.sqrt(1 - h * h)];
  if (!rain)
    return {
      zenith: [...s.zenith] as Vec3,
      horizon: [...s.horizon] as Vec3,
      sun: [...s.sun] as Vec3,
      sunDir,
      sunSize: s.sunSize,
      sunGlow: s.sunGlow,
      clouds: s.clouds,
      cloudColor: [...s.cloudColor] as Vec3,
      stars: s.stars,
      light: [...s.light] as Vec3,
    };
  return {
    zenith: mixV(s.zenith, greyOf(s.zenith, 0.75), 0.8),
    horizon: mixV(s.horizon, greyOf(s.horizon, 0.7), 0.75),
    sun: [...s.sun] as Vec3,
    sunDir,
    sunSize: 1.01,
    sunGlow: s.sunGlow * 0.2,
    clouds: 1,
    cloudColor: mixV(s.cloudColor, greyOf(s.horizon, 0.55), 0.7),
    stars: 0,
    light: s.light.map((v) => v * 0.8) as Vec3,
  };
}

/** A picture drawn over the world, placed on a 640 × 400 screen (see VIEW_BASE). */
export interface OverlayItem {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Drawn mirrored left to right (a left-handed player). */
  flip?: boolean;
  /** Turned clockwise by this many radians (a weapon's kick) about `pivot` (640 × 400 screen; default the picture's middle). */
  rot?: number;
  pivot?: [number, number];
}

export interface Camera {
  /** Eye position in world units (x, y up, z). */
  eye: [number, number, number];
  /** Facing in radians: 0 = east (+x), π/2 = south (+z). */
  yaw: number;
  /** Looking up (+) or down (−), radians. */
  pitch: number;
}

export interface FrameInput {
  camera: Camera;
  env: Environment;
  time: number;
  /** Rain streaks as line segments: x, y, z, alpha per end. */
  rain: Float32Array | null;
  rainCount: number;
  /** Moving geometry (doors, sprites), rebuilt each frame. */
  dynamic: MeshBuilder;
  /** Muzzle-flash light, 0 = none. */
  flash?: number;
  /** The map's own light times this (1 = as built): a story's "Change the darkness". Not the flashlight, lamps or flash. */
  dim?: number;
  /** The player's flashlight while it is on: colour × brightness, beam half-angle and edge (radians), reach (map units). */
  torch?: { color: Vec3; angle: number; soft: number; range: number };
  /**
   * Lamps and glowing things near the camera (at most 16 are used): world position [x, height, y], reach, colour × strength,
   * and where through open space their light gets to (lightReach.ts; absent: everywhere in reach, through walls too).
   */
  lights?: { pos: Vec3; radius: number; color: Vec3; reach?: ReachTile | null }[];
  /** Aiming: how many times closer the view is (1 or absent: normal). */
  zoom?: number;
  /** The weapon in the player's hands. Its picture's bottom centre sits on the screen's bottom centre. */
  overlay?: { items: OverlayItem[]; light: number; base: { w: number; h: number } };
  /** The camera is underwater: the water's colour (0 … 1) and how thick it is to see through. */
  underwater?: { color: Vec3; thick: number } | null;
  /** Specks (weather, fireflies, dust motes): x, height, y, size (world units) and r, g, b, unused per point. */
  points?: { pos: Float32Array; color: Float32Array; count: number }[];
  /** Streaks, each list in one colour (hail, blowing sand, tracers, a lightning bolt): line segments as the rain's. */
  streaks?: { data: Float32Array; count: number; color: Vec3; glow?: boolean }[];
  /** The weather greys the sky as rain does (snow, storms, ash). */
  overcast?: boolean;
  /** Lightning lighting the sky and everything under it, 0 … 1. */
  skyFlash?: number;
  /** Thick weather (a sandstorm, a blizzard) colours the sky: towards this colour by this much (0 … 1). */
  skyTint?: { color: Vec3; amount: number };
  /** Screen effects, 0 … 1 each: fear's dark edge, the picture wavering, heat haze, grain. */
  screen?: { vignette: number; wobble: number; heat: number; grain: number };
}

interface DrawBuffers {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  count: number;
}

type WorldUniforms = Record<(typeof WORLD_UNIFORMS)[number], WebGLUniformLocation | null>;

/** A picture for the world's texture arrays (see textures.ts GameImage). */
export interface LayerImage {
  id: string;
  source: TexImageSource;
  rect?: [number, number, number, number];
}

/** What goes in one TEX_SIZE layer: one picture, or a big prop view's n × n tiles drawn together (shrunk). */
export interface PackedLayer {
  id: string;
  img?: LayerImage;
  tiles?: { img: LayerImage; x: number; y: number }[];
  n?: number;
}

/**
 * Which pictures get layers first when a graphics card cannot hold them all: 0 what the player
 * fights (creatures, other players), 1 the world (built-in textures and sprites, water, the
 * creator's pictures), 2 signs, 3 props and decorations.
 */
export function layerRank(id: string): number {
  if (id.startsWith('enemy/') || id.startsWith('fighter/')) return 0;
  if (id.startsWith('prop/') || id.startsWith('deco_') || id.startsWith('emit_')) return 3;
  if (id.startsWith('sign/')) return 2;
  return 1;
}

/** One tile of a big library prop's view: "prop/<id>/v<view>#<x>,<y>". */
const PROP_TILE = /^(prop\/.+)#(\d+),(\d+)$/;

/**
 * The world's TEX_SIZE pictures in order for `room` layers, what matters most first (layerRank).
 * If they do not all fit, big props are shrunk first, biggest first: a view's tiles drawn as one
 * picture, under the view's own id (the game then draws it whole). Only if that is not enough are
 * the least important left out (a checkerboard), creatures last of all.
 */
export function packLayers(images: readonly LayerImage[], room: number): { layers: PackedLayer[]; merged: number; dropped: number } {
  const order = images.map((img, i) => ({ img, i, r: layerRank(img.id) })).sort((a, b) => a.r - b.r || a.i - b.i);
  let layers: PackedLayer[] = order.map((o) => ({ id: o.img.id, img: o.img }));
  let merged = 0;
  if (layers.length > room) {
    const groups = new Map<string, { img: LayerImage; x: number; y: number }[]>();
    for (const l of layers) {
      const m = PROP_TILE.exec(l.id);
      if (!m) continue;
      const g = groups.get(m[1]) ?? [];
      g.push({ img: l.img!, x: Number(m[2]), y: Number(m[3]) });
      groups.set(m[1], g);
    }
    const shrunk = new Map<string, PackedLayer>();
    let count = layers.length;
    for (const [id, tiles] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
      if (count <= room) break;
      if (tiles.length < 2) continue;
      shrunk.set(id, { id, tiles, n: Math.max(...tiles.map((t) => Math.max(t.x, t.y))) + 1 });
      count -= tiles.length - 1;
      merged++;
    }
    if (shrunk.size)
      layers = layers.flatMap((l) => {
        const m = PROP_TILE.exec(l.id);
        const s = m ? shrunk.get(m[1]) : undefined;
        // The shrunk picture takes its first tile's place; the other tiles go.
        return !s ? [l] : s.tiles![0].img === l.img ? [s] : [];
      });
  }
  return { layers: layers.slice(0, Math.max(0, room)), merged, dropped: Math.max(0, layers.length - room) };
}

/** A picture's longer side, in pixels. */
const sideOf = (img: LayerImage): number =>
  img.rect ? Math.max(img.rect[2], img.rect[3]) : Math.max((img.source as { width: number }).width || 0, (img.source as { height: number }).height || 0);

/** The creator's pictures bigger than TEX_SIZE that keep their pixels: as many as the memory set aside holds, at one size for all. */
function bigPlan(all: readonly LayerImage[], limit: number): { big: Set<LayerImage>; bigSize: number; wanted: number } {
  const wanted = all.filter((img) => sideOf(img) > TEX_SIZE);
  const bigSize = wanted.length ? Math.min(BIG_TEX_SIZE, 2 ** Math.ceil(Math.log2(Math.max(...wanted.map(sideOf))))) : 0;
  const fit = bigSize ? Math.min(limit, Math.floor(BIG_BUDGET / ((bigSize * bigSize * 4 * 4) / 3))) : 0;
  return { big: new Set(wanted.slice(0, fit)), bigSize, wanted: wanted.length };
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  // Everything below that belongs to the graphics card is made by build(), and made again
  // after the card is reset (webglcontextrestored) from the sources kept further down.
  private world!: WebGLProgram;
  private worldU!: WorldUniforms;
  /** The world shader for one texture array (nearly always), and the one for several, made when first needed. */
  private worldOne!: { prog: WebGLProgram; u: WorldUniforms };
  /** The world shader for several arrays, by how many (compiled when first needed). */
  private worldMany = new Map<number, { prog: WebGLProgram; u: WorldUniforms }>();
  private lines!: WebGLProgram;
  private linesU!: Record<(typeof LINE_UNIFORMS)[number], WebGLUniformLocation | null>;
  private sky!: WebGLProgram;
  /** The map's own sky picture (null: the drawn sky), kept to upload again after the graphics card is reset. */
  private skySource: TexImageSource | null = null;
  private skyTex: WebGLTexture | null = null;
  /** 1 × 1, bound when there is no sky picture: the sky shader always has its own texture on unit 0. */
  private skyBlank: WebGLTexture | null = null;
  private skyU!: Record<(typeof SKY_UNIFORMS)[number], WebGLUniformLocation | null>;
  private blit!: WebGLProgram;
  private blitU!: Record<(typeof BLIT_UNIFORMS)[number], WebGLUniformLocation | null>;
  private pointProg!: WebGLProgram;
  private pointU!: Record<(typeof POINT_UNIFORMS)[number], WebGLUniformLocation | null>;
  private pointBuf!: { vao: WebGLVertexArrayObject; pos: WebGLBuffer; color: WebGLBuffer };
  private overlayProg!: WebGLProgram;
  private overlayU!: Record<(typeof OVERLAY_UNIFORMS)[number], WebGLUniformLocation | null>;
  private overlayTex = new Map<string, WebGLTexture>();
  private emptyVao!: WebGLVertexArrayObject;
  /** The world's texture arrays: TEX_SIZE ones first, then (if any) the creators' bigger pictures. */
  private banks: Bank[] = [];
  private bigBank: Bank | null = null;
  /** Where each array's layer numbers end (unused arrays: where the bigger pictures start). */
  private bankEnds = new Float32Array(BANKS);
  private layers = new Map<string, number>();
  private staticMesh: DrawBuffers | null = null;
  private waterMesh: DrawBuffers | null = null;
  private dyn!: DrawBuffers;
  private rainBuf!: { vao: WebGLVertexArrayObject; vbo: WebGLBuffer };
  /** Where the lamps' light can get to (see lightReach.ts): windows of cells in slots, and which slot each is in (most recently used last). */
  private reachTex: WebGLTexture | null = null;
  private reachSlots = new Map<ReachTile, number>();
  private readonly reachUniform = new Float32Array(16 * 4);
  // What the game gave to draw, kept to make it all again after a reset.
  private texSources: LayerImage[] = [];
  private overlaySources: { id: string; source: TexImageSource }[] = [];
  private staticSource: MeshBuilder | null = null;
  private waterSource: MeshBuilder | null = null;
  /** The graphics card was reset and the browser has not given the picture back yet: nothing is drawn. */
  lost = false;
  /** The card came back, but the picture could not be made again (see restore): still `lost`. */
  failed = false;
  private disposed = false;
  /** How the world's pictures were placed (sfm.play.gpu): layers in each array, bigger pictures and their size, props shrunk to fit, any left out. */
  readonly textureStats = { limit: 0, arrays: [] as number[], big: 0, bigSize: 0, shrunk: 0, merged: 0, dropped: 0 };
  private fbo: WebGLFramebuffer | null = null;
  private fboColor: WebGLTexture | null = null;
  private fboDepth: WebGLRenderbuffer | null = null;
  /** Allocated size of the off-screen picture (it can be larger than what is used). */
  private fboAlloc = { w: 0, h: 0 };
  /** Size of the last picture drawn. */
  readonly frame = { w: 0, h: 0 };
  preset: Preset = 'enhanced';
  quads = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser cannot show the game: WebGL 2 is not available.');
    this.gl = gl;
    this.build();
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  /** The graphics card was reset (a driver update, a crash, too many tabs): stop drawing, and ask for the picture back. */
  private onLost = (e: Event): void => {
    if (this.disposed) return;
    // Without this the browser never gives the context back.
    e.preventDefault();
    this.lost = true;
  };

  /** The browser gave the context back: make every shader, texture and buffer again from what was kept. */
  private onRestored = (): void => {
    if (this.disposed) return;
    // A card that has just come back can fail once: try twice.
    if (!this.restore()) this.restore();
  };

  /**
   * Make every shader, texture and buffer again from what was kept, after the graphics card was
   * reset. False (and `failed`) if the card cannot: the game then waits, and the player is told
   * (player/Session.tsx), who can try again (this) or reload the page.
   */
  restore(): boolean {
    if (this.disposed || this.gl.isContextLost()) return false;
    try {
      this.build();
      // The context is back: the uploads below do nothing while `lost` (see `gone`).
      this.lost = false;
      this.uploadTextures();
      this.uploadOverlays();
      this.uploadSky();
      if (this.staticSource) this.setStaticMesh(this.staticSource);
      if (this.waterSource) this.setWaterMesh(this.waterSource);
      this.failed = false;
      return true;
    } catch (err) {
      // Better a waiting game than a half-drawn one.
      this.lost = true;
      this.failed = true;
      console.error('Simple FPS Maker - Retro: the game picture could not be made again after the graphics card was reset.', err);
      return false;
    }
  }

  /** Nothing can be drawn now (the graphics card was reset, or the game was closed). */
  private get gone(): boolean {
    return this.lost || this.disposed || this.gl.isContextLost();
  }

  /** The world shader for one texture array (0), or for `arrays` of them and the bigger pictures (see pickMany). */
  private compileWorld(arrays: number): { prog: WebGLProgram; u: WorldUniforms } {
    const gl = this.gl;
    const prog = compile(gl, WORLD_VS, WORLD_FS.replace('/*PICK*/', arrays ? pickMany(arrays) : PICK_ONE));
    const u = uniforms(gl, prog, WORLD_UNIFORMS);
    gl.useProgram(prog);
    BANK_SAMPLERS.forEach((name, i) => gl.uniform1i(u[name], i));
    gl.uniform1i(u.uTexBig, BIG_UNIT);
    gl.uniform1i(u.uReach, REACH_UNIT);
    return { prog, u };
  }

  /**
   * Make the shaders and buffers: at the start, and again after the graphics card was reset (the
   * old ones are gone with the old context). Textures and meshes are uploaded by their own calls.
   */
  private build(): void {
    const gl = this.gl;
    this.worldOne = this.compileWorld(0);
    this.worldMany.clear();
    this.world = this.worldOne.prog;
    this.worldU = this.worldOne.u;
    this.banks = [];
    this.bigBank = null;
    this.overlayTex.clear();
    this.staticMesh = null;
    this.waterMesh = null;
    this.fbo = null;
    this.fboColor = null;
    this.fboDepth = null;
    this.fboAlloc = { w: 0, h: 0 };
    this.reachTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.reachTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG32F, REACH_SLOTS[0] * REACH_SIZE, REACH_SLOTS[1] * REACH_SIZE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.reachSlots.clear();
    this.lines = compile(gl, LINE_VS, LINE_FS);
    this.linesU = uniforms(gl, this.lines, LINE_UNIFORMS);
    this.sky = compile(gl, SKY_VS, SKY_FS);
    this.skyBlank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.skyBlank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.skyU = uniforms(gl, this.sky, SKY_UNIFORMS);
    this.blit = compile(gl, BLIT_VS, BLIT_FS);
    this.blitU = uniforms(gl, this.blit, BLIT_UNIFORMS);
    this.pointProg = compile(gl, POINT_VS, POINT_FS);
    this.pointU = uniforms(gl, this.pointProg, POINT_UNIFORMS);
    this.overlayProg = compile(gl, OVERLAY_VS, OVERLAY_FS);
    this.overlayU = uniforms(gl, this.overlayProg, OVERLAY_UNIFORMS);
    this.emptyVao = gl.createVertexArray()!;
    this.dyn = this.makeBuffers(gl.DYNAMIC_DRAW);
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(null);
    this.rainBuf = { vao, vbo };
    const pvao = gl.createVertexArray()!;
    const ppos = gl.createBuffer()!;
    const pcol = gl.createBuffer()!;
    gl.bindVertexArray(pvao);
    gl.bindBuffer(gl.ARRAY_BUFFER, ppos);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, pcol);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(null);
    this.pointBuf = { vao: pvao, pos: ppos, color: pcol };
  }

  private makeBuffers(usage: number): DrawBuffers {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    const ibo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, 0, usage);
    const stride = VERTEX_FLOATS * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 20);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 28);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 1, gl.FLOAT, false, stride, 32);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bindVertexArray(null);
    return { vao, vbo, ibo, count: 0 };
  }

  private upload(buf: DrawBuffers, mesh: MeshBuilder, usage: number): void {
    const gl = this.gl;
    gl.bindVertexArray(buf.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices.subarray(0, mesh.vertexCount * VERTEX_FLOATS), usage);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices.subarray(0, mesh.indexCount), usage);
    gl.bindVertexArray(null);
    buf.count = mesh.indexCount;
  }

  /**
   * Upload the world's pictures (textures and sprites), most important first. Layer 0 is the
   * "missing" checkerboard. They go in texture arrays of TEX_SIZE pictures, as many as the
   * graphics card holds in one and then into the next (up to BANKS of them); the creator's
   * pictures bigger than that go, at their own detail, into an array of bigger layers.
   */
  setTextures(all: LayerImage[]): void {
    this.texSources = all;
    this.uploadTextures();
  }

  /** Layers in one texture array: every graphics card holds at least 256, most 2048 (or fewer, as a test pretends). */
  private layerLimit(): number {
    const real = Math.max(256, (this.gl.getParameter(this.gl.MAX_ARRAY_TEXTURE_LAYERS) as number | null) ?? 256);
    return Math.max(2, Math.min(real, gpuLimits.layers ?? real));
  }

  /** How many TEX_SIZE pictures the world's arrays hold in all on this graphics card (the checkerboard aside). */
  layerRoom(): number {
    return BANKS * this.layerLimit() - 1;
  }

  /**
   * The layers left for creature frames after the map's `others` pictures, counting big props as
   * shrunk to one layer a view (as packLayers does when it must): creatures keep their detail first.
   */
  roomFor(others: readonly LayerImage[]): number {
    const { big } = bigPlan(others, this.layerLimit());
    const views = new Set<string>();
    let need = 0;
    for (const img of others) {
      if (big.has(img)) continue;
      const m = PROP_TILE.exec(img.id);
      if (!m) need++;
      else if (!views.has(m[1])) {
        views.add(m[1]);
        need++;
      }
    }
    return this.layerRoom() - need;
  }

  private uploadTextures(): void {
    const gl = this.gl;
    for (const b of this.banks) gl.deleteTexture(b.tex);
    if (this.bigBank) gl.deleteTexture(this.bigBank.tex);
    this.banks = [];
    this.bigBank = null;
    this.layers.clear();
    if (this.gone) return;
    const all = this.texSources;
    const limit = this.layerLimit();
    // The bigger pictures: as many as the memory set aside for them holds, at one size for all.
    const { big, bigSize, wanted: bigWanted } = bigPlan(all, limit);
    const small = all.filter((img) => !big.has(img));
    const room = BANKS * limit - 1;
    const { layers: kept, merged, dropped } = packLayers(small, room);
    if (dropped > 0)
      console.warn(`Simple FPS Maker - Retro: this graphics card holds ${room} pictures for the world; ${dropped} of this map's pictures show as a checkerboard.`);
    const total = kept.length + 1;
    const scratch = document.createElement('canvas');
    const g = scratch.getContext('2d', { willReadFrequently: true })!;
    const fill = (tex: WebGLTexture, size: number, count: number, draw: (layer: number) => void) => {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(size) + 1, gl.RGBA8, size, size, count);
      scratch.width = size;
      scratch.height = size;
      for (let layer = 0; layer < count; layer++) {
        g.clearRect(0, 0, size, size);
        draw(layer);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, scratch);
      }
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    };
    const draw = (img: LayerImage, size: number) => {
      // Small pixel-art pictures are enlarged with hard edges; bigger ones shrunk smoothly, so no row or column is lost.
      g.imageSmoothingEnabled = sideOf(img) > size;
      g.imageSmoothingQuality = 'high';
      if (img.rect) g.drawImage(img.source as CanvasImageSource, img.rect[0], img.rect[1], img.rect[2], img.rect[3], 0, 0, size, size);
      else g.drawImage(img.source as CanvasImageSource, 0, 0, size, size);
    };
    // A shrunk prop view: its tiles put together at full size, then made smaller in one go.
    let whole: HTMLCanvasElement | null = null;
    const drawTiles = (p: PackedLayer, size: number) => {
      const n = p.n!;
      whole ??= document.createElement('canvas');
      whole.width = n * TEX_SIZE;
      whole.height = n * TEX_SIZE;
      const wg = whole.getContext('2d')!;
      wg.imageSmoothingEnabled = false;
      for (const t of p.tiles!) {
        const r = t.img.rect;
        if (r) wg.drawImage(t.img.source as CanvasImageSource, r[0], r[1], r[2], r[3], t.x * TEX_SIZE, t.y * TEX_SIZE, TEX_SIZE, TEX_SIZE);
        else wg.drawImage(t.img.source as CanvasImageSource, t.x * TEX_SIZE, t.y * TEX_SIZE, TEX_SIZE, TEX_SIZE);
      }
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(whole, 0, 0, size, size);
    };
    for (let start = 0; start < total; start += limit) {
      const count = Math.min(limit, total - start);
      const bank: Bank = { tex: gl.createTexture()!, size: TEX_SIZE, start, count };
      fill(bank.tex, TEX_SIZE, count, (layer) => {
        const n = start + layer;
        if (n > 0) {
          const p = kept[n - 1];
          return p.img ? draw(p.img, TEX_SIZE) : drawTiles(p, TEX_SIZE);
        }
        g.imageSmoothingEnabled = false;
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 8; x++) {
            g.fillStyle = (x + y) % 2 ? '#c0208a' : '#111111';
            g.fillRect(x * 8, y * 8, 8, 8);
          }
      });
      this.banks.push(bank);
    }
    kept.forEach((p, i) => this.layers.set(p.id, i + 1));
    for (let i = 0; i < BANKS; i++) this.bankEnds[i] = this.banks[i] ? this.banks[i].start + this.banks[i].count : total;
    if (big.size) {
      const list = [...big];
      this.bigBank = { tex: gl.createTexture()!, size: bigSize, start: total, count: list.length };
      fill(this.bigBank.tex, bigSize, list.length, (layer) => draw(list[layer], bigSize));
      list.forEach((img, i) => this.layers.set(img.id, total + i));
    }
    // One array: the plain shader. More: the one that picks the array by the layer number.
    const arrays = this.banks.length > 1 || this.bigBank ? this.banks.length : 0;
    if (arrays && !this.worldMany.has(arrays)) this.worldMany.set(arrays, this.compileWorld(arrays));
    const w = arrays ? this.worldMany.get(arrays)! : this.worldOne;
    this.world = w.prog;
    this.worldU = w.u;
    Object.assign(this.textureStats, {
      limit,
      arrays: this.banks.map((b) => b.count),
      big: big.size,
      bigSize,
      shrunk: bigWanted - big.size,
      merged,
      dropped,
    });
    this.applySampling();
  }

  layerOf = (id: string): number => {
    const n = this.layers.get(id);
    if (n !== undefined) return n;
    // Shown as the checkerboard; said once in the console so a missing picture is easy to find.
    if (!this.missing.has(id)) {
      this.missing.add(id);
      console.warn(`Simple FPS Maker - Retro: no picture called "${id}"; showing a checkerboard.`);
    }
    return 0;
  };
  private missing = new Set<string>();
  /** Is there a picture with this id (built-in or the creator's)? */
  hasLayer = (id: string): boolean => this.layers.has(id);

  /** The map's own sky picture (a panorama, see Environment.skyPicture), or null for the drawn sky. */
  setSkyPicture(source: TexImageSource | null): void {
    this.skySource = source;
    this.uploadSky();
  }

  private uploadSky(): void {
    const gl = this.gl;
    if (this.skyTex) gl.deleteTexture(this.skyTex);
    this.skyTex = null;
    if (this.gone || !this.skySource) return;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.skySource);
    // All the way round: the left and right edges meet. Big pixels, like the rest of the game.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.skyTex = tex;
  }

  /** Is a sky picture showing instead of the drawn sky? */
  get hasSkyPicture(): boolean {
    return !!this.skyTex;
  }

  /** Upload the screen pictures (weapon frames), each as its own texture. */
  setOverlayImages(images: { id: string; source: TexImageSource }[]): void {
    this.overlaySources = images;
    this.uploadOverlays();
  }

  /** Is there a screen picture (a weapon frame) with this id? */
  hasOverlay = (id: string): boolean => this.overlayTex.has(id);

  /** Add screen pictures (a weapon from the weapon library given during play); those already there stay. */
  addOverlayImages(images: { id: string; source: TexImageSource }[]): void {
    const fresh = images.filter((i) => !this.overlayTex.has(i.id) && !this.overlaySources.some((o) => o.id === i.id));
    if (!fresh.length) return;
    this.overlaySources = [...this.overlaySources, ...fresh];
    this.uploadOverlays(fresh);
  }

  /** Add world pictures (a weapon given during play: its pickup, what it throws). Every world picture is uploaded again. */
  addTextures(images: LayerImage[]): void {
    const fresh = images.filter((i) => !this.layers.has(i.id) && !this.texSources.some((t) => t.id === i.id));
    if (!fresh.length) return;
    this.setTextures([...this.texSources, ...fresh]);
  }

  /** `only`: upload just these (added); all of them, afresh, when absent. */
  private uploadOverlays(only?: { id: string; source: TexImageSource }[]): void {
    const gl = this.gl;
    if (!only) {
      for (const t of this.overlayTex.values()) gl.deleteTexture(t);
      this.overlayTex.clear();
    }
    if (this.gone) return;
    for (const img of only ?? this.overlaySources) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img.source);
      // Shrinking (the 200-line style) blends neighbours; enlarging keeps hard pixels.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.overlayTex.set(img.id, tex);
    }
  }

  setStaticMesh(mesh: MeshBuilder): void {
    this.staticSource = mesh;
    this.quads = mesh.indexCount / 6;
    if (this.gone) return;
    if (!this.staticMesh) this.staticMesh = this.makeBuffers(this.gl.STATIC_DRAW);
    this.upload(this.staticMesh, mesh, this.gl.STATIC_DRAW);
  }

  /** The water's surfaces (see water.ts), drawn see-through after the solid world. */
  setWaterMesh(mesh: MeshBuilder): void {
    this.waterSource = mesh;
    if (this.gone) return;
    if (!this.waterMesh) this.waterMesh = this.makeBuffers(this.gl.STATIC_DRAW);
    this.upload(this.waterMesh, mesh, this.gl.STATIC_DRAW);
  }

  setPreset(p: Preset): void {
    this.preset = p;
    this.applySampling();
  }

  private applySampling(): void {
    const gl = this.gl;
    if (this.gone) return;
    for (const b of this.bigBank ? [...this.banks, this.bigBank] : this.banks) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, b.tex);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, this.preset === 'dos' ? gl.NEAREST : gl.NEAREST_MIPMAP_LINEAR);
    }
  }

  /** The biggest picture the graphics card can draw into (texture, depth buffer and viewport alike). */
  private maxPicture = 0;

  /** Size of the off-screen picture for the current preset and screen size. */
  pictureSize(): { w: number; h: number } {
    const gl = this.gl;
    // The drawing buffer: the canvas, unless it is bigger than the graphics card allows.
    const cw = Math.max(1, gl.drawingBufferWidth || this.canvas.width);
    const ch = Math.max(1, gl.drawingBufferHeight || this.canvas.height);
    const lines = PRESETS.find((p) => p.id === this.preset)!.lines;
    const short = Math.min(cw, ch);
    // A window narrower than the style's lines (a phone held upright) is drawn at its own size, never bigger.
    let { w, h } =
      !lines || lines >= short ? { w: cw, h: ch } : { w: Math.max(1, Math.round((cw * lines) / short)), h: Math.max(1, Math.round((ch * lines) / short)) };
    if (!this.maxPicture) {
      const vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null;
      this.maxPicture = Math.max(
        1,
        Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, vp ? Math.min(vp[0], vp[1]) : Infinity) ||
          4096,
      );
    }
    const m = this.maxPicture;
    if (w > m || h > m) {
      // Wider (or taller) than the graphics card allows: smaller, keeping the shape.
      const k = m / Math.max(w, h);
      w = Math.max(1, Math.min(m, Math.floor(w * k)));
      h = Math.max(1, Math.min(m, Math.floor(h * k)));
    }
    return { w, h };
  }

  private ensureFbo(w: number, h: number): void {
    const gl = this.gl;
    if (this.fbo && this.fboAlloc.w >= w && this.fboAlloc.h >= h) return;
    let aw = Math.max(w, this.fboAlloc.w);
    let ah = Math.max(h, this.fboAlloc.h);
    // A very wide picture after a very tall one: allocate just this one, not the corner of both.
    if (aw * ah > 2 * w * h + (1 << 20)) {
      aw = w;
      ah = h;
    }
    if (this.fbo) {
      gl.deleteFramebuffer(this.fbo);
      gl.deleteTexture(this.fboColor);
      gl.deleteRenderbuffer(this.fboDepth);
    }
    this.fboColor = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.fboColor);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, aw, ah);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fboDepth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.fboDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, aw, ah);
    this.fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboColor, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.fboDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fboAlloc = { w: aw, h: ah };
  }

  private shared(u: Record<string, WebGLUniformLocation | null>, f: FrameInput, viewProj: Mat4): void {
    const gl = this.gl;
    const env = f.env;
    gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
    gl.uniform3fv(u.uEye, f.camera.eye);
    const uw = f.underwater;
    gl.uniform3fv(u.uFogColor, uw ? uw.color : hexToRgb(env.fogColor));
    gl.uniform1f(u.uFogDensity, uw ? Math.max(uw.thick, (env.fogDensity / 100) * 0.11) : (env.fogDensity / 100) * 0.11);
    gl.uniform1f(u.uAmbient, (env.ambientLight / 100) * 0.75);
    if (u.uDim) gl.uniform1f(u.uDim, f.dim ?? 1);
    const tint = hexToRgb(env.lightTint);
    if (uw) {
      // Everything takes on the water's colour.
      const m = Math.max(0.01, ...uw.color);
      for (let i = 0; i < 3; i++) tint[i] *= 0.45 + 0.55 * (uw.color[i] / m);
    }
    gl.uniform3fv(u.uTint, tint);
    gl.uniform1f(u.uDither, this.preset === 'dos' ? 1 : 0);
    gl.uniform1f(u.uFlash, f.flash ?? 0);
    const skyLight = skyLook(env.sky, !!f.rain || !!f.overcast).light;
    // Lightning lights everything under the open sky for a moment.
    if (f.skyFlash) for (let i = 0; i < 3; i++) skyLight[i] *= 1 + f.skyFlash * 0.9;
    gl.uniform3fv(u.uSkyLight ?? null, skyLight);
    if (u.uTime) gl.uniform1f(u.uTime, f.time);
    if (u.uLightCount) {
      const ls = (f.lights ?? []).slice(0, 16);
      const pos = new Float32Array(16 * 4);
      const col = new Float32Array(16 * 3);
      ls.forEach((l, i) => {
        pos.set([l.pos[0], l.pos[1], l.pos[2], Math.max(0.1, l.radius)], i * 4);
        col.set(l.color, i * 3);
      });
      gl.uniform1i(u.uLightCount, ls.length);
      gl.uniform4fv(u.uLightPos, pos);
      gl.uniform3fv(u.uLightColor, col);
      if (u.uLightReach) {
        // Where each lamp's light can get to: its window of cells, put in a slot of the reach texture.
        const r = this.reachUniform;
        for (let i = 0; i < 16; i++) {
          const tile = ls[i]?.reach;
          const slot = tile ? this.reachSlot(tile) : -1;
          r[i * 4] = tile ? tile.x0 : 0;
          r[i * 4 + 1] = tile ? tile.y0 : 0;
          r[i * 4 + 2] = slot < 0 ? -1 : (slot % REACH_SLOTS[0]) * REACH_SIZE;
          r[i * 4 + 3] = slot < 0 ? -1 : Math.floor(slot / REACH_SLOTS[0]) * REACH_SIZE;
        }
        gl.uniform4fv(u.uLightReach, r);
      }
    }
    if (u.uTorchColor) {
      const t = f.torch;
      const { eye, yaw, pitch } = f.camera;
      const dir = [Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)];
      gl.uniform3fv(u.uTorchColor, t ? t.color : [0, 0, 0]);
      // Held a little below and to the right of the eye, like a torch in the hand.
      const side = [-Math.sin(yaw), 0, Math.cos(yaw)];
      gl.uniform3fv(u.uTorchPos, [eye[0] + side[0] * 0.12, eye[1] - 0.1, eye[2] + side[2] * 0.12]);
      gl.uniform3fv(u.uTorchDir, dir);
      const outer = t ? t.angle : 0.5;
      const inner = Math.max(0.01, outer * (1 - (t?.soft ?? 0.4)));
      gl.uniform3fv(u.uTorchCone, [Math.cos(outer), Math.cos(inner), t ? t.range : 1]);
    }
  }

  /** The slot of the reach texture holding a lamp's window (uploaded the first time; the slot used longest ago is reused). */
  private reachSlot(tile: ReachTile): number {
    const had = this.reachSlots.get(tile);
    if (had !== undefined) {
      this.reachSlots.delete(tile);
      this.reachSlots.set(tile, had);
      return had;
    }
    let slot = this.reachSlots.size;
    if (slot >= REACH_SLOTS[0] * REACH_SLOTS[1]) {
      const [oldest, s] = this.reachSlots.entries().next().value!;
      this.reachSlots.delete(oldest);
      slot = s;
    }
    this.reachSlots.set(tile, slot);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + REACH_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.reachTex);
    const x = (slot % REACH_SLOTS[0]) * REACH_SIZE;
    const y = Math.floor(slot / REACH_SLOTS[0]) * REACH_SIZE;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, REACH_SIZE, REACH_SIZE, gl.RG, gl.FLOAT, tile.data);
    return slot;
  }

  render(f: FrameInput): void {
    const gl = this.gl;
    // The graphics card was reset: nothing to draw on until the browser gives it back.
    if (this.gone) return;
    const { w, h } = this.pictureSize();
    this.ensureFbo(w, h);
    this.frame.w = w;
    this.frame.h = h;
    const aspect = w / h;
    // 90° across on wide screens; on tall phone screens keep a sensible height.
    const base = Math.min((100 * Math.PI) / 180, 2 * Math.atan(Math.tan(Math.PI / 4) / aspect));
    const fovY = f.zoom && f.zoom > 1 ? 2 * Math.atan(Math.tan(base / 2) / f.zoom) : base;
    const proj = perspective(fovY, aspect, 0.04, 400);
    const { eye, yaw, pitch } = f.camera;
    const dir = [Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)];
    const viewProj = multiply(proj, lookDir(eye, dir));

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sky first, behind everything (underwater, only the water's murk shows).
    gl.disable(gl.DEPTH_TEST);
    if (f.underwater) {
      gl.clearColor(f.underwater.color[0], f.underwater.color[1], f.underwater.color[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.clearColor(0, 0, 0, 1);
    } else this.drawSky(f, viewProj);

    // World.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(this.world);
    // The world's pictures: the first array on unit 0; with several, each on its own unit.
    const first = this.banks[0]?.tex ?? null;
    if (this.world !== this.worldOne.prog) {
      for (let i = 1; i < this.banks.length; i++) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.banks[i].tex);
      }
      gl.activeTexture(gl.TEXTURE0 + BIG_UNIT);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.bigBank?.tex ?? first);
      gl.uniform1fv(this.worldU.uBank, this.bankEnds, 0, Math.max(1, this.banks.length));
    }
    gl.activeTexture(gl.TEXTURE0 + REACH_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.reachTex);
    this.shared(this.worldU, f, viewProj);
    gl.uniform1f(this.worldU.uWater, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, first);
    gl.uniform1i(this.worldU.uTex, 0);
    if (this.staticMesh?.count) {
      gl.bindVertexArray(this.staticMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.staticMesh.count, gl.UNSIGNED_INT, 0);
    }
    if (f.dynamic.indexCount) {
      this.upload(this.dyn, f.dynamic, gl.DYNAMIC_DRAW);
      gl.bindVertexArray(this.dyn.vao);
      gl.drawElements(gl.TRIANGLES, this.dyn.count, gl.UNSIGNED_INT, 0);
    }

    // Water: see-through, after everything solid so what is under it shows.
    if (this.waterMesh?.count) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniform1f(this.worldU.uWater, 1);
      gl.bindVertexArray(this.waterMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.waterMesh.count, gl.UNSIGNED_INT, 0);
      gl.uniform1f(this.worldU.uWater, 0);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // Rain (not underwater).
    if (f.rain && f.rainCount && !f.underwater) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(this.lines);
      this.shared(this.linesU, f, viewProj);
      gl.uniform3f(this.linesU.uColor, 0.62, 0.7, 0.82);
      gl.bindVertexArray(this.rainBuf.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.rainBuf.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, f.rain.subarray(0, f.rainCount * 8), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.LINES, 0, f.rainCount * 2);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    this.drawSpecks(f, viewProj, h / (2 * Math.tan(fovY / 2)));

    // The weapon in the player's hands.
    if (f.overlay?.items.length) this.drawOverlay(f, w, h);

    // Scale up to the screen with hard pixel edges (the drawing buffer: smaller than the canvas if the card cannot hold that).
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.blit);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboColor);
    gl.uniform1i(this.blitU.uImage, 0);
    gl.uniform2f(this.blitU.uScale, w / this.fboAlloc.w, h / this.fboAlloc.h);
    const scr = f.screen;
    gl.uniform1f(this.blitU.uWobble, Math.max(f.underwater ? 1 : 0, scr?.wobble ?? 0));
    gl.uniform1f(this.blitU.uTime, f.time);
    gl.uniform1f(this.blitU.uVignette, scr?.vignette ?? 0);
    gl.uniform1f(this.blitU.uHeat, f.underwater ? 0 : (scr?.heat ?? 0));
    gl.uniform1f(this.blitU.uGrain, scr?.grain ?? 0);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  /** Streaks (hail, sand, tracers, lightning) and specks (snow, ash, fireflies, motes), after the world and its water. */
  private drawSpecks(f: FrameInput, viewProj: Mat4, pixels: number): void {
    const gl = this.gl;
    const streaks = f.underwater ? [] : (f.streaks ?? []).filter((s) => s.count > 0);
    if (streaks.length) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(this.lines);
      this.shared(this.linesU, f, viewProj);
      gl.bindVertexArray(this.rainBuf.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.rainBuf.vbo);
      for (const s of streaks) {
        gl.uniform3fv(this.linesU.uColor, s.color);
        // Glowing streaks (lightning) shine through the fog.
        if (s.glow) gl.uniform1f(this.linesU.uFogDensity, 0);
        gl.bufferData(gl.ARRAY_BUFFER, s.data.subarray(0, s.count * 8), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.LINES, 0, s.count * 2);
        if (s.glow) this.shared(this.linesU, f, viewProj);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    const points = (f.points ?? []).filter((p) => p.count > 0);
    if (!points.length) return;
    gl.useProgram(this.pointProg);
    this.shared(this.pointU, f, viewProj);
    gl.uniform1f(this.pointU.uPixels, pixels);
    gl.bindVertexArray(this.pointBuf.vao);
    for (const p of points) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf.pos);
      gl.bufferData(gl.ARRAY_BUFFER, p.pos.subarray(0, p.count * 4), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf.color);
      gl.bufferData(gl.ARRAY_BUFFER, p.color.subarray(0, p.count * 4), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.POINTS, 0, p.count);
    }
    gl.bindVertexArray(null);
  }

  private drawSky(f: FrameInput, viewProj: Mat4): void {
    const gl = this.gl;
    gl.useProgram(this.sky);
    gl.uniformMatrix4fv(this.skyU.uInvViewProj, false, invert(viewProj));
    gl.uniform1f(this.skyU.uTime, f.time);
    const look = skyLook(f.env.sky, !!f.rain || !!f.overcast);
    if (f.skyTint && f.skyTint.amount > 0) {
      const k = Math.min(1, f.skyTint.amount);
      look.zenith = mixV(look.zenith, f.skyTint.color, k * 0.85);
      look.horizon = mixV(look.horizon, f.skyTint.color, k);
      look.cloudColor = mixV(look.cloudColor, f.skyTint.color, k);
      look.stars *= 1 - k;
      look.sunGlow *= 1 - k * 0.8;
      // The sun or moon shows only faintly through the haze.
      look.sun = look.sun.map((v) => v * (1 - k * 0.85)) as Vec3;
    }
    if (f.skyFlash) {
      // Lightning: the clouds light up a pale blue-white.
      const k = Math.min(1, f.skyFlash) * 0.55;
      look.zenith = mixV(look.zenith, [0.7, 0.74, 0.86], k);
      look.horizon = mixV(look.horizon, [0.82, 0.85, 0.95], k);
      look.cloudColor = mixV(look.cloudColor, [0.9, 0.92, 1], k);
    }
    gl.uniform3fv(this.skyU.uZenith, look.zenith);
    gl.uniform3fv(this.skyU.uHorizon, look.horizon);
    gl.uniform3fv(this.skyU.uSun, look.sun);
    gl.uniform3fv(this.skyU.uSunDir, look.sunDir);
    gl.uniform1f(this.skyU.uSunSize, look.sunSize);
    gl.uniform1f(this.skyU.uSunGlow, look.sunGlow);
    gl.uniform1f(this.skyU.uClouds, look.clouds);
    gl.uniform3fv(this.skyU.uCloudColor, look.cloudColor);
    gl.uniform1f(this.skyU.uStars, look.stars);
    gl.uniform1f(this.skyU.uDither, this.preset === 'dos' ? 1 : 0);
    // Always a texture of its own on unit 0: what was left there may be the picture being drawn into.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.skyTex ?? this.skyBlank);
    gl.uniform1i(this.skyU.uSkyPic, 0);
    gl.uniform1f(this.skyU.uHasPic, this.skyTex ? 1 : 0);
    gl.uniform1f(this.skyU.uPicHaze, Math.max(f.rain || f.overcast ? 0.35 : 0, f.skyTint ? Math.min(1, f.skyTint.amount) : 0));
    gl.uniform1f(this.skyU.uPicFlash, f.skyFlash ? Math.min(1, f.skyFlash) * 0.55 : 0);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Weapon pictures are made for a 640 × 400 screen. They scale with the
   * picture's height (or its width on tall phone screens) and stay anchored to
   * the bottom centre.
   */
  private drawOverlay(f: FrameInput, w: number, h: number): void {
    const gl = this.gl;
    const o = f.overlay!;
    const scale = Math.min(h / o.base.h, w / (o.base.w * 0.75));
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.overlayProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.overlayU.uImage, 0);
    gl.uniform1f(this.overlayU.uLight, o.light);
    gl.uniform3fv(this.overlayU.uTint, hexToRgb(f.env.lightTint));
    gl.uniform1f(this.overlayU.uDither, this.preset === 'dos' ? 1 : 0);
    gl.uniform2f(this.overlayU.uHalf, w / 2, h / 2);
    gl.bindVertexArray(this.emptyVao);
    for (const it of o.items) {
      const tex = this.overlayTex.get(it.id);
      if (!tex) {
        // Said once in the console, like a missing world picture (layerOf), so a weapon picture that is not there is easy to find.
        if (!it.id.startsWith('own/') && !this.missing.has(it.id)) {
          this.missing.add(it.id);
          console.warn(`Simple FPS Maker - Retro: no weapon picture called "${it.id}".`);
        }
        continue;
      }
      // Picture pixels → screen pixels (origin top-left) → clip space.
      let x0 = w / 2 + (it.x - o.base.w / 2) * scale;
      let x1 = x0 + it.w * scale;
      if (it.flip) [x0, x1] = [x1, x0];
      const y0 = h - (o.base.h - it.y) * scale;
      const y1 = y0 + it.h * scale;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform4f(this.overlayU.uRect, (x0 / w) * 2 - 1, 1 - (y0 / h) * 2, (x1 / w) * 2 - 1, 1 - (y1 / h) * 2);
      // Turned about its pivot (mirrored for a left-handed player); clockwise on screen is the other way in clip space (y up).
      const rot = it.rot ? (it.flip ? -it.rot : it.rot) : 0;
      if (rot) {
        const [px, py] = it.pivot ?? [it.x + it.w / 2, it.y + it.h / 2];
        const sx = w / 2 + (px - o.base.w / 2) * scale;
        const sy = h - (o.base.h - py) * scale;
        gl.uniform4f(this.overlayU.uTurn, Math.cos(-rot), Math.sin(-rot), (sx / w) * 2 - 1, 1 - (sy / h) * 2);
      } else gl.uniform4f(this.overlayU.uTurn, 1, 0, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  /**
   * Read back the last picture (for tests): average brightness, how much of
   * it is not black, and the colour at the centre.
   */
  sample(): { brightness: number; coverage: number; center: [number, number, number] } {
    const gl = this.gl;
    const { w, h } = this.frame;
    if (this.gone || !this.fbo || !w || !h) return { brightness: 0, coverage: 0, center: [0, 0, 0] };
    const px = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let sum = 0;
    let lit = 0;
    for (let i = 0; i < px.length; i += 4) {
      const b = (px[i] + px[i + 1] + px[i + 2]) / 3;
      sum += b;
      if (b > 12) lit++;
    }
    const c = (Math.floor(h / 2) * w + Math.floor(w / 2)) * 4;
    return { brightness: sum / (w * h) / 255, coverage: lit / (w * h), center: [px[c], px[c + 1], px[c + 2]] };
  }

  dispose(): void {
    // Closing the game: the context is let go on purpose, and not asked back.
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    const ext = this.gl.getExtension('WEBGL_lose_context');
    ext?.loseContext();
  }
}
