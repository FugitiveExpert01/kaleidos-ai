/* The point engine. Every point is one pixel of a real picture, lifted into 3D by a
   depth map. A compute shader holds position, velocity, noise level and colour per
   point; js/site.js only says which picture, where on the page, and how noisy.
   Runs on WebGPU, and on WebGL 2 through the same Three.js renderer. */
import * as T from './vendor/three-0.187.0.js';

const {
  Fn, If, instanceIndex, instancedArray, uniform, texture, hash, vec2, vec3, vec4, float, uint,
  mix, smoothstep, step, select, sin, exp, sqrt, pow, max, min, abs, clamp, dot, mod, floor,
  positionGeometry, cameraProjectionMatrix, cameraViewMatrix, varying,
} = T;

/* Tile order in assets/frames.webp and assets/depth.webp (tools/build_atlas.py). */
export const SLOT = { pour: 0, shot1: 1, shot2: 2, shot3: 3, shot4: 4, shot5: 5, blockout: 6, chapel: 7, mark: 8 };

/* Nearest and furthest distance from the camera, per tile. The picture plane is at D. */
const RANGE = [[1.35, 2.5], [1.15, 3.6], [1.35, 2.5], [1.3, 2.7], [1.35, 2.7], [1.6, 1.6], [1.35, 2.7], [0.95, 4.2], [1.6, 1.6]];
const D = 1.6;
const ASPECT = 16 / 9;
const GRIDS = [[768, 432], [576, 324], [432, 243], [320, 180]];

async function loadTexture(url, colorSpace) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const t = new T.Texture(bitmap);
  t.flipY = false;
  t.generateMipmaps = false;
  t.minFilter = t.magFilter = T.LinearFilter;
  t.colorSpace = colorSpace;
  t.needsUpdate = true;
  return t;
}

