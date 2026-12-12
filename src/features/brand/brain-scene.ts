/**
 * The spinning brain on the home page, in WebGL (three.js). Loaded only when
 * the brain scrolls into view (Brain3D.tsx), so the rest of the page never
 * waits for it.
 *
 * Everything is built here from numbers, in the millimetres of the standard
 * brain (MNI space: x to the right, y to the front, z up), so the parts sit
 * where they really are: two folded hemispheres, the cerebellum and the
 * brainstem. Inside, five regions that work while you write (brain-regions.ts)
 * light up one at a time, each in its own colour, drawn through the brain as
 * if it were glass (`show`).
 *
 * Everything is shaded like the old dithered photograph: lit, darkened in the
 * folds, then dithered on a coarse grid of screen pixels, the brain to ink and
 * white and each region to two tones of its colour, with a pulsing glow of
 * dots round it. A region fades in and out in the same pattern, a few more of
 * its dots appearing (or going) each frame.
 */
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { REGIONS, type RegionShape } from "./brain-regions";

export type BrainSceneOptions = { still: boolean };
export type BrainScene = {
  resize(): void;
  start(): void;
  stop(): void;
  /** Light up one region (its index in REGIONS); the others fade out. */
  show(index: number): void;
  dispose(): void;
};

/** How quickly a region fades in or out (higher is quicker). */
const FADE = 3.5;
/** Size of one dither cell, in CSS pixels. */
const CELL = 2;
/** One full turn, in seconds. */
const TURN_SECONDS = 36;
/** One beat of a lit region's glow, in seconds. */
const PULSE_SECONDS = 2.6;
/** How far a region's glow reaches past it (1.4 = 40% bigger). */
const GLOW_REACH = 1.4;
/** The middle of the brain, in MNI millimetres: the model turns about this. */
const MIDDLE = new THREE.Vector3(0, -18, 8);

const INK = new THREE.Color("#211f1c");
const PAPER = new THREE.Color("#ffffff");

// ---- Noise ---------------------------------------------------------------------

/** Ken Perlin's improved noise, seeded so the folds are the same on every visit. */
function makeNoise(seed: number) {
  const p = new Uint8Array(512);
  const perm = Array.from({ length: 256 }, (_, i) => i);
  let s = seed;
  for (let i = 255; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (t: number, a: number, b: number) => a + t * (b - a);
  const grad = (h: number, x: number, y: number, z: number) => {
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
  };
  return (x: number, y: number, z: number) => {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const Z = Math.floor(z) & 255;
    x -= Math.floor(x);
    y -= Math.floor(y);
    z -= Math.floor(z);
    const u = fade(x);
    const v = fade(y);
    const w = fade(z);
    const A = p[X] + Y;
    const AA = p[A] + Z;
    const AB = p[A + 1] + Z;
    const B = p[X + 1] + Y;
    const BA = p[B] + Z;
    const BB = p[B + 1] + Z;
    return lerp(
      w,
      lerp(v, lerp(u, grad(p[AA] & 15, x, y, z), grad(p[BA] & 15, x - 1, y, z)), lerp(u, grad(p[AB] & 15, x, y - 1, z), grad(p[BB] & 15, x - 1, y - 1, z))),
      lerp(
        v,
        lerp(u, grad(p[AA + 1] & 15, x, y, z - 1), grad(p[BA + 1] & 15, x - 1, y, z - 1)),
        lerp(u, grad(p[AB + 1] & 15, x, y - 1, z - 1), grad(p[BB + 1] & 15, x - 1, y - 1, z - 1)),
      ),
    );
  };
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const gauss = (x: number, width: number) => Math.exp(-(x * x) / (width * width));

/** How far along a direction a superellipsoid reaches (solved by halving). */
function reach(d: THREE.Vector3, rx: number, ry: number, rz: number, px: number, p: number) {
  const f = (r: number) => Math.pow(Math.abs(r * d.x) / rx, px) + Math.pow(Math.abs(r * d.y) / ry, p) + Math.pow(Math.abs(r * d.z) / rz, p);
  let lo = 0;
  let hi = 200;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 1) hi = mid;
    else lo = mid;
  }
  return lo;
}

