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
import { MeshBuilder, VERTEX_FLOATS } from './mesh';

export type Preset = 'dos' | 'enhanced' | 'hires';

export const PRESETS: { id: Preset; name: string; lines: number | null }[] = [
  { id: 'dos', name: 'Authentic DOS Era', lines: 200 },
  { id: 'enhanced', name: 'Enhanced 90s', lines: 400 },
  { id: 'hires', name: 'High-Resolution Retro', lines: null },
];

export const TEX_SIZE = 64;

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
uniform float uWater;
uniform float uTime;
out vec4 outColor;
${SHADE}
vec3 glows(vec3 world) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < MAX_LIGHTS; i++) {
    if (i >= uLightCount) break;
    float k = clamp(1.0 - length(world - uLightPos[i].xyz) / uLightPos[i].w, 0.0, 1.0);
    sum += uLightColor[i] * k * k;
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
  vec4 t = texture(uTex, vec3(vUV, vLayer));
  // Water: two layers of ripples drifting across each other, and see-through.
  if (uWater > 0.5) t = mix(t, texture(uTex, vec3(vUV * 0.8 + vec2(-uTime * 0.03, uTime * 0.05), vLayer)), 0.5);
  else if (t.a < 0.5) discard;
  float d = distance(vWorld, uEye);
  float lit = vLight * clamp(1.18 - d * 0.045, 0.35, 1.0);
  // Under the open sky, the sky's own light (bright sun, grey cloud, warm dusk, dark night).
  vec3 light = max(vec3(lit) * mix(vec3(1.0), uSkyLight, vOutdoor), vec3(uAmbient));
  // Muzzle flash: a quick warm light around the player.
  light += uFlash * clamp(1.0 - d * 0.16, 0.0, 1.0);
  if (uTorchColor.r + uTorchColor.g + uTorchColor.b > 0.0) light += torch(vWorld);
  if (uLightCount > 0) light += glows(vWorld);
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
  if (uDither > 0.0) c = floor(c * 20.0 + bayer4(gl_FragCoord.xy)) / 20.0;
  outColor = vec4(c, 1.0);
}`;

/** Screen-space pictures (the weapon in the player's hands), drawn over the world. */
const OVERLAY_VS = `#version 300 es
uniform vec4 uRect;
out vec2 vUV;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vUV = c;
  gl_Position = vec4(mix(uRect.x, uRect.z, c.x), mix(uRect.y, uRect.w, c.y), 0.0, 1.0);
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
in vec2 vUV;
out vec4 outColor;
void main() {
  vec2 uv = vUV;
  if (uWobble > 0.0) uv = clamp(uv + vec2(sin(uv.y * 23.0 + uTime * 3.1), cos(uv.x * 19.0 + uTime * 2.6)) * 0.0045 * uWobble, 0.002, 0.998);
  outColor = texture(uImage, uv * uScale);
}`;

const WORLD_UNIFORMS = [
  'uViewProj',
  'uTex',
  'uEye',
  'uFogColor',
  'uFogDensity',
  'uAmbient',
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
] as const;
const LINE_UNIFORMS = ['uViewProj', 'uColor', 'uEye', 'uFogColor', 'uFogDensity', 'uAmbient', 'uTint', 'uDither', 'uFlash'] as const;
const OVERLAY_UNIFORMS = ['uRect', 'uImage', 'uLight', 'uTint', 'uDither'] as const;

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
  /** The player's flashlight while it is on: colour × brightness, beam half-angle and edge (radians), reach (map units). */
  torch?: { color: Vec3; angle: number; soft: number; range: number };
  /** Lamps and glowing things near the camera (at most 16 are used): world position [x, height, y], reach, colour × strength. */
  lights?: { pos: Vec3; radius: number; color: Vec3 }[];
  /** Aiming: how many times closer the view is (1 or absent: normal). */
  zoom?: number;
  /** The weapon in the player's hands. Its picture's bottom centre sits on the screen's bottom centre. */
  overlay?: { items: OverlayItem[]; light: number; base: { w: number; h: number } };
  /** The camera is underwater: the water's colour (0 … 1) and how thick it is to see through. */
  underwater?: { color: Vec3; thick: number } | null;
}

interface DrawBuffers {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  count: number;
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private world: WebGLProgram;
  private worldU: Record<(typeof WORLD_UNIFORMS)[number], WebGLUniformLocation | null>;
  private lines: WebGLProgram;
  private linesU: Record<(typeof LINE_UNIFORMS)[number], WebGLUniformLocation | null>;
  private sky: WebGLProgram;
  private skyU: Record<(typeof SKY_UNIFORMS)[number], WebGLUniformLocation | null>;
  private blit: WebGLProgram;
  private blitU: Record<'uImage' | 'uScale' | 'uWobble' | 'uTime', WebGLUniformLocation | null>;
  private overlayProg: WebGLProgram;
  private overlayU: Record<(typeof OVERLAY_UNIFORMS)[number], WebGLUniformLocation | null>;
  private overlayTex = new Map<string, WebGLTexture>();
  private emptyVao: WebGLVertexArrayObject;
  private texArray: WebGLTexture | null = null;
  private layers = new Map<string, number>();
  private staticMesh: DrawBuffers | null = null;
  private waterMesh: DrawBuffers | null = null;
  private dyn: DrawBuffers;
  private rainBuf: { vao: WebGLVertexArrayObject; vbo: WebGLBuffer };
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
    this.world = compile(gl, WORLD_VS, WORLD_FS);
    this.worldU = uniforms(gl, this.world, WORLD_UNIFORMS);
    this.lines = compile(gl, LINE_VS, LINE_FS);
    this.linesU = uniforms(gl, this.lines, LINE_UNIFORMS);
    this.sky = compile(gl, SKY_VS, SKY_FS);
    this.skyU = uniforms(gl, this.sky, SKY_UNIFORMS);
    this.blit = compile(gl, BLIT_VS, BLIT_FS);
    this.blitU = uniforms(gl, this.blit, ['uImage', 'uScale', 'uWobble', 'uTime'] as const);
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

  /** Upload all textures as one texture array. Layer 0 is the "missing" checkerboard. */
  setTextures(all: { id: string; source: TexImageSource; rect?: [number, number, number, number] }[]): void {
    const gl = this.gl;
    if (this.texArray) gl.deleteTexture(this.texArray);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    // Every graphics card holds at least 256 pictures in one array; most hold thousands.
    const max = Math.max(256, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) as number);
    const images = all.slice(0, max - 1);
    const count = images.length + 1;
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 7, gl.RGBA8, TEX_SIZE, TEX_SIZE, count);
    const scratch = document.createElement('canvas');
    scratch.width = TEX_SIZE;
    scratch.height = TEX_SIZE;
    const g = scratch.getContext('2d', { willReadFrequently: true })!;
    // Small pixel-art pictures are enlarged with hard edges, not blurred.
    g.imageSmoothingEnabled = false;
    const put = (layer: number, draw: () => void) => {
      g.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
      draw();
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, TEX_SIZE, TEX_SIZE, 1, gl.RGBA, gl.UNSIGNED_BYTE, scratch);
    };
    put(0, () => {
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          g.fillStyle = (x + y) % 2 ? '#c0208a' : '#111111';
          g.fillRect(x * 8, y * 8, 8, 8);
        }
    });
    this.layers.clear();
    images.forEach((img, i) => {
      put(i + 1, () =>
        img.rect
          ? g.drawImage(img.source as CanvasImageSource, img.rect[0], img.rect[1], img.rect[2], img.rect[3], 0, 0, TEX_SIZE, TEX_SIZE)
          : g.drawImage(img.source as CanvasImageSource, 0, 0, TEX_SIZE, TEX_SIZE),
      );
      this.layers.set(img.id, i + 1);
    });
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.texArray = tex;
    this.applySampling();
  }

  layerOf = (id: string): number => {
    const n = this.layers.get(id);
    if (n !== undefined) return n;
    // Shown as the checkerboard; said once in the console so a missing picture is easy to find.
    if (!this.missing.has(id)) {
      this.missing.add(id);
      console.warn(`Simple FPS Maker: no picture called "${id}"; showing a checkerboard.`);
    }
    return 0;
  };
  private missing = new Set<string>();
  /** Is there a picture with this id (built-in or the creator's)? */
  hasLayer = (id: string): boolean => this.layers.has(id);

  /** Upload the screen pictures (weapon frames), each as its own texture. */
  setOverlayImages(images: { id: string; source: TexImageSource }[]): void {
    const gl = this.gl;
    for (const t of this.overlayTex.values()) gl.deleteTexture(t);
    this.overlayTex.clear();
    for (const img of images) {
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
    if (!this.staticMesh) this.staticMesh = this.makeBuffers(this.gl.STATIC_DRAW);
    this.upload(this.staticMesh, mesh, this.gl.STATIC_DRAW);
    this.quads = mesh.indexCount / 6;
  }

  /** The water's surfaces (see water.ts), drawn see-through after the solid world. */
  setWaterMesh(mesh: MeshBuilder): void {
    if (!this.waterMesh) this.waterMesh = this.makeBuffers(this.gl.STATIC_DRAW);
    this.upload(this.waterMesh, mesh, this.gl.STATIC_DRAW);
  }

  setPreset(p: Preset): void {
    this.preset = p;
    this.applySampling();
  }

  private applySampling(): void {
    const gl = this.gl;
    if (!this.texArray) return;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texArray);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, this.preset === 'dos' ? gl.NEAREST : gl.NEAREST_MIPMAP_LINEAR);
  }

  /** Size of the off-screen picture for the current preset and canvas size. */
  pictureSize(): { w: number; h: number } {
    const cw = Math.max(1, this.canvas.width);
    const ch = Math.max(1, this.canvas.height);
    const lines = PRESETS.find((p) => p.id === this.preset)!.lines;
    if (!lines || lines >= ch) return { w: cw, h: ch };
    // Portrait screens keep the same pixel size by using the short side.
    const short = Math.min(cw, ch);
    const k = lines / short;
    return { w: Math.max(1, Math.round(cw * k)), h: Math.max(1, Math.round(ch * k)) };
  }

  private ensureFbo(w: number, h: number): void {
    const gl = this.gl;
    if (this.fbo && this.fboAlloc.w >= w && this.fboAlloc.h >= h) return;
    const aw = Math.max(w, this.fboAlloc.w);
    const ah = Math.max(h, this.fboAlloc.h);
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
    const tint = hexToRgb(env.lightTint);
    if (uw) {
      // Everything takes on the water's colour.
      const m = Math.max(0.01, ...uw.color);
      for (let i = 0; i < 3; i++) tint[i] *= 0.45 + 0.55 * (uw.color[i] / m);
    }
    gl.uniform3fv(u.uTint, tint);
    gl.uniform1f(u.uDither, this.preset === 'dos' ? 1 : 0);
    gl.uniform1f(u.uFlash, f.flash ?? 0);
    gl.uniform3fv(u.uSkyLight ?? null, skyLook(env.sky, !!f.rain).light);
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

  render(f: FrameInput): void {
    const gl = this.gl;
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
    this.shared(this.worldU, f, viewProj);
    gl.uniform1f(this.worldU.uWater, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texArray);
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

    // The weapon in the player's hands.
    if (f.overlay?.items.length) this.drawOverlay(f, w, h);

    // Scale up to the screen with hard pixel edges.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.blit);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboColor);
    gl.uniform1i(this.blitU.uImage, 0);
    gl.uniform2f(this.blitU.uScale, w / this.fboAlloc.w, h / this.fboAlloc.h);
    gl.uniform1f(this.blitU.uWobble, f.underwater ? 1 : 0);
    gl.uniform1f(this.blitU.uTime, f.time);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  private drawSky(f: FrameInput, viewProj: Mat4): void {
    const gl = this.gl;
    gl.useProgram(this.sky);
    gl.uniformMatrix4fv(this.skyU.uInvViewProj, false, invert(viewProj));
    gl.uniform1f(this.skyU.uTime, f.time);
    const look = skyLook(f.env.sky, !!f.rain);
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
    gl.bindVertexArray(this.emptyVao);
    for (const it of o.items) {
      const tex = this.overlayTex.get(it.id);
      if (!tex) continue;
      // Picture pixels → screen pixels (origin top-left) → clip space.
      let x0 = w / 2 + (it.x - o.base.w / 2) * scale;
      let x1 = x0 + it.w * scale;
      if (it.flip) [x0, x1] = [x1, x0];
      const y0 = h - (o.base.h - it.y) * scale;
      const y1 = y0 + it.h * scale;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform4f(this.overlayU.uRect, (x0 / w) * 2 - 1, 1 - (y0 / h) * 2, (x1 / w) * 2 - 1, 1 - (y1 / h) * 2);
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
    if (!this.fbo || !w || !h) return { brightness: 0, coverage: 0, center: [0, 0, 0] };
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
    const ext = this.gl.getExtension('WEBGL_lose_context');
    ext?.loseContext();
  }
}
