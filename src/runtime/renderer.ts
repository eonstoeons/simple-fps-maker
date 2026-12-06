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
uniform mat4 uViewProj;
out vec2 vUV;
flat out float vLayer;
out float vLight;
out vec3 vWorld;
void main() {
  vUV = aUV;
  vLayer = aLayer;
  vLight = aLight;
  vWorld = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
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
in vec3 vWorld;
out vec4 outColor;
${SHADE}
void main() {
  vec4 t = texture(uTex, vec3(vUV, vLayer));
  if (t.a < 0.5) discard;
  float d = distance(vWorld, uEye);
  float lit = vLight * clamp(1.18 - d * 0.045, 0.35, 1.0);
  // Muzzle flash: a quick warm light around the player.
  lit += uFlash * clamp(1.0 - d * 0.16, 0.0, 1.0);
  vec3 c = t.rgb * max(lit, uAmbient) * uTint * mix(vec3(1.0), vec3(1.12, 1.0, 0.8), clamp(uFlash, 0.0, 1.0));
  outColor = vec4(finish(c, vWorld), 1.0);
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
uniform float uOvercast;
uniform vec3 uHorizon;
uniform float uDither;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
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
  vec3 zenith = mix(vec3(0.035, 0.05, 0.10), vec3(0.06, 0.065, 0.075), uOvercast);
  vec3 horizon = mix(uHorizon * 0.6 + vec3(0.09, 0.11, 0.16), uHorizon * 0.7 + vec3(0.11, 0.12, 0.13), uOvercast);
  vec3 c = mix(horizon, zenith, smoothstep(-0.05, 0.6, up));
  // Clouds drifting across a flat sky plane.
  vec2 uv = dir.xz / max(0.08, dir.y + 0.12) * 0.6 + vec2(uTime * 0.012, uTime * 0.004);
  float cl = smoothstep(0.42 - uOvercast * 0.3, 0.9, fbm(uv * 1.4));
  c = mix(c, mix(vec3(0.12, 0.13, 0.17), vec3(0.16, 0.165, 0.17), uOvercast), cl * (0.55 + uOvercast * 0.4) * smoothstep(-0.02, 0.2, up));
  // Stars, hidden by cloud and rain.
  vec2 sp = vec2(atan(dir.z, dir.x) * 120.0, dir.y * 260.0);
  float st = step(0.996, hash(floor(sp))) * (1.0 - cl) * (1.0 - uOvercast) * smoothstep(0.05, 0.3, up);
  c += vec3(0.75, 0.8, 0.95) * st;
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
in vec2 vUV;
out vec4 outColor;
void main() { outColor = texture(uImage, vUV * uScale); }`;

const WORLD_UNIFORMS = ['uViewProj', 'uTex', 'uEye', 'uFogColor', 'uFogDensity', 'uAmbient', 'uTint', 'uDither', 'uFlash'] as const;
const LINE_UNIFORMS = ['uViewProj', 'uColor', 'uEye', 'uFogColor', 'uFogDensity', 'uAmbient', 'uTint', 'uDither', 'uFlash'] as const;
const OVERLAY_UNIFORMS = ['uRect', 'uImage', 'uLight', 'uTint', 'uDither'] as const;

/** A picture drawn over the world, placed on a 640 × 400 screen (see VIEW_BASE). */
export interface OverlayItem {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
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
  /** The weapon in the player's hands. Its picture's bottom centre sits on the screen's bottom centre. */
  overlay?: { items: OverlayItem[]; light: number; base: { w: number; h: number } };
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
  private skyU: Record<'uInvViewProj' | 'uTime' | 'uOvercast' | 'uHorizon' | 'uDither', WebGLUniformLocation | null>;
  private blit: WebGLProgram;
  private blitU: Record<'uImage' | 'uScale', WebGLUniformLocation | null>;
  private overlayProg: WebGLProgram;
  private overlayU: Record<(typeof OVERLAY_UNIFORMS)[number], WebGLUniformLocation | null>;
  private overlayTex = new Map<string, WebGLTexture>();
  private emptyVao: WebGLVertexArrayObject;
  private texArray: WebGLTexture | null = null;
  private layers = new Map<string, number>();
  private staticMesh: DrawBuffers | null = null;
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
    this.skyU = uniforms(gl, this.sky, ['uInvViewProj', 'uTime', 'uOvercast', 'uHorizon', 'uDither'] as const);
    this.blit = compile(gl, BLIT_VS, BLIT_FS);
    this.blitU = uniforms(gl, this.blit, ['uImage', 'uScale'] as const);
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

  layerOf = (id: string): number => this.layers.get(id) ?? 0;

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

  setPreset(p: Preset): void {
    this.preset = p;
    this.applySampling();
  }

  private applySampling(): void {
    const gl = this.gl;
    if (!this.texArray) return;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texArray);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(
      gl.TEXTURE_2D_ARRAY,
      gl.TEXTURE_MIN_FILTER,
      this.preset === 'dos' ? gl.NEAREST : gl.NEAREST_MIPMAP_LINEAR,
    );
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
    gl.uniform3fv(u.uFogColor, hexToRgb(env.fogColor));
    gl.uniform1f(u.uFogDensity, (env.fogDensity / 100) * 0.11);
    gl.uniform1f(u.uAmbient, (env.ambientLight / 100) * 0.75);
    gl.uniform3fv(u.uTint, hexToRgb(env.lightTint));
    gl.uniform1f(u.uDither, this.preset === 'dos' ? 1 : 0);
    gl.uniform1f(u.uFlash, f.flash ?? 0);
  }

  render(f: FrameInput): void {
    const gl = this.gl;
    const { w, h } = this.pictureSize();
    this.ensureFbo(w, h);
    this.frame.w = w;
    this.frame.h = h;
    const aspect = w / h;
    // 90° across on wide screens; on tall phone screens keep a sensible height.
    const fovY = Math.min((100 * Math.PI) / 180, 2 * Math.atan(Math.tan(Math.PI / 4) / aspect));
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

    // Sky first, behind everything.
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.sky);
    gl.uniformMatrix4fv(this.skyU.uInvViewProj, false, invert(viewProj));
    gl.uniform1f(this.skyU.uTime, f.time);
    gl.uniform1f(this.skyU.uOvercast, f.rain ? 1 : 0);
    gl.uniform3fv(this.skyU.uHorizon, hexToRgb(f.env.fogColor));
    gl.uniform1f(this.skyU.uDither, this.preset === 'dos' ? 1 : 0);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // World.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(this.world);
    this.shared(this.worldU, f, viewProj);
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

    // Rain.
    if (f.rain && f.rainCount) {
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
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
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
      const x0 = w / 2 + (it.x - o.base.w / 2) * scale;
      const x1 = x0 + it.w * scale;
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