// ---- The parts -------------------------------------------------------------------

/**
 * One cerebral hemisphere: a rounded box of a shape, flat on the inside where
 * it meets the other, with the temporal lobe hanging below at the side, the
 * lateral fissure cut above it, and the whole surface folded into gyri and
 * sulci. `cavity` (0 on a gyrus, 1 at the bottom of a sulcus) darkens the folds.
 */
function hemisphere(side: 1 | -1, noise: ReturnType<typeof makeNoise>) {
  const geo = new THREE.SphereGeometry(1, 220, 160);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cavity = new Float32Array(pos.count);
  // The two hemispheres sit close, their flat inner faces almost touching,
  // with only the thin longitudinal fissure between them.
  const centre = new THREE.Vector3(side * 29, -17, 14);
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    // Sphere y is up; turn it into MNI directions (x right, y front, z up).
    d.set(pos.getX(i), -pos.getZ(i), pos.getY(i)).normalize();
    const lateral = side * d.x; // > 0 out to the side, < 0 toward the middle
    const rz = d.z > 0 ? 58 : 44;
    const rx = lateral > 0 ? 37 : 31;
    const r = reach(d, rx, 86, rz, lateral > 0 ? 2.3 : 7, 2.3);
    const pt = d.clone().multiplyScalar(r);

    // Narrower and lower toward the poles; the back drops.
    if (lateral > 0) pt.x *= 1 - 0.18 * Math.pow(pt.y / 86, 2); // only the outer side tapers, so the inner faces stay together
    if (pt.y < 0) pt.z -= 10 * Math.pow(-pt.y / 86, 2);
    // The underside of the frontal lobe is flatter, the temporal lobe hangs lower at the side.
    if (pt.z < 0 && pt.y > 18) pt.z *= 0.62;
    if (lateral > 0 && pt.z < 4) pt.z -= 14 * gauss(pt.y + 4, 30) * smoothstep(0.1, 0.7, lateral);

    // The lateral (Sylvian) fissure: a deep cut rising from front-low to back-high.
    const fissure = pt.z - (-2 + 0.35 * (6 - pt.y));
    const cut = lateral > 0.25 && pt.y < 30 && pt.y > -45 ? 7 * gauss(fissure, 3.2) * smoothstep(0.25, 0.6, lateral) : 0;

    // Gyri and sulci: the zero lines of warped noise become the sulci.
    const wx = noise(pt.x * 0.02 + 11, pt.y * 0.02, pt.z * 0.02) * 9;
    const wy = noise(pt.x * 0.02, pt.y * 0.02 + 23, pt.z * 0.02) * 9;
    const n = noise((pt.x + wx) / 11, (pt.y + wy) / 13, pt.z / 11);
    const fold = 1 - smoothstep(0.02, 0.24, Math.abs(n));
    // The inner face is folded more shallowly, so it does not pull away from its partner.
    const depth = (lateral > 0 ? 4.2 : 0.8 + 3.4 * smoothstep(-0.95, -0.3, lateral)) * fold + cut;
    cavity[i] = Math.min(1, fold * 0.9 + cut / 7);

    pt.addScaledVector(d, -depth).add(centre);
    pos.setXYZ(i, pt.x, pt.y, pt.z);
  }
  return welded(geo, cavity);
}

/** Joins up the sphere's seam (its duplicate points) so the shading has no line down it. */
function welded(geo: THREE.BufferGeometry, cavity: Float32Array) {
  geo.setAttribute("cavity", new THREE.BufferAttribute(cavity, 1));
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  const out = mergeVertices(geo, 1e-3);
  geo.dispose();
  out.computeVertexNormals();
  return out;
}