/* onLost fires if the graphics device goes away, so the page can fall back. */
export async function createEngine(canvas, { webgl = false, onLost = () => {} } = {}) {
  const query = new URLSearchParams(location.search);
  const renderer = new T.WebGPURenderer({ canvas, alpha: true, antialias: false, forceWebGL: webgl || query.has('webgl') });
  const [, frames, depths] = await Promise.all([
    renderer.init(),
    loadTexture(`assets/frames.webp`, T.SRGBColorSpace),
    loadTexture(`assets/depth.webp`, T.NoColorSpace),
  ]);
  renderer.setClearColor(0x000000, 0);
  const webgpu = renderer.backend.isWebGPUBackend === true;

  let lost = false;
  const lose = () => { if (!lost) { lost = true; onLost(webgpu); } };
  if (webgpu) renderer.backend.device.lost.then(lose);
  else canvas.addEventListener('webglcontextlost', lose);

  const small = Math.min(screen.width, screen.height) < 700;
  const pinned = GRIDS.findIndex(([w]) => String(w) === query.get('points'));
  let tier = pinned >= 0 ? pinned : (webgpu ? 0 : 1) + (small ? 1 : 0);

  const u = {
    grid: uniform(new T.Vector2(...GRIDS[tier])),
    time: uniform(0), dt: uniform(0.016), reset: uniform(1),
    a: uniform(0), b: uniform(0), blend: uniform(1), kick: uniform(0.6),
    order: uniform(new T.Vector3(1, 0, 0)),
    rangeA: uniform(new T.Vector2(1.3, 2.6)), rangeB: uniform(new T.Vector2(1.3, 2.6)),
    noise: uniform(1), fray: uniform(new T.Vector4(0, 0, 0, 0)),
    pointer: uniform(new T.Vector2(-9, -9)), push: uniform(new T.Vector2()), brush: uniform(0),
    scale: uniform(new T.Vector2(1, 1)), offset: uniform(new T.Vector2()),
  };

  const N = GRIDS[0][0] * GRIDS[0][1];
  const pos = instancedArray(N, 'vec4'); // xyz
  const vel = instancedArray(N, 'vec4'); // xyz, w = noise level
  const col = instancedArray(N, 'vec4'); // linear rgb, w = size

  const tile = (slot, uv) => uv.clamp(0.002, 0.998).add(vec2(mod(slot, 3), floor(slot.div(3).add(0.01)))).div(3);
  const rnd = (k) => hash(instanceIndex.add(uint(k * 400009)));
  const gauss = (k) => vec3(
    rnd(k).add(rnd(k + 1)).add(rnd(k + 2)), rnd(k + 3).add(rnd(k + 4)).add(rnd(k + 5)), rnd(k + 6).add(rnd(k + 7)).add(rnd(k + 8)),
  ).sub(1.5).mul(1.9);

  const step1 = Fn(() => {
    const P = pos.element(instanceIndex), V = vel.element(instanceIndex), C = col.element(instanceIndex);
    const id = float(instanceIndex);
    const uv = vec2(mod(id, u.grid.x).add(0.5), floor(id.div(u.grid.x)).add(0.5)).div(u.grid).toVar();
    const r = rnd(1).toVar();

    // Which picture this point belongs to. `order` decides who changes over first:
    // at random, left to right, or far to near.
    const depthB = texture(depths, tile(u.b, uv)).level(0).r;
    const turn = dot(u.order, vec3(r, uv.x, depthB)).toVar();
    const head = u.blend.mul(1.02).sub(0.01).toVar();
    const isB = step(turn, head).toVar();
    const slot = mix(u.a, u.b, isB).toVar();
    const range = mix(u.rangeA, u.rangeB, isB).toVar();
    const moving = step(0.001, u.blend).mul(step(u.blend, 0.999));
    const kick = smoothstep(0.16, 0.0, abs(head.sub(turn))).mul(moving).mul(u.kick);

    // The pixel's own place in space: the camera at the origin sees the flat picture.
    const info = texture(depths, tile(slot, uv)).level(0).toVar();
    const dist = float(1).div(mix(float(1).div(range.y), float(1).div(range.x), info.r)).toVar();
    const home = vec3(uv.x.sub(0.5).mul(ASPECT).mul(dist).div(D), float(0.5).sub(uv.y).mul(dist).div(D), dist.negate()).toVar();

    // Noise level: the global schedule, frayed picture edges, change-overs, the pointer.
    const f = u.fray;
    const edge = max(
      max(smoothstep(f.x, 0.0, uv.x).mul(step(0.001, f.x)), smoothstep(f.y, 0.0, uv.x.oneMinus()).mul(step(0.001, f.y))),
      max(smoothstep(f.z, 0.0, uv.y).mul(step(0.001, f.z)), smoothstep(f.w, 0.0, uv.y.oneMinus()).mul(step(0.001, f.w))),
    ).toVar();
    const loose = step(rnd(2), edge.mul(edge)).mul(edge).mul(0.62);
    const schedule = clamp(u.noise.mul(1.5).sub(r.mul(0.5)), 0, 1);
    const want = max(max(schedule, loose), kick).toVar();
    const q = uv.sub(u.pointer).mul(vec2(ASPECT, 1)).toVar();
    const touch = exp(dot(q, q).div(-0.011)).mul(u.brush).toVar();
    const rate = mix(float(1.9), float(9), step(V.w, want));
    const n = clamp(V.w.add(want.sub(V.w).mul(exp(u.dt.mul(rate).negate()).oneMinus())).add(touch.mul(u.dt).mul(9)), 0, 1).toVar();

    // Where noise carries it.
    const drift = vec3(
      sin(home.y.mul(5).add(u.time.mul(0.5)).add(r.mul(6.28))),
      sin(home.x.mul(4).add(u.time.mul(0.4)).add(r.mul(9.0))),
      sin(home.x.add(home.y).mul(3).add(u.time.mul(0.45)).add(r.mul(12.0))),
    );
    const away = gauss(10).mul(vec3(0.5, 0.36, 0.42)).add(drift.mul(0.1)).mul(pow(n, 2.1));
    const goal = home.add(away).toVar();

    const v = V.xyz.add(goal.sub(P.xyz).mul(u.dt).mul(42)).mul(exp(u.dt.mul(-9.5))).toVar();
    v.addAssign(vec3(u.push, 0.25).mul(touch).mul(u.dt).mul(rnd(3).add(0.35)).mul(16));

    // Colour under forward noising: sqrt(a) * x0 + sqrt(1 - a) * noise.
    const x0 = texture(frames, tile(slot, uv)).level(0).rgb;
    const alpha = smoothstep(0.0, 0.8, n).oneMinus();
    const g = gauss(30);
    const eps = clamp(vec3(0.22).add(vec3(g.x).mul(0.2)).add(g.mul(0.09)), 0.0, 1.0);
    const paint = x0.mul(sqrt(alpha)).add(mix(eps, x0, 0.3).mul(sqrt(alpha.oneMinus())));
    // Edges thin out as well as scatter, so the picture ends without an outline.
    const keep = step(edge.mul(0.92), rnd(5));
    const size = smoothstep(0.35, 0.65, info.g).mul(keep).mul(mix(float(1), rnd(4).mul(0.9).add(0.35), n));
    const c = vec4(paint, size);

    If(u.reset.greaterThan(0.5), () => {
      P.assign(vec4(goal, 1));
      V.assign(vec4(0, 0, 0, n));
      C.assign(c);
    }).Else(() => {
      P.assign(vec4(P.xyz.add(v.mul(u.dt)), 1));
      V.assign(vec4(v, n));
      C.assign(mix(C, c, exp(u.dt.mul(-11)).oneMinus()));
    });
  });

  const material = new T.MeshBasicNodeMaterial();
  const colour = col.toAttribute();
  material.vertexNode = Fn(() => {
    const view = cameraViewMatrix.mul(vec4(pos.toAttribute().xyz, 1)).toVar();
    // One grid cell at this point's own depth, a hair over so neighbours meet.
    const cell = float(1.16).div(u.grid.y).mul(max(view.z.negate(), 0.2)).div(D);
    const spread = mix(cell, float(1.16).div(u.grid.y), 0.25).mul(colour.w);
    view.xy.addAssign(positionGeometry.xy.mul(spread));
    const clip = cameraProjectionMatrix.mul(view).toVar();
    // Fits the 16:9 picture to its slot in the page layout.
    return vec4(clip.xy.mul(u.scale).add(u.offset.mul(clip.w)), clip.zw);
  })();
  material.colorNode = varying(colour.xyz);

  const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  const scene = new T.Scene();
  scene.add(mesh);
  const camera = new T.PerspectiveCamera((2 * Math.atan(0.5 / D) * 180) / Math.PI, ASPECT, 0.05, 20);

  let kernel;
  function useTier(i) {
    tier = i;
    const [w, h] = GRIDS[i];
    u.grid.value.set(w, h);
    kernel?.dispose();
    kernel = step1().compute(w * h);
    mesh.count = w * h;
    u.reset.value = 1;
  }
  useTier(tier);

  let vw = 0, vh = 0;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w === vw && h === vh) return;
    vw = w; vh = h;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 2 : 1.75));
    renderer.setSize(w, h, false);
  }

  let blank = false, slow = 0, seen = 0;
  const pivot = new T.Vector3(0, 0, -D);

  return {
    u, webgpu,
    get points() { return mesh.count; },
    range(which, slot) { u[which].value.set(...RANGE[slot]); },
    /* rect: where the picture sits, in CSS pixels. cam: offset from the original viewpoint. */
    frame(dt, rect, cam) {
      if (lost) return;
      resize();
      const visible = rect && rect.top < vh * 1.15 && rect.top + rect.height > -vh * 0.15;
      if (!visible) {
        if (!blank) { mesh.visible = false; renderer.render(scene, camera); mesh.visible = true; blank = true; }
        return;
      }
      blank = false;
      u.scale.value.set(rect.width / vw, rect.height / vh);
      u.offset.value.set(((rect.left + rect.width / 2) / vw) * 2 - 1, 1 - ((rect.top + rect.height / 2) / vh) * 2);
      camera.position.set(cam.x, cam.y, cam.z);
      camera.lookAt(pivot.x + cam.x * 0.35, pivot.y + cam.y * 0.35, -D + Math.min(cam.z, 0));
      const steps = dt > 0.022 ? 2 : 1;
      u.dt.value = Math.min(dt, 0.05) / steps;
      for (let i = 0; i < steps; i++) {
        u.time.value += u.dt.value;
        renderer.compute(kernel);
        u.reset.value = 0;
      }
      renderer.render(scene, camera);

      // Struggling machines get fewer, larger points instead of a slow page.
      if (pinned < 0 && ++seen > 40 && tier < GRIDS.length - 1) {
        slow = slow * 0.95 + (dt > 0.03 ? 0.05 : 0);
        if (slow > 0.6) { slow = 0; seen = 0; useTier(tier + 1); }
      }
    },
  };
}