/** The cerebellum, tucked under the back: fine horizontal folds (folia). */
function cerebellum(noise: ReturnType<typeof makeNoise>) {
  const geo = new THREE.SphereGeometry(1, 160, 110);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cavity = new Float32Array(pos.count);
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.set(pos.getX(i), -pos.getZ(i), pos.getY(i)).normalize();
    const r = reach(d, 50, 30, 22, 2.4, 2.2);
    const pt = d.clone().multiplyScalar(r);
    pt.z -= 5 * gauss(pt.x, 9) * (d.z < 0 ? 1 : 0.4); // the dip between its two halves
    const wobble = noise(pt.x * 0.05, pt.y * 0.05, pt.z * 0.05) * 1.5;
    const fold = Math.pow(Math.abs(Math.sin((pt.z * 0.85 + pt.y * 0.35 + wobble) * 0.9)), 0.35);
    const depth = 1.6 * (1 - fold);
    cavity[i] = 1 - fold;
    pt.addScaledVector(d, -depth).add(new THREE.Vector3(0, -70, -32));
    pos.setXYZ(i, pt.x, pt.y, pt.z);
  }
  return welded(geo, cavity);
}

/** The brainstem: a tapering stalk running down and slightly back. */
function brainstem() {
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -18, 2),
    new THREE.Vector3(0, -26, -24),
    new THREE.Vector3(0, -34, -50),
    new THREE.Vector3(0, -38, -66),
  ]);
  const geo = tube(path, (t) => 13 - 4 * t, 48, 28);
  geo.setAttribute("cavity", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count), 1));
  return geo;
}

/**
 * One region's shape on one side, from its numbers in brain-regions.ts. A
 * blob is a sphere stretched to the region's size and gently lumpy, so it
 * reads as tissue rather than a ball; a tube follows its centre line.
 * `along` runs 0 to 1 (bottom to top of a blob, head to tail of a tube) for
 * the shading into the lighter colour. `grow` makes the larger shell of its glow.
 */
function regionGeometry(shape: RegionShape, flip: 1 | -1, noise: ReturnType<typeof makeNoise>, grow = 1) {
  if (shape.kind === "tube") {
    const curve = new THREE.CatmullRomCurve3(shape.path.map(([x, y, z]) => new THREE.Vector3(flip * x, y, z)));
    const r = shape.radius;
    const radius = (t: number) => {
      const at = t * (r.length - 1);
      const i = Math.min(r.length - 2, Math.floor(at));
      return (r[i] + (r[i + 1] - r[i]) * (at - i)) * grow;
    };
    return tube(curve, radius, 80, 20);
  }
  const geo = new THREE.SphereGeometry(1, 48, 32);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const along = new Float32Array(pos.count);
  const d = new THREE.Vector3();
  const [cx, cy, cz] = shape.centre;
  const [rx, ry, rz] = shape.radii;
  for (let i = 0; i < pos.count; i++) {
    d.set(pos.getX(i), -pos.getZ(i), pos.getY(i)).normalize();
    const lump = (1 + 0.16 * noise(d.x * 1.6 + flip * 5, d.y * 1.6 + cx * 0.1, d.z * 1.6)) * grow;
    pos.setXYZ(i, flip * cx + d.x * rx * lump, cy + d.y * ry * lump, cz + d.z * rz * lump);
    along[i] = (d.z + 1) / 2;
  }
  geo.setAttribute("along", new THREE.BufferAttribute(along, 1));
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  const out = mergeVertices(geo, 1e-4);
  geo.dispose();
  out.computeVertexNormals();
  return out;
}

/** A tube along a curve whose thickness changes along it, with `along` running 0 (head) to 1 (tail). */
function tube(curve: THREE.Curve<THREE.Vector3>, radius: (t: number) => number, segments: number, sides: number) {
  const frames = curve.computeFrenetFrames(segments, false);
  const positions: number[] = [];
  const along: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, p);
    const r = radius(t);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const n = frames.normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      positions.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      along.push(t);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // Round off the two ends.
  const caps = [0, segments];
  for (const i of caps) {
    const t = i / segments;
    curve.getPointAt(t, p);
    const centre = positions.length / 3;
    positions.push(p.x, p.y, p.z);
    along.push(t);
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      index.push(...(i === 0 ? [centre, a + 1, a] : [centre, a, a + 1]));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// ---- Materials -------------------------------------------------------------------

/** The 4 x 4 Bayer pattern: a threshold from 0 to 1 for each screen pixel. */
const BAYER = /* glsl */ `
  float bayer(vec2 p) {
    int x = int(mod(p.x, 4.0));
    int y = int(mod(p.y, 4.0));
    int i = x + y * 4;
    int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
    return (float(m[i]) + 0.5) / 16.0;
  }`;

/** Lit and darkened in the folds, then dithered to ink and white with a 4 x 4 Bayer pattern. */
function brainMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ink: { value: INK }, paper: { value: PAPER } },
    vertexShader: /* glsl */ `
      attribute float cavity;
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vCavity;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        vCavity = cavity;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 ink;
      uniform vec3 paper;
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vCavity;
      ${BAYER}
      void main() {
        vec3 n = normalize(vNormal);
        float key = max(dot(n, normalize(vec3(-0.45, 0.65, 0.6))), 0.0);
        float fill = max(dot(n, normalize(vec3(0.7, -0.1, 0.5))), 0.0);
        float rim = pow(1.0 - max(dot(n, normalize(vView)), 0.0), 2.2);
        float light = 0.16 + 0.68 * key + 0.18 * fill - 0.38 * rim;
        light *= 1.0 - 0.62 * vCavity;
        light = clamp(light, 0.0, 0.86);
        gl_FragColor = vec4(light > bayer(gl_FragCoord.xy) ? paper : ink, 1.0);
      }`,
  });
}

/**
 * A lit region, seen through the brain, dithered like the brain but in two
 * tones of its own colour (so it stays solid against the grey of the brain
 * behind), shading toward the lighter one along it (`along`) and brightening
 * on each beat of `pulse`. `strength` fades it in and out through the same
 * dot pattern.
 *
 * Its glow is a larger shell round it (`glow`): dots of the light colour, close
 * together next to the region and fewer further out, growing denser and
 * reaching further on each beat. Still dots, never a soft blur.
 */
function regionMaterial(colour: string, light: string, glow: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: {
      strength: { value: 0 },
      pulse: { value: 0 },
      colour: { value: new THREE.Color(colour) },
      light: { value: new THREE.Color(light) },
      paper: { value: PAPER },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float along;
      varying float vAlong;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vAlong = along;
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: glow
      ? /* glsl */ `
      uniform float strength;
      uniform float pulse;
      uniform vec3 light;
      varying vec3 vNormal;
      varying vec3 vView;
      ${BAYER}
      void main() {
        if (bayer(floor(gl_FragCoord.xy / 2.0)) >= strength) discard;
        // How far in from the shell's outline: 0 at its edge, about 0.7 where the region itself begins.
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float density = smoothstep(0.0, 0.75, facing) * (0.18 + 0.55 * pulse);
        if (bayer(gl_FragCoord.yx + vec2(1.0, 2.0)) >= density) discard;
        gl_FragColor = vec4(light, 1.0);
      }`
      : /* glsl */ `
      uniform float strength;
      uniform float pulse;
      uniform vec3 colour;
      uniform vec3 light;
      uniform vec3 paper;
      varying float vAlong;
      varying vec3 vNormal;
      varying vec3 vView;
      ${BAYER}
      void main() {
        // Fading: only the dots whose threshold is under the strength show. The fade works
        // in blocks of 2 x 2 dots, so each block keeps the shading's mix of light and dark.
        if (bayer(floor(gl_FragCoord.xy / 2.0)) >= strength) discard;
        vec3 n = normalize(vNormal);
        float key = max(dot(n, normalize(vec3(-0.45, 0.65, 0.6))), 0.0);
        float fill = max(dot(n, normalize(vec3(0.7, -0.1, 0.5))), 0.0);
        float rim = pow(1.0 - max(dot(n, normalize(vView)), 0.0), 2.2);
        float lit = clamp(0.08 + 0.5 * key + 0.15 * fill - 0.3 * rim + 0.22 * pulse, 0.0, 0.8);
        vec3 dark = mix(colour, light, smoothstep(0.15, 1.0, vAlong) * 0.45);
        vec3 bright = mix(light, paper, 0.25 + 0.35 * pulse);
        gl_FragColor = vec4(lit > bayer(gl_FragCoord.yx + vec2(1.0, 2.0)) ? bright : dark, 1.0);
      }`,
  });
}

// ---- The scene -------------------------------------------------------------------

export function createBrainScene(canvas: HTMLCanvasElement, { still }: BrainSceneOptions): BrainScene {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "low-power" });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 4 / 3, 10, 2000);
  camera.position.set(0, 120, 440);
  camera.lookAt(0, -1, 0);

  const noise = makeNoise(7);
  // MNI (x right, y front, z up) into three's (x right, y up, z toward you), centred.
  const brain = new THREE.Group();
  const model = new THREE.Group();
  model.rotation.x = -Math.PI / 2;
  model.position.set(-MIDDLE.x, -MIDDLE.z, MIDDLE.y);
  brain.add(model);
  scene.add(brain);

  const surface = brainMaterial();
  const solids = [hemisphere(-1, noise), hemisphere(1, noise), cerebellum(noise), brainstem()];
  for (const geo of solids) model.add(new THREE.Mesh(geo, surface));

  // Each region, on one side or both, drawn over the brain; all hidden until shown.
  const regions = REGIONS.map((region) => {
    const materials = [regionMaterial(region.colour, region.light, true), regionMaterial(region.colour, region.light, false)];
    const flips: (1 | -1)[] = region.shape.sides === "left" ? [1] : [1, -1];
    const geos: THREE.BufferGeometry[] = [];
    const meshes: THREE.Mesh[] = [];
    for (const flip of flips) {
      // The glow first, then the region drawn over its middle.
      [GLOW_REACH, 1].forEach((grow, i) => {
        const geo = regionGeometry(region.shape, flip, noise, grow);
        const mesh = new THREE.Mesh(geo, materials[i]);
        mesh.renderOrder = 1 + i;
        model.add(mesh);
        geos.push(geo);
        meshes.push(mesh);
      });
    }
    return { materials, geos, meshes, strength: 0, target: 0 };
  });
  const setStrength = (r: (typeof regions)[number], value: number) => {
    r.strength = value;
    for (const m of r.materials) m.uniforms.strength.value = value;
    for (const m of r.meshes) m.visible = value > 0.005;
  };

  // Seen from the left side to begin with, as the old drawing was.
  const startAngle = Math.PI / 2;
  let frame = 0;
  let began = 0;
  let last = 0;

  const draw = (now: number) => {
    const seconds = (now - began) / 1000;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    for (const r of regions)
      if (r.strength !== r.target)
        setStrength(r, Math.abs(r.target - r.strength) < 0.01 ? r.target : r.strength + (r.target - r.strength) * Math.min(1, dt * FADE));
    brain.rotation.y = still ? startAngle : startAngle + (seconds / TURN_SECONDS) * Math.PI * 2;
    // The beat: rising smoothly to a peak and settling again; held part-way up when still.
    const pulse = still ? 0.6 : 0.5 - 0.5 * Math.cos(((seconds % PULSE_SECONDS) / PULSE_SECONDS) * Math.PI * 2);
    for (const r of regions) if (r.strength > 0) for (const m of r.materials) m.uniforms.pulse.value = pulse;
    renderer.render(scene, camera);
  };
  const loop = (now: number) => {
    draw(now);
    frame = requestAnimationFrame(loop);
  };

  const scene3d: BrainScene = {
    resize() {
      const box = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(box.width / CELL));
      const h = Math.max(1, Math.round(box.height / CELL));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      draw(performance.now());
    },
    start() {
      if (still || frame) return;
      if (!began) began = performance.now();
      frame = requestAnimationFrame(loop);
    },
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    },
    show(index) {
      regions.forEach((r, i) => {
        r.target = i === index ? 1 : 0;
        // Holding still: no fade, straight to the new region.
        if (still) setStrength(r, r.target);
      });
      if (still) draw(performance.now());
    },
    dispose() {
      scene3d.stop();
      for (const geo of solids) geo.dispose();
      surface.dispose();
      for (const r of regions) {
        for (const geo of r.geos) geo.dispose();
        for (const m of r.materials) m.dispose();
      }
      renderer.dispose();
    },
  };
  began = performance.now();
  scene3d.resize();
  return scene3d;
}
