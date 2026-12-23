import * as THREE from "three";
import caradocEdges from "./caradocEdges.json";
import lawleyOutline from "./lawleyOutline.json";
import raglethEdgesRaw from "./raglethEdges.json";
import myndProfile from "./myndProfile.json";
import myndFinishes from "./myndFinishes.json";
import caradocFinishes from "./caradocFinishes.json";
import wrekinFinishes from "./wrekinFinishes.json";
import lawleyFinishes from "./lawleyFinishes.json";
import raglethFinishes from "./raglethFinishes.json";
import haughmondFinishes from "./haughmondFinishes.json";
import haughmondLegRows from "./haughmondLegRows.json";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import flowylineTips from "./flowylineTips.json";
import { FLOWYLINE_BASES, flowylineId, flowylineSizeIndex } from "../../config/flowyline";

// The four photographed tables, built as real 3D models. Everything is measured/fitted from the
// product photos; textures are wrapped from the photos themselves (see public/3d/<range>/).

export interface TableModel {
  group: THREE.Group;
  /** Rebuild for a new table length (cm). */
  setLength: (lengthCm: number) => void;
  /** Choose the leg (catalogue leg id). Unknown ids keep the range's default leg. */
  setLeg: (legId: string | null) => void;
  /** Apply a leg finish (catalogue leg-finish id) where the model supports it. */
  setLegFinish?: (finishId: string | null) => void;
  /** Choose the table-top edge profile (edge id) where the range offers more than one. */
  setEdge?: (edgeId: string | null) => void;
  /** Apply a top finish (catalogue top-colour id) where the model supports it. */
  setTopFinish?: (finishId: string | null) => void;
  home: { az: number; el: number };
  /** Camera distance (m) that frames the table at this length; the viewer's default is used when absent. */
  dist?: (lengthCm: number) => number;
  dispose: () => void;
}

const M = 0.01; // cm -> m
const BASE = `${import.meta.env.BASE_URL}3d`;

async function loadTex(url: string, mirrored = true): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (mirrored) t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
  return t;
}
function wood(map: THREE.Texture, roughness: number, env: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map, roughness, metalness: 0, envMapIntensity: env, side: THREE.DoubleSide });
}
function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
  });
}


/** A photo texture re-coloured in the shader: out = A * photo + B (linear), so the photo's real grain is kept
 *  while its average colour and grain strength are moved to a finish's. */
/** `mono` = 1 tints from the photo's brightness only (its own colour cast is dropped), 0 keeps its colour variation. */
interface Tint { A: THREE.Vector3; B: THREE.Vector3; mono: { value: number } }
function makeTint(): Tint { return { A: new THREE.Vector3(1, 1, 1), B: new THREE.Vector3(0, 0, 0), mono: { value: 0 } }; }
function tintable(mat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial, tint: Tint, key: string) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTintA = { value: tint.A };
    shader.uniforms.uTintB = { value: tint.B };
    shader.uniforms.uTintMono = tint.mono;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "uniform vec3 uTintA;\nuniform vec3 uTintB;\nuniform float uTintMono;\nvoid main() {")
      .replace("#include <map_fragment>", "vec4 sampledDiffuseColor = texture2D( map, vMapUv );\n\tsampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(dot(sampledDiffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), uTintMono);\n\tdiffuseColor.rgb = uTintA * sampledDiffuseColor.rgb + uTintB;")
      // a glow map (the Haughmond foot) is re-coloured the same way so it doesn't keep the old finish
      .replace("#include <emissivemap_fragment>", "#ifdef USE_EMISSIVEMAP\n\tvec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );\n\temissiveColor.rgb = mix(emissiveColor.rgb, vec3(dot(emissiveColor.rgb, vec3(0.2126, 0.7152, 0.0722))), uTintMono);\n\ttotalEmissiveRadiance *= uTintA * emissiveColor.rgb + uTintB;\n\t#endif");
  };
  mat.customProgramCacheKey = () => key;
}
/** Set a tint so the photo (average `photoMean`) averages `target`, with its grain scaled by `k`. */
function setTint(tint: Tint, target: number[], photoMean: number[], k: number) {
  tint.A.set(...(target.map((t, i) => (k * t) / photoMean[i]) as [number, number, number]));
  tint.B.set(...(target.map((t) => t * (1 - k)) as [number, number, number]));
}

// ---- helpers shared by the models ----
type Pt = [number, number];

/** Inward normals (mitred) for a closed outline. */
function mitreNormals(pts: Pt[]): { nrm: Pt[]; sgn: number } {
  const N = pts.length;
  let area = 0;
  for (let i = 0; i < N; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % N];
    area += x1 * y2 - x2 * y1;
  }
  const sgn = area > 0 ? 1 : -1;
  const nrm = pts.map((p, i): Pt => {
    const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
    const e1: Pt = [p[0] - a[0], p[1] - a[1]], e2: Pt = [b[0] - p[0], b[1] - p[1]];
    const l1 = Math.hypot(e1[0], e1[1]), l2 = Math.hypot(e2[0], e2[1]);
    const n1: Pt = [(-e1[1] / l1) * sgn, (e1[0] / l1) * sgn], n2: Pt = [(-e2[1] / l2) * sgn, (e2[0] / l2) * sgn];
    const k = 1 / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [(n1[0] + n2[0]) * k, (n1[1] + n2[1]) * k];
  });
  return { nrm, sgn };
}
function arcLengths(pts: Pt[]): number[] {
  const arc = [0];
  let s = 0;
  for (let i = 1; i <= pts.length; i++) {
    s += Math.hypot(pts[i % pts.length][0] - pts[i - 1][0], pts[i % pts.length][1] - pts[i - 1][1]);
    arc.push(s);
  }
  return arc;
}
function geo(pos: number[], uv: number[] | null, idx: number[] | null): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  if (idx) g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Square-section bar between two centre-line points, cut flat at heights lo / hi (a = upper end, b = lower end, cm). */
function boxBar(a: number[], b: number[], wide: number, thin: number, lo: number, hi: number, withUV = false): THREE.BufferGeometry {
  const A = new THREE.Vector3(a[0], a[1], a[2]), B = new THREE.Vector3(b[0], b[1], b[2]);
  const d = A.clone().sub(B).normalize();
  const hd = new THREE.Vector3(d.x, 0, d.z).normalize();
  const n1 = new THREE.Vector3(-hd.z, 0, hd.x), n2 = new THREE.Vector3().crossVectors(d, n1).normalize();
  const P: THREE.Vector3[] = [];
  [lo, hi].forEach((h) => {
    const base = B.clone().add(A.clone().sub(B).multiplyScalar((h - B.y) / (A.y - B.y)));
    [-1, 1].forEach((s1) =>
      [-1, 1].forEach((s2) => {
        const c = base.clone().addScaledVector(n1, (s1 * thin) / 2).addScaledVector(n2, (s2 * wide) / 2);
        c.addScaledVector(d, (h - c.y) / d.y);
        P.push(c);
      }),
    );
  });
  const q = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 2, 6, 4], [1, 5, 7, 3], [0, 4, 5, 1], [2, 3, 7, 6]];
  const pos: number[] = [], uv: number[] = [];
  q.forEach(([i, j, k, l]) =>
    [i, j, k, i, k, l].forEach((v) => {
      const p = P[v];
      pos.push(p.x * M, p.y * M, p.z * M);
      if (withUV) uv.push(p.clone().sub(B).dot(d) / 70, (p.clone().dot(n1) + p.clone().dot(n2)) / 20);
    }),
  );
  return geo(pos, withUV ? uv : null, null);
}

// =====================================================================================
// LEGS SHARED BETWEEN TABLES - any built leg the catalogue offers for a top can be shown on it
// =====================================================================================
// Steel triple-X base (fitted to the Caradoc photos). `topUnder` = height of the underside of the top (cm).
const txSteel = new THREE.MeshStandardMaterial({ color: 0x4c4640, roughness: 0.5, metalness: 0.3 });
const txPlate = new THREE.MeshStandardMaterial({ color: 0x2e2c2a, roughness: 0.55, metalness: 0.3 });
const txBolt = new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: 0.5, metalness: 0.7 });
function buildTripleX(topUnder: number): THREE.Group {
  const BAR = { w: 11.5, d: 10 }, MOUNT = { u: 19, v: 14, t: 0.8 }, BASEP = { len: 120, wid: 52, t: 1.2 };
  const BARS = [
    { top: -58, bot: -1, row: -1 },
    { top: -10.5, bot: 44.5, row: -1 },
    { top: 10.5, bot: -44.5, row: 1 },
    { top: 58, bot: 1, row: 1 },
  ];
  const g = new THREE.Group();
  const zb = BASEP.t + 0.4, zt = topUnder - MOUNT.t;
  const plate = new THREE.Mesh(new THREE.BoxGeometry(BASEP.len * M, BASEP.t * M, BASEP.wid * M), txPlate);
  plate.position.y = (0.4 + BASEP.t / 2) * M; plate.castShadow = plate.receiveShadow = true; g.add(plate);
  BARS.forEach((b) => {
    const dz = zt - zb, du = b.top - b.bot, len = Math.hypot(dz, du);
    const wh = BAR.w / (dz / len);
    const shape = new THREE.Shape();
    shape.moveTo(b.bot - wh / 2, zb); shape.lineTo(b.bot + wh / 2, zb);
    shape.lineTo(b.top + wh / 2, zt); shape.lineTo(b.top - wh / 2, zt); shape.closePath();
    const eg = new THREE.ExtrudeGeometry(shape, { depth: BAR.d, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 2, steps: 1 });
    eg.scale(M, M, M);
    const mesh = new THREE.Mesh(eg, txSteel);
    mesh.position.z = (b.row > 0 ? 0.05 : -BAR.d - 0.05) * M;
    mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
    const mp = new THREE.Mesh(new THREE.BoxGeometry(MOUNT.u * M, MOUNT.t * M, MOUNT.v * M), txSteel);
    const zc = b.row > 0 ? BAR.d / 2 + 0.05 : -BAR.d / 2 - 0.05;
    mp.position.set(b.top * M, (zt + MOUNT.t / 2) * M, zc * M); mp.castShadow = true; g.add(mp);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * M, 0.45 * M, 0.3 * M, 14), txBolt);
      bolt.position.set((b.top + sx * (MOUNT.u / 2 - 1.5)) * M, (zt + MOUNT.t + 0.1) * M, (zc + sz * (MOUNT.v / 2 - 1.5)) * M);
      g.add(bolt);
    });
  });
  return g;
}

// Steel star bases. Bold Spider = the Wrekin's base (standard / longer / longest leg by table length);
// Light Spider Slim = the Lawley's base (standard leg, longer arms from 240cm). Both fitted to their photos.
const starSteel = new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide, flatShading: true });
// Smooth-shaded steel for the Flowyline bases (organic shapes, not flat-faceted bars).
const flowSteel = new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide });
const starScrew = new THREE.MeshStandardMaterial({ color: 0x3a3836, roughness: 0.4, metalness: 0.7 });
function starPlate(g: THREE.Group, up: number[], hu: number, plateL: number, plateW: number, plateT: number, ang: number) {
  const pl = new THREE.Mesh(new THREE.BoxGeometry(plateL * M, plateT * M, plateW * M), starSteel);
  pl.position.set(up[0] * M, (hu + plateT / 2) * M, up[2] * M); pl.rotation.y = ang; pl.castShadow = true; g.add(pl);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sa, sb]) => {
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.5 * M, 0.5 * M, 0.3 * M, 14), starScrew);
    const la = sa * (plateL / 2 - 2.2), lb = sb * (plateW / 2 - 2.2);
    sc.position.set((up[0] + la * Math.cos(ang) + lb * Math.sin(ang)) * M, (hu - 0.1) * M, (up[2] - la * Math.sin(ang) + lb * Math.cos(ang)) * M);
    g.add(sc);
  });
}
function buildBoldSpider(L: number, topUnder: number): THREE.Group {
  const LEG = { w: 7, plateL: 22, plateW: 12, plateT: 0.6, rS: 28.7, hub: 33.9, rLShort: 51.9, rLLong: 72, rLXL: 92 };
  const g = new THREE.Group();
  const rL = L >= 260 ? LEG.rLXL : L >= 200 ? LEG.rLLong : LEG.rLShort;
  const hu = topUnder - LEG.plateT, k = (hu - LEG.hub) / LEG.hub;
  const feet: Pt[] = [[rL, 0], [-rL, 0], [0, LEG.rS], [0, -LEG.rS]];
  const plates: Pt[] = [[-rL * k, 0], [rL * k, 0], [0, -LEG.rS * k], [0, LEG.rS * k]];
  feet.forEach(([fx, fz], i) => {
    const [px, pz] = plates[i];
    const lo = [fx, 0, fz], up = [px, hu, pz], dx = px - fx, dz = pz - fz;
    const m = new THREE.Mesh(boxBar(up, lo, LEG.w, LEG.w, 0, hu), starSteel); m.castShadow = true; m.receiveShadow = true; g.add(m);
    starPlate(g, up, hu, LEG.plateL, LEG.plateW, LEG.plateT, Math.atan2(-dz, dx));
  });
  return g;
}
function buildSlimSpider(L: number, topUnder: number): THREE.Group {
  const LEG = { hub: 37.7, cLong: 1.81, cShort: 1.0, w: 4.6, plateL: 22, plateW: 12, plateT: 0.6 };
  const g = new THREE.Group();
  const hu = topUnder - LEG.plateT;
  const cLong = L >= 240 ? 2.33 : LEG.cLong;
  ([[1, 0, cLong], [-1, 0, cLong], [0, 1, LEG.cShort], [0, -1, LEG.cShort]] as number[][]).forEach(([dx, dz, c]) => {
    const up = [-dx * c * (hu - LEG.hub), hu, -dz * c * (hu - LEG.hub)], lo = [dx * c * LEG.hub, 0, dz * c * LEG.hub];
    const m = new THREE.Mesh(boxBar(up, lo, LEG.w, LEG.w, 0, hu), starSteel); m.castShadow = true; m.receiveShadow = true; g.add(m);
    starPlate(g, up, hu, dx ? LEG.plateL : LEG.plateW, dx ? LEG.plateW : LEG.plateL, LEG.plateT, 0);
  });
  return g;
}

// Steel U-frame (Steel U-Frame / Light U): two U legs, one each end, fitted to the product photos -
// camera solved from the photographed table's box, then floor/underside points back-projected.
// 60cm wide across, 8cm square tube, outer face 24cm in from the end, with a mounting plate and cross-bracket.
const uSteel = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.5, metalness: 0.3 });
function buildUFrame(L: number, topUnder: number): THREE.Group {
  const TUBE = 8, WIDTH = 60, INSET = 24, PLATE = { x: 14, z: 66, t: 0.6 }, BRACKET = { x: 8, z: 46, t: 0.6 };
  const g = new THREE.Group();
  const hp = topUnder - PLATE.t - BRACKET.t;          // post height up to the bracket
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material = uSteel) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx * M, sy * M, sz * M), mat);
    m.position.set(x * M, y * M, z * M); m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
  };
  [-1, 1].forEach((e) => {
    const x0 = e * (L / 2 - INSET - TUBE / 2), zp = WIDTH / 2 - TUBE / 2;
    box(TUBE, hp, TUBE, x0, hp / 2, zp); box(TUBE, hp, TUBE, x0, hp / 2, -zp);   // posts
    box(TUBE, TUBE, WIDTH, x0, TUBE / 2, 0);                                      // foot rail
    box(BRACKET.x, BRACKET.t, BRACKET.z, x0, topUnder - PLATE.t - BRACKET.t / 2, 0); // cross-bracket
    box(PLATE.x, PLATE.t, PLATE.z, x0, topUnder - PLATE.t / 2, 0);                // top mounting plate
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sa, sb]) => {
      const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.5 * M, 0.5 * M, 0.3 * M, 14), starScrew);
      sc.position.set((x0 + sa * (PLATE.x / 2 - 2)) * M, (topUnder - PLATE.t - 0.1) * M, sb * (PLATE.z / 2 - 3) * M); g.add(sc);
    });
  });
  return g;
}

// Steel finishes for the shared steel legs (spiders, end frames, U frame, X-bases). Matte black is the default; matte white
// and (for the triple-X base) aged bronze recolour the same materials. Any non-steel finish id restores the defaults.
const STEEL_FINISH_MATS: { mat: THREE.MeshStandardMaterial; black: number; white: number; bronze: number; metal: number }[] = [
  { mat: starSteel, black: 0x1b1a19, white: 0xdcd9d4, bronze: 0x1b1a19, metal: 0.35 },
  { mat: flowSteel, black: 0x1b1a19, white: 0xdcd9d4, bronze: 0x1b1a19, metal: 0.35 },
  { mat: starScrew, black: 0x3a3836, white: 0xb8b5b0, bronze: 0x3a3836, metal: 0.7 },
  { mat: uSteel, black: 0x151515, white: 0xdcd9d4, bronze: 0x151515, metal: 0.3 },
  { mat: txSteel, black: 0x232220, white: 0xdcd9d4, bronze: 0x4c4640, metal: 0.3 },
  { mat: txPlate, black: 0x1a1918, white: 0xd2cfca, bronze: 0x2e2c2a, metal: 0.3 },
  { mat: txBolt, black: 0x151515, white: 0xa8a5a0, bronze: 0x1b1a19, metal: 0.7 },
];
function applySteelFinish(id: string | null) {
  const key = id === "steel-black" ? "black" : id === "steel-white" ? "white" : "bronze";
  STEEL_FINISH_MATS.forEach((m) => { m.mat.color.set(m[key]); m.mat.metalness = key === "white" ? 0.05 : m.metal; m.mat.roughness = key === "white" ? 0.55 : m.mat.roughness; });
}

// Solid oak spider (Light Spider 140 / 180, fitted to the Ragleth photos) with its own wood-leg finish.
interface OakSpiderKit { mat: THREE.MeshStandardMaterial; setFinish: (id: string | null) => void; dispose: () => void }
async function loadOakSpider(): Promise<OakSpiderKit> {
  const tex = await loadTex(`${BASE}/ragleth/leg.jpg`);
  const mat = wood(tex, 0.88, 0.12);
  const tint = makeTint();
  tintable(mat, tint, "oakspider-tint");
  type RFin = { leg: number[]; lcv: number };
  return {
    mat,
    setFinish(id) {
      applySteelFinish(id);
      const f = (id && id.startsWith("wood-leg-") && (raglethFinishes.finishes as Record<string, RFin>)["mynd-" + id.slice("wood-leg-".length)]) || null;
      if (!f) { tint.A.set(1, 1, 1); tint.B.set(0, 0, 0); return; }
      const P = raglethFinishes.photo, { a, b } = raglethFinishes.light.leg;
      const k = Math.min(2, Math.max(0.3, f.lcv / P.legRefCv));
      setTint(tint, f.leg.map((v, i) => Math.max(0.004, (v - b[i]) / a[i])), P.leg, k);
    },
    dispose() { tex.dispose(); mat.dispose(); },
  };
}
const OAK_SPIDERS = ["light-spider-oak-140", "light-spider-oak-180"];
/** The bars are shallow (~28°), so their flat top ends reach well past the nominal length. Pull the leg in
 *  until the whole top end sits at least 3cm inside the end of the table. */
function oakSpiderReach(legId: string | null, L: number, topUnder: number): number {
  const BARW = 16;
  let r = legId === "light-spider-oak-180" ? 90 : legId === "light-spider-oak-140" ? 70 : L >= 240 ? 90 : 70;
  const reachOut = (x: number) => x + (BARW / 2) * (Math.hypot(2 * x, topUnder) / topUnder);
  while (r > 30 && reachOut(r) > L / 2 - 3) r -= 0.5;
  return r;
}
/** Light Spider (Steel): the catalogue's 140 / 180cm is the overall footprint, feet included (so a 140 frame on a 160cm
 *  top leaves ~10cm clear at each end). Same bars as the oak spider, scaled so the feet end at half that length. */
function steelSpiderReach(L: number, topUnder: number): number {
  const BARW = 16, half = L >= 260 ? 90 : 70;
  const reachOut = (x: number) => x + (BARW / 2) * (Math.hypot(2 * x, topUnder) / topUnder);
  let r = half;
  while (r > 20 && (reachOut(r) > half || reachOut(r) > L / 2 - 3)) r -= 0.25;
  return r;
}
function buildOakSpider(mat: THREE.MeshStandardMaterial, topUnder: number, rx: number): THREE.Group {
  const BAR = { wide: 16, thin: 6 }, RAIL = { w: 6, t: 1.5, cross: 62 }, rS = 27;
  const g = new THREE.Group();
  const hu = topUnder;
  ([[rx, 0], [-rx, 0], [0, rS], [0, -rS]] as Pt[]).forEach(([fx, fz]) => {
    const m = new THREE.Mesh(boxBar([-fx, hu, -fz], [fx, 0, fz], BAR.wide, BAR.thin, 0, hu, true), mat);
    m.castShadow = true; m.receiveShadow = true; g.add(m);
  });
  const long = new THREE.Mesh(new THREE.BoxGeometry(2 * rx * M, RAIL.t * M, RAIL.w * M), mat);
  long.position.set(0, (hu - RAIL.t / 2) * M, 0);
  const across = new THREE.Mesh(new THREE.BoxGeometry(RAIL.w * M, RAIL.t * M, RAIL.cross * M), mat);
  across.position.set(0, (hu - RAIL.t / 2) * M, 0);
  [long, across].forEach((r) => { r.castShadow = true; r.receiveShadow = true; g.add(r); });
  return g;
}
// ---- Catalogue end-frame legs (one at each end of the table), shaped from the catalogue photos ----
// Every frame is 78cm across (the supplier's 780mm mounting plate, 17cm deep) unless stated, stands under
// the top with the plate's outer edge ~20cm in from the end, and runs from the floor to the plate.
type FrameShape = "U" | "trapez" | "A" | "H" | "X" | "quattro" | "lightQuattro";
interface FrameSpec {
  shape: FrameShape;
  /** bar thickness seen from the end (cm) and bar depth along the table (cm) */
  t: number; d: number;
  oak?: boolean;
  /** outer width across the table at the floor / at the top (cm) */
  bot?: number; top?: number;
  /** height of the cross bar (A / H) as a fraction of the frame height */
  cross?: number;
}
const FRAMES: Record<string, FrameSpec> = {
  "ul-u": { shape: "U", t: 2, d: 10 },
  "ul-trapez": { shape: "trapez", t: 2, d: 10, bot: 95, top: 78 },
  "ul-x": { shape: "X", t: 2, d: 10 },
  "ul-3d-quattro": { shape: "quattro", t: 1, d: 10 },
  "light-x-steel": { shape: "X", t: 4, d: 10 },
  "light-quattro": { shape: "lightQuattro", t: 5, d: 8 },
  "light-trapez-steel": { shape: "trapez", t: 4, d: 10, bot: 95, top: 80 },
  "light-a-steel": { shape: "A", t: 4, d: 10, bot: 78, top: 52, cross: 0.27 },
  "bold-x-steel": { shape: "X", t: 10, d: 10 },
  "light-x-oak": { shape: "X", t: 4, d: 10, oak: true },
  "light-u-oak": { shape: "U", t: 4, d: 10, oak: true },
  "light-a-oak": { shape: "A", t: 4, d: 10, oak: true, bot: 78, top: 50, cross: 0.27 },
  "light-trapez-oak": { shape: "trapez", t: 6, d: 10, oak: true, bot: 95, top: 78 },
  "bold-x-oak": { shape: "X", t: 12, d: 12, oak: true, bot: 88 },
  "bold-a-oak": { shape: "A", t: 12, d: 12, oak: true, bot: 88, top: 52, cross: 0.3 },
  "bold-h-oak": { shape: "H", t: 12, d: 12, oak: true, bot: 88, top: 88, cross: 0.38 },
};
// Ultra Light 3D X and 3D Butterfly are built from their own photos (see build3dXFrame / buildButterflyFrame below).
const FRAME_IDS = [...Object.keys(FRAMES), "ul-3d-x", "ul-3d-butterfly"];
function frameBar(g: THREE.Group, mat: THREE.Material, x: number, a: Pt, b: Pt, t: number, d: number, H: number) {
  // a / b = [z, y] of the bar centre at its top and bottom (y is implied by H and the floor)
  const up = [x, H, a[0] + (a[0] === b[0] ? 0.001 : 0)], lo = [x, 0, b[0]];
  const m = new THREE.Mesh(boxBar(up, lo, t, d, 0, H, true), mat);
  m.castShadow = true; m.receiveShadow = true; g.add(m);
}
function boxAt(g: THREE.Group, mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx * M, sy * M, sz * M), mat);
  m.position.set(x * M, y * M, z * M); m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
}
/** A bar between two points anywhere in space (any section via boxBar is for floor-to-top bars only). */
function rodBetween(g: THREE.Group, mat: THREE.Material, a: number[], b: number[], r: number) {
  const A = new THREE.Vector3(a[0] * M, a[1] * M, a[2] * M), B = new THREE.Vector3(b[0] * M, b[1] * M, b[2] * M);
  const len = A.distanceTo(B);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r * M, r * M, len, 14), mat);
  m.position.copy(A.clone().add(B).multiplyScalar(0.5));
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  m.castShadow = true; m.receiveShadow = true; g.add(m);
}
// ---- Ultra Light 3D X and 3D Butterfly: fitted to the supplier photos (camera + silhouette fit) ----
/** A flat strip following a smooth centre line (points from the plate down to the floor), cut flat at both ends. */
function sweepStrip(g: THREE.Group, c: number[][], D: number, T: number) {
  const rings: THREE.Vector3[][] = [];
  c.forEach((p, i) => {
    const a = new THREE.Vector3(...(c[Math.max(0, i - 1)] as [number, number, number]));
    const b = new THREE.Vector3(...(c[Math.min(c.length - 1, i + 1)] as [number, number, number]));
    const d = b.sub(a).normalize();
    const w = new THREE.Vector3(1, 0, 0); w.sub(d.clone().multiplyScalar(w.dot(d))).normalize();
    const v = new THREE.Vector3().crossVectors(d, w);
    const ring: THREE.Vector3[] = [];
    ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pt[]).forEach(([su, sv]) => {
      const off = w.clone().multiplyScalar((su * D) / 2).add(v.clone().multiplyScalar((sv * T) / 2));
      ring.push(new THREE.Vector3(p[0], p[1], p[2]).add(off).sub(d.clone().multiplyScalar(off.y / d.y)));
    });
    rings.push(ring);
  });
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, cc: THREE.Vector3) => [a, b, cc].forEach((q) => pos.push(q.x * M, q.y * M, q.z * M));
  const quad = (a: THREE.Vector3, b: THREE.Vector3, cc: THREE.Vector3, d: THREE.Vector3) => { tri(a, b, cc); tri(a, cc, d); };
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < 4; k++) quad(rings[i][k], rings[i][(k + 1) % 4], rings[i + 1][(k + 1) % 4], rings[i + 1][k]);
  const r0 = rings[0], r1 = rings[rings.length - 1];
  quad(r0[0], r0[1], r0[2], r0[3]); quad(r1[3], r1[2], r1[1], r1[0]);
  const m = new THREE.Mesh(geo(pos, null, null), starSteel); m.castShadow = m.receiveShadow = true; g.add(m);
}
/** Triangular gusset plate: right angle at the plate, hypotenuse down along the bar. */
function gussetPlate(g: THREE.Group, x: number, z0: number, dir: number, leg: number, depth: number, y: number) {
  const A = [z0, y], B = [z0 + dir * leg, y], C = [z0 + dir * leg, y - leg];
  const pts = [A, B, C].flatMap(([z, yy]) => [[x - depth / 2, yy, z], [x + depth / 2, yy, z]]);
  const idx = [0, 2, 4, 1, 5, 3, 0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4, 4, 5, 1, 4, 1, 0];
  const pos: number[] = [];
  idx.forEach((i) => pos.push(pts[i][0] * M, pts[i][1] * M, pts[i][2] * M));
  const m = new THREE.Mesh(geo(pos, null, null), starSteel); m.castShadow = m.receiveShadow = true; g.add(m);
}
/** Square-tube bar between two points in space, cut flat at the lower and upper heights. */
function tubeBar(g: THREE.Group, a: number[], b: number[], w: number) {
  const A = a[1] >= b[1] ? [...a] : [...b], B = a[1] >= b[1] ? [...b] : [...a];
  if (A[2] === B[2]) A[2] += 0.001;
  const m = new THREE.Mesh(boxBar(A, B, w, w, B[1], A[1]), starSteel);
  m.castShadow = m.receiveShadow = true; g.add(m);
}
/** One end frame of the Ultra Light 3D X: each diagonal is a pair of flat strips 9.7 x 1.6cm that open out under the plate
 *  (the inner one is fixed through a triangular gusset) and close in steadily to one point on the floor. 89 x 17cm plate. */
function build3dXFrame(topUnder: number): THREE.Group {
  const g = new THREE.Group();
  const PL = { x: 17, z: 89, t: 0.8 }, D = 9.7, T = 1.6, Hu = topUnder - PL.t;
  const outer = { x: -7, z: 37.2 }, inner = { x: 2.5, z: 26.7 }, foot = { x: 3, z: 38.5 };
  [-1, 1].forEach((s) => {
    const o: number[][] = [], n: number[][] = [];
    for (let i = 0; i <= 28; i++) {
      const t = 1 - i / 28, y = Hu * t;
      const zo = -s * outer.z + s * (foot.z + outer.z) * (1 - t);
      o.push([outer.x + (foot.x - outer.x) * (1 - t), y, zo]);
      n.push([foot.x + (inner.x - foot.x) * t, y, zo + s * (outer.z - inner.z) * t]);
    }
    sweepStrip(g, o, D, T); sweepStrip(g, n, D, T);
    gussetPlate(g, inner.x, -s * inner.z + s * 1.2, s, 5, D, Hu);
  });
  boxAt(g, starSteel, PL.x, PL.t, PL.z, 0, topUnder - PL.t / 2, 0);
  return g;
}
/** One end frame of the Ultra Light 3D Butterfly (20x20mm tube, 74 x 13.6cm plate): a short hub under the plate, a Y of short arms,
 *  a long arm each side and, each side, two bars to a foot that leans out in front of the hub. Symmetric across the table. */
function buildButterflyFrame(topUnder: number): THREE.Group {
  const g = new THREE.Group();
  const PL = { x: 13.6, z: 74, t: 0.6 }, Hu = topUnder - PL.t, k = Hu / 71.9, T = 2, LEAN = 12;
  const hubLo = 50.8 * k, hubHi = 67.9 * k;
  boxAt(g, starSteel, 3.6, hubHi - hubLo, 1.9, 0, (hubLo + hubHi) / 2, -1);
  boxAt(g, starSteel, 3.6, hubHi - hubLo, 1.9, 0, (hubLo + hubHi) / 2, 1);
  [-1, 1].forEach((s) => {
    tubeBar(g, [0, hubHi, s * 0.5], [0, Hu, s * 8.1], T);
    tubeBar(g, [0, 58.8 * k, s * 2], [0, Hu, s * 28], T);
    tubeBar(g, [0, hubLo, s * 0.5], [-LEAN, 0.4, s * 45.2], T);
    tubeBar(g, [0, 61.4 * k, s * 7.2], [-LEAN, 0.4, s * 45.2], T);
    boxAt(g, starSteel, 4, 0.8, 4, -LEAN, 0.4, s * 45.2);
  });
  boxAt(g, starSteel, PL.x, PL.t, PL.z, 0, topUnder - PL.t / 2, 0);
  return g;
}
/** Place one of the two frames at each end of the table; the butterfly's feet lean away from the table's centre. */
function build3dEnds(L: number, topUnder: number, make: (topUnder: number) => THREE.Group): THREE.Group {
  const g = new THREE.Group();
  [-1, 1].forEach((e) => {
    const f = make(topUnder);
    f.position.x = e * (L / 2 - 28) * M;
    if (e > 0) f.rotation.y = Math.PI;
    g.add(f);
  });
  return g;
}
function buildEndFrame(sp: FrameSpec, L: number, topUnder: number, woodMat: THREE.Material): THREE.Group {
  const PL = { x: 17, z: 78, t: 0.6 }, INSET = 28;
  const g = new THREE.Group();
  const mat = sp.oak ? woodMat : starSteel;
  const H = topUnder - PL.t, { t, d } = sp;
  const bot = sp.bot ?? 78, top = sp.top ?? bot;
  const bar = (x: number, zTop: number, zBot: number, tt = t, dd = d) => frameBar(g, mat, x, [zTop, H], [zBot, 0], tt, dd, H);
  [-1, 1].forEach((e) => {
    const x0 = e * (L / 2 - INSET), ph = t / 2;
    const plate = (w = PL.z) => boxAt(g, starSteel, PL.x, PL.t, w, x0, topUnder - PL.t / 2, 0);
    switch (sp.shape) {
      case "U":
        bar(x0, bot / 2 - ph, bot / 2 - ph); bar(x0, -(bot / 2 - ph), -(bot / 2 - ph));
        boxAt(g, mat, d, t, bot, x0, t / 2, 0); plate(); break;
      case "trapez":
        bar(x0, top / 2 - ph, bot / 2 - ph); bar(x0, -(top / 2 - ph), -(bot / 2 - ph));
        boxAt(g, mat, d, t, bot, x0, t / 2, 0); plate(); break;
      case "A": case "H": {
        bar(x0, top / 2 - ph, bot / 2 - ph); bar(x0, -(top / 2 - ph), -(bot / 2 - ph));
        const f = sp.cross ?? 0.3, zc = (top / 2 - ph) * f + (bot / 2 - ph) * (1 - f) - 1;
        boxAt(g, mat, d * 0.8, t, 2 * zc, x0, f * H, 0); plate(); break;
      }
      case "X": {
        const ta = 15 * (bot / 78), tb = 30 * (bot / 78);
        bar(x0, -ta, tb); bar(x0 + 0.05, ta, -tb); plate(); break;
      }
      case "quattro":
        [-1, 1].forEach((s) => { bar(x0, s * 32.4, s * 35.5); bar(x0 + 0.05, s * 20.3, s * 35.5); });
        plate(); break;
      case "lightQuattro":
        bar(x0, 29.5, 36.5); bar(x0, -29.5, -36.5); plate(); break;
    }
  });
  return g;
}

// Bigfoot X (the catalogue's Bold Center X): one heavy 10x10 X standing on a base plate, with two top plates.
// Base plate 78x48 for tops to 180cm, 98x48 for 200-240cm (supplier sizes).
function buildBigfootX(L: number, topUnder: number): THREE.Group {
  const g = new THREE.Group();
  const span = L <= 190 ? 102 : 121, foot = L <= 190 ? 78 : 98;
  const MOUNT = { u: 19, v: 14, t: 0.8 }, BASEP = { wid: 48, t: 1.2 }, W = 10, Dp = 10;
  const zb = BASEP.t + 0.4, zt = topUnder - MOUNT.t, T = span / 2 - 10, B = foot / 2 - 17;
  boxAt(g, txPlate, foot, BASEP.t, BASEP.wid, 0, 0.4 + BASEP.t / 2, 0);
  ([{ top: -T, bot: B, row: -1 }, { top: T, bot: -B, row: 1 }] as { top: number; bot: number; row: number }[]).forEach((b) => {
    const dz = zt - zb, du = b.top - b.bot, len = Math.hypot(dz, du), wh = W / (dz / len);
    const shape = new THREE.Shape();
    shape.moveTo(b.bot - wh / 2, zb); shape.lineTo(b.bot + wh / 2, zb); shape.lineTo(b.top + wh / 2, zt); shape.lineTo(b.top - wh / 2, zt); shape.closePath();
    const eg = new THREE.ExtrudeGeometry(shape, { depth: Dp, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 2, steps: 1 });
    eg.scale(M, M, M);
    const mesh = new THREE.Mesh(eg, txSteel);
    mesh.position.z = (b.row > 0 ? 0.05 : -Dp - 0.05) * M; mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
    boxAt(g, txSteel, MOUNT.u, MOUNT.t, MOUNT.v, b.top, zt + MOUNT.t / 2, b.row > 0 ? Dp / 2 + 0.05 : -Dp / 2 - 0.05);
  });
  return g;
}

// Long-strut spiders (Rex Long): a centre strut with a splayed four-legged hub at each end. `foot` = overall
// length over the feet, `wide` = overall width over the feet (supplier sizes).
interface RexLongSpec { foot: number; wide: number; strut: "flat" | "tube" | "round"; r: number }
function rexLongSpec(id: string, L: number): RexLongSpec {
  if (id === "ul-spider-long") return { foot: 150, wide: 70, strut: "flat", r: 4 };
  if (id === "ul-3d-spider-long") return { foot: 190, wide: 90, strut: "tube", r: 3 };
  const sizes: [number, number][] = [[180, 146], [200, 172], [240, 196], [260, 212], [300, 246]];
  return { foot: (sizes.find(([top]) => L <= top) ?? sizes[4])[1], wide: 70, strut: "round", r: 3.2 };
}
function buildRexLong(id: string, L: number, topUnder: number): THREE.Group {
  const sp = rexLongSpec(id, L), g = new THREE.Group();
  const PL = { x: 17, z: 10, t: 0.6 }, hu = topUnder - PL.t, hn = 0.5 * hu;
  const foot = Math.min(sp.foot, L - 40), S = foot / 2 - 14, rod = id === "ul-3d-spider-long" ? 1.9 : id === "ul-spider-long" ? 2 : sp.r;
  boxAt(g, starSteel, 2 * S, sp.strut === "flat" ? 8 : sp.r * 2, sp.strut === "flat" ? 3 : sp.r * 2, 0, hn, 0);
  [-1, 1].forEach((e) => [-1, 1].forEach((z) => {
    const node = [e * S, hn, 0], plate = [e * (S + 6), hu, z * 22], feet = [e * (S + 14), 0.5, z * sp.wide / 2];
    if (id === "ul-spider-long") {
      // flat 10x2 legs
      const mk = (a: number[], b: number[]) => { const m = new THREE.Mesh(boxBar(a, b, 2, 8, Math.min(a[1], b[1]), Math.max(a[1], b[1])), starSteel); m.castShadow = true; g.add(m); };
      mk(plate, node.map((v, i) => (i === 2 ? v + 0.001 : v))); mk(node.map((v, i) => (i === 2 ? v + 0.001 : v)), feet);
    } else {
      rodBetween(g, starSteel, node, plate, rod); rodBetween(g, starSteel, node, feet, rod);
    }
    if (id !== "ul-spider-long") boxAt(g, starSteel, PL.x, PL.t, PL.z, plate[0], topUnder - PL.t / 2, plate[2]);
  }));
  // Ultra Light Spider Long fixes to the top with one rectangular plate stretched across the table at each end
  if (id === "ul-spider-long") [-1, 1].forEach((e) => boxAt(g, starSteel, PL.x, PL.t, 78, e * (S + 6), topUnder - PL.t / 2, 0));
  return g;
}

// Conference Adjust: height-adjustable frame - two U-shaped end legs joined by a rectangular top frame.
function buildConferenceFrame(L: number, topUnder: number): THREE.Group {
  const g = new THREE.Group(), T = 5, W = 76;
  const hf = topUnder - 5;
  [-1, 1].forEach((e) => {
    const x0 = e * (L / 2 - 36);
    [-1, 1].forEach((z) => boxAt(g, starSteel, T, hf, T, x0, hf / 2, z * (W / 2 - T / 2)));
    boxAt(g, starSteel, T, T, W, x0, T / 2, 0);
  });
  const x1 = L / 2 - 36;
  [-1, 1].forEach((z) => boxAt(g, starSteel, 2 * x1, 5, 5, 0, topUnder - 2.5, z * (W / 2 - T / 2)));
  boxAt(g, starSteel, 2 * x1, 4, 10, 0, topUnder - 2, 0);
  [-1, 1].forEach((e) => boxAt(g, starSteel, 8, 4, W, e * x1, topUnder - 2, 0));
  return g;
}


// ---- Round-table legs (central bases, for the Mynd) ----
const ROUND_LEGS = ["light-spider-compact-steel", "light-spider-slim-oak-compact", "bold-center-post"];
/** Compact 90x90 spider: four bars crossing through the centre under two crossing top rails. */
function buildCompactSpider(mat: THREE.Material, topUnder: number, oak: boolean, half = 45): THREE.Group {
  const g = new THREE.Group();
  // on a small top the frame is drawn narrower than 90cm; the timber thins a little with it so it doesn't look stubby
  const k = Math.sqrt(half / 45);
  const bar = oak ? { wide: 12 * k, thin: 6 * k } : { wide: 15 * k, thin: 5 * k }, rail = oak ? { w: 6 * k, t: 1.5 } : { w: 10 * k, t: 0.8 };
  const hu = topUnder - rail.t;
  // the frame is 2 x half over the feet: pull the bars in until the outer edge of each foot is that far from the centre
  let R = half;
  while (R > 15 && R + (bar.wide / 2) * (Math.hypot(2 * R, hu) / hu) > half) R -= 0.25;
  ([[R, 0], [-R, 0], [0, R], [0, -R]] as Pt[]).forEach(([fx, fz]) => {
    const m = new THREE.Mesh(boxBar([-fx, hu, -fz + (fz === 0 ? 0 : 0)], [fx, 0, fz], bar.wide, bar.thin, 0, hu, true), mat);
    m.castShadow = true; m.receiveShadow = true; g.add(m);
  });
  boxAt(g, mat, 2 * (R + 4), rail.t, rail.w, 0, hu + rail.t / 2, 0);
  boxAt(g, mat, rail.w, rail.t, 2 * (R + 4), 0, hu + rail.t / 2 + 0.02, 0);
  return g;
}
/** Bold Center Post: one 12x12 square post on a four-armed cross foot (76cm across), square top plate. */
function buildCenterPost(mat: THREE.Material, topUnder: number): THREE.Group {
  const g = new THREE.Group(), HUB = 15, PLATE = { s: 36, t: 0.8 };
  const hu = topUnder - PLATE.t;
  boxAt(g, mat, 12, hu - HUB + 2, 12, 0, HUB - 2 + (hu - HUB + 2) / 2, 0);
  boxAt(g, mat, PLATE.s, PLATE.t, PLATE.s, 0, topUnder - PLATE.t / 2, 0);
  const d = 38 / Math.SQRT2 - 2;
  ([[1, 1], [1, -1], [-1, 1], [-1, -1]] as Pt[]).forEach(([sx, sz]) => {
    const m = new THREE.Mesh(boxBar([sx * 4, HUB, sz * 4 + 0.001], [sx * d, 0, sz * d], 7, 3.5, 0, HUB, false), mat);
    m.castShadow = true; m.receiveShadow = true; g.add(m);
  });
  return g;
}
/** A leg another table also offers (triple-X or oak spider), or null when `id` is the table's own leg. */
// Flowyline bases: meshes built from the supplier's product renders (public/3d/flowyline/<id>.glb), cleaned to the base
// alone in a unit box (x, z in -0.5..0.5, y in 0..1). Each is scaled to the real size of the band the table falls in.
const FLOW_BASES = new Map(FLOWYLINE_BASES.map((b) => [flowylineId(b), b]));
const flowGeo = new Map<string, THREE.BufferGeometry>();
const flowLoading = new Map<string, Promise<void>>();
/** Load a leg's 3D asset before it is shown (only the Flowyline bases need one). */
const meshKey = (id: string) => (id.startsWith("flowyline-") ? id.slice("flowyline-".length) : id);
// Steel bases added from the supplier's photos (public/3d/flowyline/<id>.glb, same unit-box format). Their footprint is a share of the
// table, taken from the photos: span along the table as a fraction of the length (or diameter), and depth across it.
type PhotoBase = { span: number; round: boolean; depth: (w: number) => number };
const PHOTO_BASES: Record<string, PhotoBase> = {
  "offset-spider": { span: 0.72, round: false, depth: (w) => Math.min(90, w * 0.5) },
  "spider-flow": { span: 0.6, round: false, depth: (w) => Math.min(75, Math.max(55, w * 0.5)) },
  "round-flow": { span: 0.7, round: true, depth: (w) => w },
};
const PHOTO_BASE_IDS = Object.keys(PHOTO_BASES);
const isMeshLeg = (id: string | null | undefined): id is string => !!id && (FLOW_BASES.has(id) || id in PHOTO_BASES);
/**
 * A square steel tube (section s x s, square to its own axis) from a point under the top down to a point on the floor, both ends cut flat
 * (horizontal), as in the photos. Plan points are [x, z] in cm; returns the geometry and the slope of the tube above the floor.
 */
function slantTube(top: [number, number], foot: [number, number], H: number, s: number): { geo: THREE.BufferGeometry; slope: number } {
  const a = new THREE.Vector3(top[0] - foot[0], H, top[1] - foot[1]).normalize();
  const u = new THREE.Vector3(-a.z, 0, a.x).normalize();                 // horizontal, across the tube
  const w = new THREE.Vector3().crossVectors(a, u).normalize();           // across the tube, in its vertical plane
  const g = new THREE.BoxGeometry(1, 1, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const c = new THREE.Vector3().addScaledVector(u, p.getX(i) * s).addScaledVector(w, p.getZ(i) * s);
    const y = p.getY(i) > 0 ? H : 0, t = (y - c.y) / a.y;               // where this corner's edge meets the floor / the top
    p.setXYZ(i, (foot[0] + c.x + a.x * t) * M, y * M, (foot[1] + c.z + a.z * t) * M);
  }
  g.computeVertexNormals();
  return { geo: g, slope: Math.asin(a.y) };
}
type Tube = { top: [number, number]; foot: [number, number]; lip: number };   // plan points [x, z] in cm; lip = how far the top plate stands out past the cut end
/** Square tubes, each flat on the floor and ending in a flat plate flush with the underside of the top. */
function buildTubeBase(tubes: Tube[], topUnder: number, S: number): THREE.Group {
  const g = new THREE.Group(), PT = 0.8, H = topUnder - PT;
  tubes.forEach(({ top, foot, lip }) => {
    const { geo, slope } = slantTube(top, foot, H, S);
    const m = new THREE.Mesh(geo, flowSteel);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    const ang = Math.atan2(top[1] - foot[1], top[0] - foot[0]);
    // the flat cut across a leaning tube is longer than the tube is wide, so the plate is too
    const pl = new THREE.Mesh(new THREE.BoxGeometry((S / Math.sin(slope) + 2 * lip) * M, (PT + 0.1) * M, (S + 2 * lip) * M), flowSteel);
    pl.position.set(top[0] * M, (H + (PT + 0.1) / 2) * M, top[1] * M);
    pl.rotation.y = -ang;
    pl.castShadow = true;
    g.add(pl);
  });
  return g;
}
/**
 * Offset Spider for rectangular / oval tops. The layout is solved from the supplier's bare-base photo (a camera and the four tubes fitted to the
 * cut ends in the picture, see flowyline-dev/offsetfit): 80mm square tube; two long tubes lying almost in line with the table, crossing in an X,
 * one just in front and one just behind; two steep tubes crossing front to back between them; a short level tube joining the steep pair.
 * Measured for a 72cm underside and a 240cm top; the length follows the table, the depth and tube size stay.
 */
function buildOffsetSpider(L: number, topUnder: number): THREE.Group {
  const k = Math.min(1.1, Math.max(0.65, L / 240)), S = 8;
  const tube = (tx: number, tz: number, fx: number, fz: number, lip: number): Tube => ({ top: [tx * k, tz], foot: [fx * k, fz], lip });
  const g = buildTubeBase([
    tube(-76, 4.7, 71.5, 11.5, 0.4),     // long tube in front: top at the left end, foot out at the right
    tube(76, -4.7, -71.5, -11.5, 0.4),   // long tube behind: the same, turned half way round
    tube(-0.5, -30.2, -25.3, 27.2, 1.6), // steep tube: top behind the middle, foot out the front
    tube(0.5, 30.2, 25.3, -27.2, 1.6),   // steep tube: top in front of the middle, foot out the back
  ], topUnder, S);
  const link = new THREE.Mesh(new THREE.BoxGeometry(27 * k * M, S * M, S * M), flowSteel);
  link.position.set(0, topUnder * 0.47 * M, 0);
  link.castShadow = link.receiveShadow = true;
  g.add(link);
  return g;
}
// ---- Keeping a base in proportion to its top ----
// The model says what top the base is about to sit under (an outline: signed distance in cm from a point under the top to its edge, positive inside).
// Single bases are then held to a share of the top, and shrunk further if an arm tip would reach the edge.
type TopOutline = { dist: (x: number, z: number) => number; width: number; round: boolean };
let legTop: TopOutline | null = null;
export const setLegTop = (t: TopOutline | null) => { legTop = t; };
export const rectOutline = (L: number, W: number): TopOutline => ({ dist: (x, z) => Math.min(L / 2 - Math.abs(x), W / 2 - Math.abs(z)), width: W, round: false });
export const ellipseOutline = (L: number, W: number): TopOutline => ({
  dist: (x, z) => (1 - Math.hypot(x / (L / 2), z / (W / 2))) * Math.min(L, W) / 2, width: W, round: false });
export const circleOutline = (D: number): TopOutline => ({ dist: (x, z) => D / 2 - Math.hypot(x, z), width: D, round: true });
export const polyOutline = (pts: [number, number][], W: number): TopOutline => ({
  dist: (x, z) => {
    let inside = false, best = Infinity;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, zi] = pts[i], [xj, zj] = pts[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      const dx = xj - xi, dz = zj - zi, t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - (xi + t * dx), z - (zi + t * dz)));
    }
    return inside ? best : -best;
  }, width: W, round: false });
/**
 * Scale (<= 1) to apply to a single base of footprint w x d (cm, along x the table / across z) so it stays in proportion to the top
 * and its arm-tip flanges stay inside the edge. `tips` are the unit-box tip boxes [x0, x1, z0, z1].
 */
function fitToTop(w: number, d: number, L: number, tips: number[][]): number {
  if (!legTop) return 1;
  const { dist, width, round } = legTop;
  let s = round ? Math.min(1, (0.5 * L) / Math.max(w, d)) : Math.min(1, (0.45 * L) / w, (0.5 * width) / d);
  const PAD = 1.2, MARGIN = 4;
  const ok = (k: number) => tips.every(([x0, x1, z0, z1]) => {
    const cx = ((x0 + x1) / 2) * w * k, cz = ((z0 + z1) / 2) * d * k;
    const hx = Math.max(2.5, (x1 - x0) * w * k) / 2 + PAD, hz = Math.max(2.5, (z1 - z0) * d * k) / 2 + PAD;
    return [[-1, -1], [-1, 1], [1, -1], [1, 1]].every(([a, b]) => dist(cx + a * hx, cz + b * hz) >= MARGIN);
  });
  if (ok(s)) return s;
  let lo = 0.3, hi = s;
  for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
  return lo;
}
function buildPhotoLeg(id: string, L: number, topUnder: number): THREE.Group | null {
  if (id === "offset-spider") return buildOffsetSpider(L, topUnder);
  const geoM = flowGeo.get(id), pb = PHOTO_BASES[id];
  if (!geoM || !pb) return null;
  const tips = (flowylineTips as Record<string, number[][]>)[id] ?? [];
  let w = L * pb.span, d = pb.depth(w);
  const fit = fitToTop(w, d, L, tips); w *= fit; d *= fit;
  const EMBED = 0.8, PAD = 1.2, FT = 1.0;
  const g = new THREE.Group();
  const m = new THREE.Mesh(geoM, flowSteel);
  m.scale.set(w * M, (topUnder + EMBED) * M, d * M);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  // flat black flange on each arm tip, flush with the underside of the top (as on the other bases)
  tips.forEach(([x0, x1, z0, z1]) => {
    const fw = Math.max(2.5, (x1 - x0) * w) + 2 * PAD, fd = Math.max(2.5, (z1 - z0) * d) + 2 * PAD;
    const fl = new THREE.Mesh(new THREE.BoxGeometry(fw * M, FT * M, fd * M), flowSteel);
    fl.position.set(((x0 + x1) / 2) * w * M, (topUnder + FT / 2 - 0.02) * M, ((z0 + z1) / 2) * d * M);
    fl.castShadow = true;
    g.add(fl);
  });
  return g;
}
export function preloadLeg(id: string | null): Promise<void> {
  if (!id || !isMeshLeg(id) || id === "offset-spider" || flowGeo.has(id)) return Promise.resolve();
  let p = flowLoading.get(id);
  if (!p) {
    p = new GLTFLoader().loadAsync(`${BASE}/flowyline/${meshKey(id)}.glb`).then((gltf) => {
      gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !flowGeo.has(id)) flowGeo.set(id, m.geometry); });
    });
    flowLoading.set(id, p);
  }
  return p;
}
function buildFlowylineLeg(id: string, L: number, topUnder: number): THREE.Group | null {
  const geoM = flowGeo.get(id), base = FLOW_BASES.get(id);
  if (!geoM || !base) return null;
  let [w, d] = base.sizes[flowylineSizeIndex(base, L)][2].split("x").map((n) => Number(n) / 10); // mm -> cm
  // Cleo: the supplier render shows a broad ring, so the smallest size is shown no narrower than 33cm and the ring still grows with each
  // size band (55 / 65 / 75cm, spanning most of the width of the table), with the depth taken from the render (the 76mm in the price list reads as the top plate, not the leg).
  if (id === "flowyline-cleo") { w = [55, 65, 75][flowylineSizeIndex(base, L)]; d = 16; }
  // Round Tulipe: the Tulipe mesh with the proportions of the supplier render (width about 0.8 x the leg height, foot about 0.6 as deep as wide),
  // fixed to the top with the same flush arm-tip flanges as the rectangular Tulipe. The price list's footprint only sets the price.
  if (id === "flowyline-round-tulipe") { w = 0.8 * topUnder; d = 0.6 * w; }
  // Onda: the generated mesh reads slimmer than the supplier render at the listed 701 x 508mm, so it is widened 15% to match the render.
  if (id === "flowyline-onda") { w *= 1.15; d *= 1.15; }
  // Ramo: built from the spec drawings, wide along the table (V of two arms plus a centre arm set back), both ends identical.
  // Its drawn top span is 547mm (size A) / 684mm (size B) against the 457 / 572mm foot, and the three arm tops stand 297mm deep overall.
  const ramo = id === "flowyline-ramo";
  if (ramo) { const k = w / 45.7; w = 54.8 * k; d = 29.7 * k; }
  if (!base.pair && !ramo) { const k = fitToTop(w, d, L, (flowylineTips as Record<string, number[][]>)[meshKey(id)] ?? []); w *= k; d *= k; }
  const EMBED = 0.8; // the top of the base sits a little inside the table top so no gap shows
  const sx = base.pair && !ramo ? d : w, sz = base.pair && !ramo ? w : d;       // real footprint along / across the table (cm)
  const frame = (x: number, flip: boolean) => {
    const fg = new THREE.Group();
    const m = new THREE.Mesh(geoM, flowSteel);
    // end frames: wide face across the table, one at each end (same spot as the existing end frames); single bases: wide side along the table
    m.scale.set(sx * M, (topUnder + EMBED) * M, sz * M);
    m.castShadow = m.receiveShadow = true;
    fg.add(m);
    // As in the supplier renders: each arm ends in a flat black steel flange, slightly wider than the arm, sunk into the underside
    // of the top and flush with it (not a separate plate).
    const PAD = 1.2, FT = 1.0;
    const tips = ((flowylineTips as Record<string, number[][]>)[meshKey(id)] ?? []);
    tips.forEach(([x0, x1, z0, z1]) => {
      const fw = Math.max(2.5, (x1 - x0) * sx) + 2 * PAD, fd = Math.max(2.5, (z1 - z0) * sz) + 2 * PAD;
      const fl = new THREE.Mesh(new THREE.BoxGeometry(fw * M, FT * M, fd * M), flowSteel);
      fl.position.set(((x0 + x1) / 2) * sx * M, (topUnder + FT / 2 - 0.02) * M, ((z0 + z1) / 2) * sz * M);
      fl.castShadow = true;
      fg.add(fl);
    });
    fg.position.x = x * M;
    if (flip) fg.rotation.y = Math.PI;   // the far end is the same frame turned round, so both face outwards
    return fg;
  };
  const g = new THREE.Group();
  if (ramo) { const x = L / 2 - (w / 2 + 12); g.add(frame(-x, false), frame(x, false)); }
  else if (base.pair) {
    const x = L / 2 - 28;
    // The Cleo's curve faces the other way round to the other pairs (both frames turned 180 degrees about the vertical).
    const turn = id === "flowyline-cleo";
    // The Norah's two legs are identical copies, side by side as in the supplier render (not turned round to face outwards).
    const same = id === "flowyline-norah";
    g.add(frame(-x, turn), frame(x, same ? false : !turn));
  }
  else g.add(frame(0, false));
  return g;
}
function buildSharedLeg(id: string | null, L: number, topUnder: number, kit: OakSpiderKit): THREE.Group | null {
  if (id && FLOW_BASES.has(id)) return buildFlowylineLeg(id, L, topUnder);
  if (id && id in PHOTO_BASES) return buildPhotoLeg(id, L, topUnder);
  if (id === "bold-center-double-x") return buildTripleX(topUnder);
  if (id === "haughmond-metal-u" || id === "light-u-steel") return buildUFrame(L, topUnder);
  if (id === "bold-spider-steel") return buildBoldSpider(L, topUnder);
  if (id === "light-spider-slim-steel") return buildSlimSpider(L, topUnder);
  // Light Spider (Steel): the same frame as the oak Light Spider (same bars, rails and proportions), in black steel.
  if (id === "light-spider-steel") return buildOakSpider(starSteel, topUnder, steelSpiderReach(L, topUnder));
  if (id && OAK_SPIDERS.includes(id)) return buildOakSpider(kit.mat, topUnder, oakSpiderReach(id, L, topUnder));
  if (id === "ul-3d-x") return build3dEnds(L, topUnder, build3dXFrame);
  if (id === "ul-3d-butterfly") return build3dEnds(L, topUnder, buildButterflyFrame);
  if (id && FRAMES[id]) return buildEndFrame(FRAMES[id], L, topUnder, kit.mat);
  if (id === "light-spider-compact-steel") return buildCompactSpider(starSteel, topUnder, false);
  if (id === "light-spider-slim-oak-compact") return buildCompactSpider(kit.mat, topUnder, true);
  if (id === "bold-center-x") return buildBigfootX(L, topUnder);
  if (id === "ul-spider-long" || id === "ul-3d-spider-long" || id === "light-spider-round-bar-steel") return buildRexLong(id, L, topUnder);
  if (id === "conference-adjust") return buildConferenceFrame(L, topUnder);
  return null;
}

// =====================================================================================
// THE CARADOC - live-edge oak, steel triple-X base
// =====================================================================================
export async function createCaradoc(): Promise<TableModel> {
  const D = { width: 100, height: 75, topT: 4, photoL: 260 };
  const [tex, spider] = await Promise.all([loadTex(`${BASE}/caradoc/top.jpg`), loadOakSpider()]);
  const woodMat = wood(tex, 0.62, 0.5);
  // Finishes: the top, underside and sides all wear the same real photo grain, recoloured to the finish.
  const woodTint = makeTint();
  tintable(woodMat, woodTint, "caradoc-tint");

  const wave = (arr: number[], u: number) => {
    const half = ((arr.length - 1) * caradocEdges.step) / 2;
    const period = half * 4;
    let x = (((u + half) % period) + period) % period;
    if (x > half * 2) x = period - x;
    const f = x / caradocEdges.step, i = Math.min(arr.length - 2, Math.floor(f));
    return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
  };
  const R = 1.3;
  const profile = (): Pt[] => {
    const p: Pt[] = [[0.45, 0], [0.0, 0.55], [0.0, D.topT - R]];
    for (let a = 18; a <= 90; a += 18) { const r = (a * Math.PI) / 180; p.push([R * (1 - Math.cos(r)), D.topT - R + R * Math.sin(r)]); }
    return p;
  };
  function buildTop(L: number): THREE.Group {
    const pts: Pt[] = [];
    const n = Math.round(L / 1.5);
    for (let i = 0; i <= n; i++) { const u = -L / 2 + (L * i) / n; pts.push([u, -D.width / 2 + 0.8 + wave(caradocEdges.back, u)]); }
    for (let i = n; i >= 0; i--) { const u = -L / 2 + (L * i) / n; pts.push([u, D.width / 2 - 0.8 + wave(caradocEdges.front, u)]); }
    const N = pts.length, { nrm } = mitreNormals(pts), arc = arcLengths(pts), prof = profile();
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    prof.forEach(([inset, h]) => {
      for (let i = 0; i < N; i++) {
        const x = pts[i][0] + nrm[i][0] * inset, y = pts[i][1] + nrm[i][1] * inset;
        pos.push(x * M, h * M, y * M);
        if (h > D.topT - R - 0.01) uv.push(x / D.photoL + 0.5, y / D.width + 0.5);
        else uv.push(arc[i] / D.photoL, 0.5 + (h / D.topT) * 0.07);
      }
    });
    for (let k = 0; k < prof.length - 1; k++)
      for (let i = 0; i < N; i++) {
        const a = k * N + i, b = k * N + ((i + 1) % N), c = (k + 1) * N + i, d = (k + 1) * N + ((i + 1) % N);
        idx.push(a, c, b, b, c, d);
      }
    const cap = (ring: number, up: boolean) => {
      const contour: THREE.Vector2[] = [];
      for (let i = 0; i < N; i++) contour.push(new THREE.Vector2(pos[(ring * N + i) * 3], pos[(ring * N + i) * 3 + 2]));
      const tri = THREE.ShapeUtils.triangulateShape(contour, []);
      const cp: number[] = [], cu: number[] = [], ci: number[] = [];
      const h = prof[ring][1] * M;
      contour.forEach((c) => { cp.push(c.x, h, c.y); cu.push(c.x / M / D.photoL + 0.5, c.y / M / D.width + 0.5); });
      tri.forEach(([a, b, c]) => (up ? ci.push(a, c, b) : ci.push(a, b, c)));
      return geo(cp, cu, ci);
    };
    const g = new THREE.Group();
    [geo(pos, uv, idx), cap(prof.length - 1, true), cap(0, false)].forEach((gm) => {
      const m = new THREE.Mesh(gm, woodMat); m.castShadow = true; m.receiveShadow = true; g.add(m);
    });
    g.position.y = (D.height - D.topT) * M;
    return g;
  }

  const group = new THREE.Group();
  let top: THREE.Group | null = null, leg: THREE.Group | null = null, legId: string | null = "bold-center-double-x", curL = 260;
  const rebuildLeg = () => {
    if (leg) { group.remove(leg); disposeGroup(leg); }
    setLegTop(rectOutline(curL, D.width));
    leg = buildSharedLeg(legId, curL, D.height - D.topT, spider) ?? buildTripleX(D.height - D.topT); group.add(leg);
  };
  rebuildLeg();
  return {
    group,
    home: { az: -28, el: 11 },
    setLength(L) {
      curL = L; rebuildLeg();
      if (top) { group.remove(top); disposeGroup(top); }
      top = buildTop(L); group.add(top);
    },
    setLeg(id) { legId = id; rebuildLeg(); },
    setLegFinish(id) { spider.setFinish(id); },
    setTopFinish(id) {
      const f = (id && (caradocFinishes.finishes as Record<string, { lin: number[]; cv: number }>)[id]) || null;
      if (!f) { woodTint.A.set(1, 1, 1); woodTint.B.set(0, 0, 0); return; }
      const k = Math.min(2, Math.max(0.3, f.cv / caradocFinishes.photo.refCv));
      // undo the scene lighting's brightening/wash (measured across all 40 finishes) so the render reads as the real finish
      const { a, b } = caradocFinishes.light;
      setTint(woodTint, f.lin.map((v, i) => Math.max(0.004, (v - b[i]) / a[i])), caradocFinishes.photo.mean, k);
    },
    dispose() { disposeGroup(group); tex.dispose(); spider.dispose(); },
  };
}

// =====================================================================================
// THE LAWLEY - pebble-shaped oak top, steel spider leg
// =====================================================================================
export async function createLawley(): Promise<TableModel> {
  const D = { width: 100, height: 75, topT: 3.0 };
  const [tex, edgeTex, spider] = await Promise.all([loadTex(`${BASE}/lawley/top.jpg`, false), loadTex(`${BASE}/lawley/edge.jpg`, false), loadOakSpider()]);
  edgeTex.wrapS = THREE.MirroredRepeatWrapping;
  const topMat = wood(tex, 0.7, 0.4), edgeMat = wood(edgeTex, 0.75, 0.3);
  // Finishes: top, underside and edge keep their own real photo grain, recoloured to the finish.
  const topTint = makeTint(), edgeTint = makeTint();
  tintable(topMat, topTint, "lawley-tint"); tintable(edgeMat, edgeTint, "lawley-tint");
  const PROFILE: Pt[] = [[1.2, 0], [0.6, 0.95], [0, 1.9], [0, 2.85], [0.05, 2.97], [0.14, 3.0]];
  function buildTop(L: number, Wd: number): THREE.Group {
    const pts: Pt[] = lawleyOutline.u.map((u, i): Pt => [u * L, lawleyOutline.v[i] * Wd]);
    const N = pts.length, { nrm } = mitreNormals(pts), arc = arcLengths(pts);
    const plen = [0];
    for (let k = PROFILE.length - 2; k >= 0; k--) { const a = PROFILE[k + 1], b = PROFILE[k]; plen.push(plen[plen.length - 1] + Math.hypot(a[0] - b[0], a[1] - b[1])); }
    const total = plen[plen.length - 1];
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    PROFILE.forEach(([inset, h], k) => {
      const frac = plen[PROFILE.length - 1 - k] / total;
      for (let i = 0; i < N; i++) {
        pos.push((pts[i][0] + nrm[i][0] * inset) * M, h * M, (pts[i][1] + nrm[i][1] * inset) * M);
        uv.push(arc[i] / 16, 1 - frac);
      }
    });
    for (let k = 0; k < PROFILE.length - 1; k++)
      for (let i = 0; i < N; i++) {
        const a = k * N + i, b = k * N + ((i + 1) % N), c = (k + 1) * N + i, d = (k + 1) * N + ((i + 1) % N);
        idx.push(a, c, b, b, c, d);
      }
    const cap = (ring: number, up: boolean) => {
      const contour: THREE.Vector2[] = [];
      for (let i = 0; i < N; i++) contour.push(new THREE.Vector2(pos[(ring * N + i) * 3], pos[(ring * N + i) * 3 + 2]));
      const tri = THREE.ShapeUtils.triangulateShape(contour, []);
      const cp: number[] = [], cu: number[] = [], ci: number[] = [];
      const h = PROFILE[ring][1] * M;
      contour.forEach((c) => { cp.push(c.x, h, c.y); cu.push(c.x / M / L + 0.5, 0.5 - c.y / M / Wd); });
      tri.forEach(([a, b, c]) => (up ? ci.push(a, c, b) : ci.push(a, b, c)));
      return geo(cp, cu, ci);
    };
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geo(pos, uv, idx), edgeMat), new THREE.Mesh(cap(PROFILE.length - 1, true), topMat), new THREE.Mesh(cap(0, false), topMat));
    g.children.forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
    g.position.y = (D.height - D.topT) * M;
    return g;
  }
  const barrelMat = newBarrelMat();
  const group = new THREE.Group();
  let top: THREE.Group | null = null, leg: THREE.Group | null = null, legId: string | null = "light-spider-slim-steel";
  return {
    group,
    home: { az: -30, el: 13 },
    setLength(L) {
      if (leg) { group.remove(leg); disposeGroup(leg); }
      setLegTop(polyOutline(lawleyOutline.u.map((u, i): [number, number] => [u * L, lawleyOutline.v[i] * D.width]), D.width));
      leg = (legId === "shire-barrel" ? buildBarrelLeg(D.height - D.topT, barrelMat) : buildSharedLeg(legId, L, D.height - D.topT, spider)) ?? buildSlimSpider(L, D.height - D.topT); group.add(leg);
      if (top) { group.remove(top); disposeGroup(top); }
      top = buildTop(L, D.width); group.add(top);
    },
    setLeg(id) { legId = id; },
    setLegFinish(id) { spider.setFinish(id); applyBarrelFinish(barrelMat, leg, id); },
    setTopFinish(id) {
      const f = (id && (lawleyFinishes.finishes as Record<string, { lin: number[]; cv: number }>)[id]) || null;
      if (!f) { [topTint, edgeTint].forEach((t) => { t.A.set(1, 1, 1); t.B.set(0, 0, 0); }); return; }
      const P = lawleyFinishes.photo, { a, b } = lawleyFinishes.light;
      const k = Math.min(2, Math.max(0.3, f.cv / P.refCv));
      // undo the scene lighting's brightening/wash (measured across all 40 finishes) so the render reads as the real finish
      const top = f.lin.map((v, i) => Math.max(0.004, (v - b[i]) / a[i]));
      setTint(topTint, top, P.top, k);
      // the edge keeps its own darker look relative to the top
      setTint(edgeTint, top.map((v, i) => v * (P.edge[i] / P.top[i])), P.edge, k);
    },
    dispose() { disposeGroup(group); tex.dispose(); edgeTex.dispose(); spider.dispose(); barrelMat.dispose(); },
  };
}

// =====================================================================================
// THE SHIRE - solid oak oval, straight edge, open steel barrel leg (barrel to 240cm; every oval leg fits)
// =====================================================================================
/** Barrel (open) leg: an oval cone, base 100 x 55cm, tapering to 76 x 42 under the top, with an oval window straight through it. */
const BARREL = { a0: 50, b0: 27.5, a1: 38, b1: 21, p: 0.85, hole: { cy: 0.47, a: 25, b: 14.5, rot: 22 } };
const BARREL_KEY = "shire-barrel-hole";
function buildBarrelLeg(H: number, barrelMat: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const { a0, b0, a1, b1, p, hole: h } = BARREL;
  const halfLen = (y: number) => a1 + (a0 - a1) * Math.pow(1 - y / H, p);
  const halfDep = (y: number) => b1 + (b0 - b1) * Math.pow(1 - y / H, p);
  const NR = 48, NU = 160, pos: number[] = [], idx: number[] = [];
  for (let r = 0; r <= NR; r++) {
    const y = (H * r) / NR, a = halfLen(y), b = halfDep(y);
    for (let u = 0; u < NU; u++) { const th = (u / NU) * Math.PI * 2; pos.push(a * Math.cos(th) * M, y * M, b * Math.sin(th) * M); }
  }
  for (let r = 0; r < NR; r++) for (let u = 0; u < NU; u++) {
    const i0 = r * NU + u, i1 = r * NU + ((u + 1) % NU), j0 = (r + 1) * NU + u, j1 = (r + 1) * NU + ((u + 1) % NU);
    idx.push(i0, j0, i1, i1, j0, j1);
  }
  const geom = geo(pos, null, idx);
  geom.computeVertexNormals();
  // The window is cut by discarding the fragments whose (x, y) fall inside the oval, front and back.
  const hc = (h.rot * Math.PI) / 180, hy = h.cy * H;
  const mat = barrelMat.clone();
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("void main() {", "varying vec3 vLocal;\nvoid main() {").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLocal = position;");
    shader.fragmentShader = shader.fragmentShader.replace("void main() {", `varying vec3 vLocal;\nvoid main() {\n  { float dx = vLocal.x*100.0, dy = vLocal.y*100.0 - ${hy.toFixed(3)}; float c = ${Math.cos(hc).toFixed(5)}, s = ${Math.sin(hc).toFixed(5)};\n    float u = (dx*c + dy*s)/${h.a.toFixed(3)}, v = (-dx*s + dy*c)/${h.b.toFixed(3)}; if (u*u + v*v < 1.0) discard; }`);
  };
  mat.customProgramCacheKey = () => BARREL_KEY;
  const body = new THREE.Mesh(geom, mat); body.castShadow = true; g.add(body);
  // inside wall of the window
  const NW = 96, wp: number[] = [], wi: number[] = [];
  for (let i = 0; i <= NW; i++) {
    const th = (i / NW) * Math.PI * 2, lx = h.a * Math.cos(th), ly = h.b * Math.sin(th);
    const x = lx * Math.cos(hc) - ly * Math.sin(hc), y = hy + lx * Math.sin(hc) + ly * Math.cos(hc);
    const z = halfDep(y) * Math.sqrt(Math.max(0, 1 - (x / halfLen(y)) ** 2));
    wp.push(x * M, y * M, z * M, x * M, y * M, -z * M);
  }
  for (let i = 0; i < NW; i++) { const k = i * 2; wi.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  const wg = geo(wp, null, wi);
  wg.computeVertexNormals();
  g.add(new THREE.Mesh(wg, barrelMat));
  return g;
}

/** Black / white powder-coat for the barrel leg (the window body is a clone of the material, so recolour it too). */
function applyBarrelFinish(barrelMat: THREE.MeshStandardMaterial, leg: THREE.Group | null, id: string | null) {
  const white = id === "steel-white";
  barrelMat.color.set(white ? 0xe9e7e2 : 0x1c1c1e);
  barrelMat.roughness = white ? 0.6 : 0.72;
  leg?.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m && m !== barrelMat && m.customProgramCacheKey?.() === BARREL_KEY) { m.color.copy(barrelMat.color); m.roughness = barrelMat.roughness; } });
}
const newBarrelMat = () => new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.72, metalness: 0.05, side: THREE.DoubleSide });

export async function createShire(): Promise<TableModel> {
  const D = { height: 75, topT: 4 }; // the top is 100cm wide at 160-180cm, 110cm at 200-240cm, 120cm from 260cm
  // Calibration of the top photo for the shared finish tint (the same measurement the Mynd uses for its own photo).
  const PH = { top: [0.6756, 0.4981, 0.3474], topCv: 0.1322 };
  const MP = myndFinishes.photo;
  const [tex, edgeTex, spider] = await Promise.all([loadTex(`${BASE}/shire/top.jpg`, false), loadTex(`${BASE}/shire/edge.jpg`, false), loadOakSpider()]);
  edgeTex.wrapS = THREE.RepeatWrapping;
  const topMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
  const underMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, side: THREE.DoubleSide });
  const edgeMat = new THREE.MeshBasicMaterial({ map: edgeTex, side: THREE.DoubleSide });
  const topTint = makeTint(), edgeTint = makeTint();
  tintable(topMat, topTint, "shire-tint"); tintable(underMat, topTint, "shire-tint"); tintable(edgeMat, edgeTint, "shire-tint");
  const barrelMat = newBarrelMat();

  /** True ellipse. Straight edge = a plain square-edged slab. Swiss edge = a thin vertical lip, then the underside sweeps in
   *  to a smaller bottom face (same profile as the Mynd's Swiss edge: lip ~0.7cm, bottom inset ~3cm over the thickness).
   *  The photo's ellipse rim is slightly feathered, so the cap UVs map a little inside it. */
  let edge = "straight";
  function buildTop(L: number): THREE.Group {
    const g = new THREE.Group();
    const a = L / 200, b = (L > 240 ? 120 : L >= 200 ? 110 : 100) / 200, t = D.topT / 100, N = 220, INS = 0.94;
    const swiss = edge === "swiss", LIP = 0.007, INSET = 0.03;
    const ring = (y: number, k = 0) => Array.from({ length: N }, (_, i) => { const th = (i / N) * Math.PI * 2; return [(a - k) * Math.cos(th), y, (b - k) * Math.sin(th)]; });
    const cap = (y: number, up: boolean, mat: THREE.Material, k = 0) => {
      const pts = ring(y, k), pos: number[] = [0, y, 0], uv: number[] = [0.5, 0.5], idx: number[] = [];
      pts.forEach((p) => { pos.push(p[0], p[1], p[2]); uv.push(0.5 + (p[0] / (2 * a)) * INS, up ? 0.5 - (p[2] / (2 * b)) * INS : 0.5 + (p[2] / (2 * b)) * INS); });
      for (let i = 0; i < N; i++) { const i1 = 1 + i, i2 = 1 + ((i + 1) % N); if (up) idx.push(0, i2, i1); else idx.push(0, i1, i2); }
      const m = new THREE.Mesh(geo(pos, uv, idx), mat);
      m.castShadow = true; g.add(m);
    };
    // a band of edge between two rings (top ring first), UV along the outline
    const band = (top: number[][], bot: number[][]) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      let s = 0;
      for (let i = 0; i <= N; i++) {
        const p = top[i % N], q = bot[i % N];
        if (i > 0) { const pp = top[(i - 1) % N]; s += Math.hypot(p[0] - pp[0], p[2] - pp[2]); }
        pos.push(p[0], p[1], p[2], q[0], q[1], q[2]);
        uv.push(s / 1.9, 1, s / 1.9, 0);
      }
      for (let i = 0; i < N; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      g.add(new THREE.Mesh(geo(pos, uv, idx), edgeMat));
    };
    cap(t / 2, true, topMat);
    if (swiss) {
      band(ring(t / 2), ring(t / 2 - LIP));
      band(ring(t / 2 - LIP), ring(-t / 2, INSET));
      cap(-t / 2, false, underMat, INSET);
    } else {
      band(ring(t / 2), ring(-t / 2));
      cap(-t / 2, false, underMat);
    }
    g.position.y = (D.height - D.topT / 2) * M;
    return g;
  }

  const group = new THREE.Group();
  let top: THREE.Group | null = null, leg: THREE.Group | null = null, legId: string | null = "shire-barrel";
  return {
    group,
    home: { az: -24, el: 13 },
    setLength(L) {
      if (leg) { group.remove(leg); disposeGroup(leg); }
      const hu = D.height - D.topT;
      setLegTop(ellipseOutline(L, L > 240 ? 120 : L >= 200 ? 110 : 100));
      leg = (legId === "shire-barrel" ? buildBarrelLeg(hu, barrelMat) : buildSharedLeg(legId, L, hu, spider)) ?? buildBarrelLeg(hu, barrelMat);
      group.add(leg);
      if (top) { group.remove(top); disposeGroup(top); }
      top = buildTop(L); group.add(top);
    },
    setLeg(id) { legId = id; },
    setEdge(id) { edge = id === "swiss" ? "swiss" : "straight"; },
    setLegFinish(id) {
      spider.setFinish(id);
      applyBarrelFinish(barrelMat, leg, id);
    },
    setTopFinish(id) {
      const f = (id && (myndFinishes.finishes as Record<string, { lin: number[]; cv: number }>)[id]) || null;
      if (!f) { [topTint, edgeTint].forEach((t) => { t.A.set(1, 1, 1); t.B.set(0, 0, 0); }); return; }
      setTint(topTint, f.lin, PH.top, Math.min(2, Math.max(0.3, f.cv / PH.topCv)));
      // the edge keeps its own darker, end-grain look relative to the top
      setTint(edgeTint, f.lin.map((v, i) => v * (MP.edge[i] / MP.top[i])), MP.edge, Math.min(2, Math.max(0.3, f.cv / MP.topCv)));
    },
    dispose() { disposeGroup(group); tex.dispose(); edgeTex.dispose(); spider.dispose(); [topMat, underMat, edgeMat, barrelMat].forEach((m) => m.dispose()); },
  };
}

// =====================================================================================
// THE WREKIN - solid oak plank, steel star base (standard leg 160–220, longer leg 240–300)
// =====================================================================================
export async function createWrekin(): Promise<TableModel> {
  const D = { width: 91, height: 75, topT: 5.1 };
  const [tex, endTex, longTex, spider] = await Promise.all([loadTex(`${BASE}/wrekin/top.jpg`, false), loadTex(`${BASE}/wrekin/edge_end.jpg`), loadTex(`${BASE}/wrekin/edge_long.jpg`), loadOakSpider()]);
  const topMat = wood(tex, 0.72, 0.4), endMat = wood(endTex, 0.72, 0.3), longMat = wood(longTex, 0.72, 0.3);
  // Finishes: top, underside and the long/end edges keep their own real photo grain, recoloured to the finish.
  const topTint = makeTint(), longTint = makeTint(), endTint = makeTint();
  tintable(topMat, topTint, "wrekin-tint"); tintable(longMat, longTint, "wrekin-tint"); tintable(endMat, endTint, "wrekin-tint");
  const profile = (T: number): Pt[] => [[0.22, 0], [0, 0.22], [0, T - 0.5], [0.08, T - 0.2], [0.32, T]];
  // Swiss edge: a thin vertical lip, then the underside sweeps in to a smaller bottom face (the same profile as the Mynd's / Shire's).
  const SWISS_LIP = 0.7, SWISS_INSET = 3;
  const swissProfile = (T: number): Pt[] => [[SWISS_INSET, 0], [0, T - SWISS_LIP], [0, T - 0.5], [0.08, T - 0.2], [0.32, T]];
  let edge = "straight";
  function sideStrip(x0: number, z0: number, x1: number, z1: number, nx: number, nz: number, prof: Pt[], mat: THREE.Material, len: number, mitre = false): THREE.Mesh {
    const dx = x1 - x0, dz = z1 - z0, el = Math.hypot(dx, dz), tx = dx / el, tz = dz / el;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const plen = [0];
    for (let k = prof.length - 2; k >= 0; k--) plen.push(plen[plen.length - 1] + Math.hypot(prof[k + 1][0] - prof[k][0], prof[k + 1][1] - prof[k][1]));
    const total = plen[plen.length - 1], nseg = 2;
    prof.forEach(([ins, h], k) => {
      const frac = plen[prof.length - 1 - k] / total;
      for (let s = 0; s <= nseg; s++) {
        const t = s / nseg, a = mitre ? ins + (el - 2 * ins) * t : -ins + (el + 2 * ins) * t;
        pos.push((x0 + tx * a + nx * ins) * M, h * M, (z0 + tz * a + nz * ins) * M);
        uv.push(((a + ins) / 26) * (el / len), 1 - frac);
      }
    });
    for (let k = 0; k < prof.length - 1; k++) for (let s = 0; s < nseg; s++) {
      const a = k * (nseg + 1) + s, b = a + 1, c = (k + 1) * (nseg + 1) + s, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    return new THREE.Mesh(geo(pos, uv, idx), mat);
  }
  function buildTop(L: number, Wd: number): THREE.Group {
    const swiss = edge === "swiss";
    const T = D.topT, prof = swiss ? swissProfile(T) : profile(T), g = new THREE.Group(), hl = L / 2, hw = Wd / 2, ins = 0.32;
    const capGeo = (y: number, inset = ins) => {
      const pg = new THREE.PlaneGeometry((L - 2 * inset) * M, (Wd - 2 * inset) * M);
      pg.rotateX(-Math.PI / 2);
      const uv = pg.attributes.uv, p = pg.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / M / L + 0.5, 0.5 - p.getZ(i) / M / Wd);
      pg.translate(0, y * M, 0);
      return pg;
    };
    g.add(new THREE.Mesh(capGeo(T), topMat), new THREE.Mesh(capGeo(0, swiss ? SWISS_INSET : ins), topMat));
    g.add(sideStrip(-hl, hw, hl, hw, 0, -1, prof, longMat, L, swiss));
    g.add(sideStrip(hl, -hw, -hl, -hw, 0, 1, prof, longMat, L, swiss));
    g.add(sideStrip(hl, hw, hl, -hw, -1, 0, prof, endMat, Wd, swiss));
    g.add(sideStrip(-hl, -hw, -hl, hw, 1, 0, prof, endMat, Wd, swiss));
    g.children.forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
    g.position.y = (D.height - D.topT) * M;
    return g;
  }
  const group = new THREE.Group();
  let top: THREE.Group | null = null, leg: THREE.Group | null = null, legId: string | null = "bold-spider-steel";
  return {
    group,
    home: { az: -35, el: 14 },
    setLength(L) {
      if (leg) { group.remove(leg); disposeGroup(leg); }
      if (top) { group.remove(top); disposeGroup(top); }
      setLegTop(rectOutline(L, D.width));
      leg = buildSharedLeg(legId, L, D.height - D.topT, spider) ?? buildBoldSpider(L, D.height - D.topT); group.add(leg);
      top = buildTop(L, D.width); group.add(top);
    },
    setLeg(id) { legId = id; },
    setEdge(id) { edge = id === "swiss" ? "swiss" : "straight"; },
    setLegFinish(id) { spider.setFinish(id); },
    setTopFinish(id) {
      const f = (id && (wrekinFinishes.finishes as Record<string, { lin: number[]; cv: number }>)[id]) || null;
      if (!f) { [topTint, longTint, endTint].forEach((t) => { t.A.set(1, 1, 1); t.B.set(0, 0, 0); }); return; }
      const P = wrekinFinishes.photo, { a, b } = wrekinFinishes.light;
      const k = Math.min(2, Math.max(0.3, f.cv / P.refCv));
      // undo the scene lighting's brightening/wash (measured across all 40 finishes) so the render reads as the real finish
      const top = f.lin.map((v, i) => Math.max(0.004, (v - b[i]) / a[i]));
      setTint(topTint, top, P.top, k);
      // the edges keep their own darker, end-grain look relative to the top
      setTint(longTint, top.map((v, i) => v * (P.long[i] / P.top[i])), P.long, k);
      setTint(endTint, top.map((v, i) => v * (P.end[i] / P.top[i])), P.end, k);
    },
    dispose() { disposeGroup(group); tex.dispose(); endTex.dispose(); longTex.dispose(); spider.dispose(); },
  };
}

// =====================================================================================
// THE RAGLETH - live-edge oak, solid oak spider leg (Light Spider 140 / 180)
// =====================================================================================
export async function createRagleth(): Promise<TableModel> {
  const D = { width: 90, height: 75, topT: 6.5 };
  const [tex, longTex, endTex, spider] = await Promise.all([
    loadTex(`${BASE}/ragleth/top.jpg`, false), loadTex(`${BASE}/ragleth/edge_long.jpg`), loadTex(`${BASE}/ragleth/edge_end.jpg`), loadOakSpider(),
  ]);
  const topMat = wood(tex, 0.85, 0.25), longMat = wood(longTex, 0.85, 0.2), endMat = wood(endTex, 0.85, 0.2);
  // Finishes: the top (with underside and edges) is recoloured here; the wooden leg has its own finish (see loadOakSpider). Both keep their real photo grain.
  const topTint = makeTint(), longTint = makeTint(), endTint = makeTint();
  tintable(topMat, topTint, "ragleth-tint"); tintable(longMat, longTint, "ragleth-tint"); tintable(endMat, endTint, "ragleth-tint");
  type RFin = { top: number[]; tcv: number };
  const rFin = (id: string | null, prefix: string) => (id && id.startsWith(prefix) && (raglethFinishes.finishes as Record<string, RFin>)["mynd-" + id.slice(prefix.length)]) || null;
  const smooth = (a: number[]) => a.map((_, i) => (a[Math.max(0, i - 2)] + a[Math.max(0, i - 1)] + a[i] + a[Math.min(a.length - 1, i + 1)] + a[Math.min(a.length - 1, i + 2)]) / 5);
  const edges = { step: raglethEdgesRaw.step, left: smooth(raglethEdgesRaw.left), right: smooth(raglethEdgesRaw.right) };
  const wave = (arr: number[], s: number) => {
    const span = (arr.length - 1) * edges.step, period = span * 2;
    let x = ((s % period) + period) % period;
    if (x > span) x = period - x;
    const f = x / edges.step, i = Math.min(arr.length - 2, Math.floor(f));
    return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
  };
  const profile = (T: number): Pt[] => [[0.5, 0], [0, 0.9], [0, T - 1.6], [0.25, T - 1.05], [0.7, T - 0.45], [1.3, T]];
  function buildTop(L: number, W: number): THREE.Group {
    const T = D.topT, prof = profile(T);
    const pts: Pt[] = [], n = Math.round(L / 2);
    for (let i = 0; i <= n; i++) { const x = -L / 2 + (L * i) / n; pts.push([x, -W / 2 + wave(edges.right, x + L / 2)]); }
    for (let i = n; i >= 0; i--) { const x = -L / 2 + (L * i) / n; pts.push([x, W / 2 - wave(edges.left, x + L / 2)]); }
    const N = pts.length, { nrm } = mitreNormals(pts), arc = arcLengths(pts);
    const plen = [0];
    for (let k = prof.length - 2; k >= 0; k--) plen.push(plen[plen.length - 1] + Math.hypot(prof[k + 1][0] - prof[k][0], prof[k + 1][1] - prof[k][1]));
    const total = plen[plen.length - 1];
    const pos: number[] = [], uv: number[] = [], uvEnd: number[] = [];
    prof.forEach(([inset, h], k) => {
      const frac = plen[prof.length - 1 - k] / total;
      for (let i = 0; i < N; i++) {
        pos.push((pts[i][0] + nrm[i][0] * inset) * M, h * M, (pts[i][1] + nrm[i][1] * inset) * M);
        uv.push((pts[i][0] + L / 2) / 158, 1 - frac);
        uvEnd.push(arc[i] / 78, 1 - frac);
      }
    });
    const idxLong: number[] = [], idxEnd: number[] = [];
    for (let k = 0; k < prof.length - 1; k++)
      for (let i = 0; i < N; i++) {
        const a = k * N + i, b = k * N + ((i + 1) % N), c = (k + 1) * N + i, d = (k + 1) * N + ((i + 1) % N);
        ((i === n || i === 2 * n + 1) ? idxEnd : idxLong).push(a, c, b, b, c, d);
      }
    const cap = (ring: number, up: boolean) => {
      const cp: number[] = [], cu: number[] = [], ci: number[] = [], h = prof[ring][1] * M;
      for (let i = 0; i < N; i++) { const x = pos[(ring * N + i) * 3], z = pos[(ring * N + i) * 3 + 2]; cp.push(x, h, z); cu.push(x / M / L + 0.5, 0.5 - z / M / W); }
      for (let i = 0; i < n; i++) {
        const b0 = i, b1 = i + 1, f0 = 2 * n + 1 - i, f1 = 2 * n - i;
        if (up) ci.push(b0, f0, b1, b1, f0, f1); else ci.push(b0, b1, f0, b1, f1, f0);
      }
      return geo(cp, cu, ci);
    };
    const g = new THREE.Group();
    g.add(
      new THREE.Mesh(geo(pos, uv, idxLong), longMat), new THREE.Mesh(geo(pos, uvEnd, idxEnd), endMat),
      new THREE.Mesh(cap(prof.length - 1, true), topMat), new THREE.Mesh(cap(0, false), topMat),
    );
    g.children.forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
    g.position.y = (D.height - T) * M;
    return g;
  }
  const group = new THREE.Group();
  let top: THREE.Group | null = null, leg: THREE.Group | null = null;
  let curL = 200, legId: string | null = null;
  const rebuildLeg = () => {
    if (leg) { group.remove(leg); disposeGroup(leg); }
    setLegTop(rectOutline(curL, D.width));
    leg = buildSharedLeg(legId, curL, D.height - D.topT, spider) ?? buildOakSpider(spider.mat, D.height - D.topT, oakSpiderReach(legId, curL, D.height - D.topT));
    group.add(leg);
  };
  return {
    group,
    home: { az: -30, el: 13 },
    setLength(L) {
      curL = L;
      rebuildLeg();
      if (top) { group.remove(top); disposeGroup(top); }
      top = buildTop(L, D.width); group.add(top);
    },
    setLeg(id) { legId = id; if (leg) rebuildLeg(); },
    setTopFinish(id) {
      const f = rFin(id, "mynd-");
      if (!f) { [topTint, longTint, endTint].forEach((t) => { t.A.set(1, 1, 1); t.B.set(0, 0, 0); }); return; }
      const P = raglethFinishes.photo, { a, b } = raglethFinishes.light.top;
      const k = Math.min(2, Math.max(0.3, f.tcv / P.topRefCv));
      const top = f.top.map((v, i) => Math.max(0.004, (v - b[i]) / a[i]));
      setTint(topTint, top, P.top, k);
      setTint(longTint, top.map((v, i) => v * (P.long[i] / P.top[i])), P.long, k);
      setTint(endTint, top.map((v, i) => v * (P.end[i] / P.top[i])), P.end, k);
    },
    setLegFinish(id) { spider.setFinish(id); },
    dispose() { disposeGroup(group); tex.dispose(); longTex.dispose(); endTex.dispose(); spider.dispose(); },
  };
}

// =====================================================================================
// THE MYND - round oak top on a black Tulip pedestal
// =====================================================================================
export async function createMynd(env: THREE.Texture | null): Promise<TableModel> {
  const WHITE = { color: 0xdcd9d4, rough: 0.5, env: 0.15 };
  const TABLE_H = 0.75, TOP_T = 0.037;
  const [tex, edgeTex, spiderKit] = await Promise.all([loadTex(`${BASE}/mynd/top.jpg`, false), loadTex(`${BASE}/mynd/edge.jpg`, false), loadOakSpider()]);
  edgeTex.wrapS = THREE.RepeatWrapping;
  const group = new THREE.Group();

  // pedestal: lathe of the radius profile fitted to the photo's silhouette
  const pedTop = TABLE_H - TOP_T;
  const pts = myndProfile.h.map((h, i) => new THREE.Vector2(myndProfile.r[i] / 100, Math.min(h / 100, pedTop)));
  pts.unshift(new THREE.Vector2(0, 0));
  const pedMat = new THREE.MeshStandardMaterial({ color: 0x070707, roughness: 0.5, metalness: 0, side: THREE.DoubleSide });
  if (env) { pedMat.envMap = env; pedMat.envMapIntensity = 0.1; } // soft reflections off the black powder-coat
  const pedestal = new THREE.Mesh(new THREE.LatheGeometry(pts, 160), pedMat);
  pedestal.castShadow = true;
  const cap = new THREE.Mesh(new THREE.CircleGeometry(pts[pts.length - 1].x, 64), pedMat);
  cap.rotation.x = -Math.PI / 2;
  cap.position.y = pedTop;
  group.add(pedestal, cap);

  const topMat = new THREE.MeshBasicMaterial({ map: tex });
  const underMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0 });
  if (env) { underMat.envMap = env; underMat.envMapIntensity = 0.2; }
  const edgeMat = new THREE.MeshBasicMaterial({ map: edgeTex });
  // Finishes: the top, underside and edge keep their own real photo grain, recoloured to the finish's swatch.
  const topTint = makeTint(), edgeTint = makeTint();
  tintable(topMat, topTint, "mynd-tint");
  tintable(underMat, topTint, "mynd-tint");
  tintable(edgeMat, edgeTint, "mynd-tint");
  const PH = myndFinishes.photo;

  // soft contact shadow under the pedestal
  const c2 = document.createElement("canvas");
  c2.width = c2.height = 256;
  const g2 = c2.getContext("2d")!;
  const grad = g2.createRadialGradient(128, 128, 20, 128, 128, 128);
  grad.addColorStop(0, "rgba(0,0,0,.20)"); grad.addColorStop(0.55, "rgba(0,0,0,.10)"); grad.addColorStop(1, "rgba(0,0,0,0)");
  g2.fillStyle = grad; g2.fillRect(0, 0, 256, 256);
  const blobTex = new THREE.CanvasTexture(c2);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.001;
  group.add(blob);

  // Other round-table legs replace the Tulip when chosen. Steel ones take the black / white powder-coat; oak takes the wood leg finish.
  const steelFlat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.5, metalness: 0.3, flatShading: true, side: THREE.DoubleSide });
  let legGroup: THREE.Group | null = null, legId: string | null = null;
  const rebuildLeg = () => {
    if (legGroup) { group.remove(legGroup); disposeGroup(legGroup); legGroup = null; }
    const other = !!legId && (ROUND_LEGS.includes(legId) || isMeshLeg(legId));
    pedestal.visible = cap.visible = !other;
    if (!other) return;
    const hu = TABLE_H * 100 - TOP_T * 100;
    setLegTop(circleOutline(diameter));
    legGroup = legId && FLOW_BASES.has(legId) ? buildFlowylineLeg(legId, diameter, hu) ?? new THREE.Group()
      : legId && legId in PHOTO_BASES ? buildPhotoLeg(legId, diameter, hu) ?? new THREE.Group()
      : legId === "light-spider-compact-steel" ? buildCompactSpider(steelFlat, hu, false)
      : legId === "light-spider-slim-oak-compact" ? buildCompactSpider(spiderKit.mat, hu, true, Math.min(45, 0.3 * diameter))
      : buildCenterPost(steelFlat, hu);
    group.add(legGroup);
  };

  // Top: straight edge = one plain disc; Swiss edge = same disc with a thin vertical lip, then the underside sweeps away
  // in to a smaller bottom face (traced from the product photo: lip ~0.7cm, bottom inset ~3cm over the 3.7cm thickness).
  let top: THREE.Object3D | null = null, diameter = 100, edge = "straight";
  const flipV = (g: THREE.BufferGeometry, groupIdx: number, scale = 1) => {
    const uvA = g.attributes.uv, grp = g.groups[groupIdx];
    const seen = new Set<number>();
    for (let k = grp.start; k < grp.start + grp.count; k++) {
      const vi = g.index!.getX(k);
      if (seen.has(vi)) continue;
      seen.add(vi);
      uvA.setXY(vi, 0.5 + (uvA.getX(vi) - 0.5) * scale, 0.5 + (0.5 - uvA.getY(vi)) * scale);
    }
  };
  const rebuildTop = () => {
    if (top) { group.remove(top); disposeGroup(top); top = null; }
    const r = diameter / 200;
    if (edge === "swiss") {
      const LIP = 0.007, INSET = 0.03, rb = r - INSET;
      const lip = new THREE.Mesh(new THREE.CylinderGeometry(r, r, LIP, 200), [edgeMat, topMat, edgeMat]);
      lip.position.y = TOP_T / 2 - LIP / 2;
      const bevel = new THREE.Mesh(new THREE.CylinderGeometry(r, rb, TOP_T - LIP, 200), [edgeMat, edgeMat, underMat]);
      bevel.position.y = -TOP_T / 2 + (TOP_T - LIP) / 2;
      flipV(bevel.geometry, 2, rb / r);
      lip.castShadow = bevel.castShadow = true;
      const g = new THREE.Group();
      g.add(lip, bevel);
      top = g;
    } else {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, TOP_T, 200), [edgeMat, topMat, underMat]);
      flipV(m.geometry, 2);
      m.castShadow = true;
      top = m;
    }
    top.position.y = TABLE_H - TOP_T / 2;
    group.add(top);
  };
  return {
    group,
    home: { az: 0, el: 16 },
    dist: (L) => 4.1 + Math.max(0, L - 120) * 0.025, // fixed up to Ø120 so a bigger diameter looks bigger; eased out beyond so Ø160 still fits
    setLength(L) { diameter = L; rebuildTop(); if (isMeshLeg(legId)) rebuildLeg(); },
    setEdge(id) { edge = id === "swiss" ? "swiss" : "straight"; rebuildTop(); },
    setLeg(id) { legId = id; rebuildLeg(); },
    setTopFinish(id) {
      const f = (id && (myndFinishes.finishes as Record<string, { lin: number[]; cv: number }>)[id]) || null;
      if (!f) { topTint.A.set(1, 1, 1); topTint.B.set(0, 0, 0); edgeTint.A.set(1, 1, 1); edgeTint.B.set(0, 0, 0); return; }
      const k = Math.min(2, Math.max(0.3, f.cv / PH.topCv));
      setTint(topTint, f.lin, PH.top, k);
      // the edge keeps its own darker, end-grain look relative to the top
      setTint(edgeTint, f.lin.map((v, i) => v * (PH.edge[i] / PH.top[i])), PH.edge, k);
    },
    setLegFinish(id) {
      // The Tulip and the other steel bases come in black and white powder-coat; the oak frame has its own wood finish
      spiderKit.setFinish(id);
      const white = id === "steel-white";
      steelFlat.color.set(white ? WHITE.color : 0x151515);
      if (id === "steel-white") { pedMat.color.set(WHITE.color); pedMat.roughness = WHITE.rough; if (env) pedMat.envMapIntensity = WHITE.env; }
      else { pedMat.color.set(0x070707); pedMat.roughness = 0.5; if (env) pedMat.envMapIntensity = 0.1; }
    },
    dispose() {
      disposeGroup(group);
      tex.dispose(); edgeTex.dispose(); blobTex.dispose();
      [pedMat, topMat, underMat, edgeMat, steelFlat].forEach((m) => m.dispose());
      spiderKit.dispose();
    },
  };
}

// =====================================================================================
// THE HAUGHMOND - thick reclaimed-oak slab on wooden trestle legs
// =====================================================================================
export async function createHaughmond(): Promise<TableModel> {
  const D = { width: 90, height: 75, topT: 7.6 };
  const LEG = { inset: 25.5, footX: 21.7, footZ: 74.4, bearerX: 17.5, bearerZ: 58.5, bearerH: 6 };
  // Column profile read off the close-up of the leg: [height above the floor (cm), width across the table (cm)]
  const COL: Pt[] = [
    [12, 33], [16, 33], [16, 28], [21, 28], [21, 24.6], [25.5, 24.6], [25.5, 28.7], [30.5, 28.7],
    [30.5, 31], [31.5, 35.5], [33.5, 38.6], [35.5, 36], [37, 32], [37, 29.5], [44, 29.5], [44.6, 28.8],
    [47, 25], [50, 22.4], [53, 22.8], [56, 26], [58.8, 29.7], [61.4, 30.5]];
  const legRows = haughmondLegRows as number[][];

  const [spider, tex, longTex, endTex, legTex, closeTex, footTex] = await Promise.all([
    loadOakSpider(), loadTex(`${BASE}/haughmond/top.jpg`, false), loadTex(`${BASE}/haughmond/edge_long.jpg`, false), loadTex(`${BASE}/haughmond/edge_end.jpg`, false),
    loadTex(`${BASE}/haughmond/leg.jpg`, false), loadTex(`${BASE}/haughmond/legclose.jpg`, false), loadTex(`${BASE}/haughmond/foot.jpg`, false),
  ]);
  [tex, longTex, endTex, legTex].forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
  footTex.wrapS = footTex.wrapT = THREE.MirroredRepeatWrapping;
  const mk = (map: THREE.Texture, rough = 0.85) => wood(map, rough, 0.2);
  const topMat = mk(tex), longMat = mk(longTex), endMat = mk(endTex), legMat = mk(legTex, 0.8);
  // the column wears the close-up photo of the leg, warped onto its profile so the edges line up exactly
  const colMat = new THREE.MeshBasicMaterial({ map: closeTex, side: THREE.DoubleSide });
  const footMat = mk(footTex, 0.8);
  footMat.emissive = new THREE.Color(0xffffff); footMat.emissiveMap = footTex; footMat.emissiveIntensity = 0.25;
  // Finishes: top, underside and edges are one finish; the trestle (column, foot, bearer) is another. Each keeps its own real photo grain.
  const topTint = makeTint(), longTint = makeTint(), endTint = makeTint(), colTint = makeTint(), footTint = makeTint(), bearerTint = makeTint();
  tintable(topMat, topTint, "haughmond-tint"); tintable(longMat, longTint, "haughmond-tint"); tintable(endMat, endTint, "haughmond-tint");
  tintable(colMat, colTint, "haughmond-tint"); tintable(footMat, footTint, "haughmond-tint"); tintable(legMat, bearerTint, "haughmond-tint");
  const resetTop = () => { [topTint, longTint, endTint].forEach((t) => { t.A.set(0.88, 0.88, 0.88); t.B.set(0, 0, 0); }); };
  resetTop();
  type HFin = { top: number[]; tcv: number; leg: number[]; lcv: number; foot: number[] };
  const hFin = (id: string | null, prefix: string) => (id && id.startsWith(prefix) && (haughmondFinishes.finishes as Record<string, HFin>)["mynd-" + id.slice(prefix.length)]) || null;
  const unlight = (v: number[], { a, b }: { a: number[]; b: number[] }) => v.map((x, i) => Math.max(0.004, (x - b[i]) / a[i]));

  function buildTop(L: number): THREE.Mesh {
    const T = D.topT, W = D.width;
    const g = new THREE.BoxGeometry(L * M, T * M, W * M);
    const uv = g.attributes.uv;
    // BoxGeometry face order: +x, -x, +y, -y, +z, -z - scale the long-side photos along the length
    for (let gi = 4; gi <= 5; gi++) {
      const grp = g.groups[gi];
      for (let k = grp.start; k < grp.start + grp.count; k++) { const vi = g.index!.getX(k); uv.setX(vi, uv.getX(vi) * (L / 184.5)); }
    }
    uv.needsUpdate = true;
    const m = new THREE.Mesh(g, [endMat, endMat, topMat, topMat, longMat, longMat]);
    m.castShadow = true; m.receiveShadow = true;
    m.position.y = (D.height - T / 2) * M;
    return m;
  }

  function column(): THREE.Mesh {
    const THICK = 0.87, N = 32, EXP = 5, R0 = 12, R1 = 188, H1 = 61.4, H0 = 12, WS = 0.6;
    const COLs: Pt[] = COL.filter(([h]) => h >= 13.4).map(([h, w]): Pt => [h, w * WS]);
    if (COL[0][0] < 13.4) COLs.unshift([13.4, 33 * WS]);
    const dense: Pt[] = [COLs[0]];
    for (let k = 1; k < COLs.length; k++) {
      const [ha, wa] = COLs[k - 1], [hb, wb] = COLs[k];
      if (Math.abs(hb - ha) < 1e-6) { dense.push([hb, wb]); continue; }
      const n = Math.max(1, Math.round(Math.abs(hb - ha) / 0.6));
      for (let i = 1; i <= n; i++) dense.push([ha + ((hb - ha) * i) / n, wa + ((wb - wa) * i) / n]);
    }
    const rowAt = (h: number) => Math.min(R1, Math.max(R0, R0 + ((H1 - h) / (H1 - H0)) * (R1 - R0)));
    const rowInfo = (row: number): Pt => { const [a, b] = legRows[Math.min(299, Math.max(0, Math.round(row)))]; return [(a + b) / 2, b - a]; };
    const ring = (w: number, t: number): Pt[] => Array.from({ length: N }, (_, i): Pt => {
      const a = (i / N) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      return [Math.sign(c) * Math.pow(Math.abs(c), 2 / EXP) * w / 2, Math.sign(sn) * Math.pow(Math.abs(sn), 2 / EXP) * t / 2];
    });
    const uvOf = (h: number, z: number, x: number, w: number): Pt => {
      const t = w * THICK, row = rowAt(h), [cxp, pw] = rowInfo(row);
      const coord = Math.abs(x) / (t / 2) > Math.abs(z) / (w / 2) ? x / (t / 2) : z / (w / 2); // side faces reuse the photo too
      return [(cxp + (coord * 0.9 * pw) / 2) / 300, 1 - row / 300];
    };
    const parts: THREE.BufferGeometry[] = [];
    const runs: Pt[][] = [];
    let cur: Pt[] = [dense[0]];
    for (let k = 1; k < dense.length; k++) {
      if (Math.abs(dense[k][0] - dense[k - 1][0]) < 1e-6) { runs.push(cur); cur = [dense[k]]; } else cur.push(dense[k]);
    }
    runs.push(cur);
    const mkRun = (run: Pt[]) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      run.forEach(([h, w]) => ring(w, w * THICK).forEach(([z, x]) => { pos.push(x * M, h * M, z * M); uv.push(...uvOf(h, z, x, w)); }));
      for (let k = 0; k < run.length - 1; k++)
        for (let i = 0; i < N; i++) {
          const a = k * N + i, b = k * N + ((i + 1) % N), c = (k + 1) * N + i, d = (k + 1) * N + ((i + 1) % N);
          idx.push(a, c, b, b, c, d);
        }
      return geo(pos, uv, idx).toNonIndexed();
    };
    runs.forEach((r) => { if (r.length > 1) parts.push(mkRun(r)); });
    const flat = (h: number, wA: number, wB: number, up: boolean) => {
      const A = ring(wA, wA * THICK), B = ring(wB, wB * THICK), pos: number[] = [], uv: number[] = [];
      const v = (p: Pt, w: number) => { pos.push(p[1] * M, h * M, p[0] * M); uv.push(...uvOf(h, p[0], p[1], w)); };
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const tris: [Pt, number][][] = up
          ? [[[A[i], wA], [B[i], wB], [A[j], wA]], [[A[j], wA], [B[i], wB], [B[j], wB]]]
          : [[[A[i], wA], [A[j], wA], [B[i], wB]], [[A[j], wA], [B[j], wB], [B[i], wB]]];
        tris.forEach((t) => t.forEach(([p, w]) => v(p, w)));
      }
      return geo(pos, uv, null);
    };
    for (let k = 1; k < dense.length; k++)
      if (Math.abs(dense[k][0] - dense[k - 1][0]) < 1e-6) { const [h, w0] = dense[k - 1], [, w1] = dense[k]; parts.push(flat(h, w0, w1, w1 < w0)); }
    parts.push(flat(dense[dense.length - 1][0], dense[dense.length - 1][1], 0.01, true));
    const merged = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    const m = new THREE.Mesh(merged, colMat);
    m.castShadow = true;
    return m;
  }

  function foot(): THREE.BufferGeometry {
    // fitted foot: low at the ends (2.6 cm), sweeping up to 12.9 cm where it meets the column
    const hz = LEG.footZ / 2, topPts: Pt[] = [];
    for (let i = 0; i <= 24; i++) {
      const z = hz - (i / 24) * 2 * hz, t = Math.abs(z) / hz, e = (1 - Math.cos(Math.PI * Math.pow(Math.max(0, 1 - t), 0.97))) / 2;
      topPts.push([z, 2.6 + (12.9 - 2.6) * e]);
    }
    const pp: Pt[] = [[hz, 0], ...topPts, [-hz, 0]];
    const shape = new THREE.Shape(pp.map(([z, y]) => new THREE.Vector2(z * M, y * M)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: LEG.footX * M, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 1 });
    g.translate(0, 0, -LEG.footX * M / 2);
    g.rotateY(Math.PI / 2);
    const uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getZ(i) / 0.75 + 0.5, (p.getX(i) + p.getY(i)) * 3.5);
    return g;
  }

  function buildLegs(L: number): THREE.Group {
    // from 260cm the trestles move in a little so they stay under the longer top
    const inset = LEG.inset + Math.max(0, L - 240) * 0.3;
    const g = new THREE.Group(), xl = L / 2 - inset, hu = D.height - D.topT;
    [-xl, xl].forEach((x) => {
      const t = new THREE.Group();
      t.position.x = x * M;
      const f = new THREE.Mesh(foot(), footMat);
      const b = new THREE.Mesh(new THREE.BoxGeometry(LEG.bearerX * M, LEG.bearerH * M, LEG.bearerZ * M), legMat);
      b.position.y = (hu - LEG.bearerH / 2) * M;
      [f, b].forEach((m) => { m.castShadow = true; m.receiveShadow = true; t.add(m); });
      t.add(column());
      g.add(t);
    });
    return g;
  }

  const group = new THREE.Group();
  let top: THREE.Mesh | null = null, legs: THREE.Group | null = null, legId: string | null = "haughmond-trestle";
  return {
    group,
    home: { az: -35, el: 14 },
    setLength(L) {
      if (top) { group.remove(top); top.geometry.dispose(); }
      if (legs) { group.remove(legs); disposeGroup(legs); }
      top = buildTop(L); group.add(top);
      setLegTop(rectOutline(L, D.width));
      legs = buildSharedLeg(legId, L, D.height - D.topT, spider) ?? buildLegs(L); group.add(legs);
    },
    setLeg(id) { legId = id; },
    setTopFinish(id) {
      const f = hFin(id, "mynd-");
      if (!f) { resetTop(); return; }
      const P = haughmondFinishes.photo, top = unlight(f.top, haughmondFinishes.light.top);
      const k = Math.min(2, Math.max(0.3, f.tcv / haughmondFinishes.refCv.top));
      setTint(topTint, top, P.top, k);
      setTint(longTint, top.map((v, i) => v * (P.edge_long[i] / P.top[i])), P.edge_long, k);
      setTint(endTint, top.map((v, i) => v * (P.edge_end[i] / P.top[i])), P.edge_end, k);
    },
    setLegFinish(id) {
      spider.setFinish(id);
      const f = hFin(id, "wood-leg-");
      if (!f) { [colTint, footTint, bearerTint].forEach((t) => { t.A.set(1, 1, 1); t.B.set(0, 0, 0); t.mono.value = 0; }); return; }
      const P = haughmondFinishes.photo, L = haughmondFinishes.light;
      const lum = (m: number[]) => { const y = m[0] * 0.2126 + m[1] * 0.7152 + m[2] * 0.0722; return [y, y, y]; };
      [colTint, footTint, bearerTint].forEach((t) => { t.mono.value = 1; });
      const k = Math.min(2, Math.max(0.3, f.tcv / haughmondFinishes.refCv.top)); // the sheet's leg tiles are too small/shiny to give a clean contrast reading, so the legs follow the top's
      setTint(colTint, unlight(f.leg, L.col), lum(P.col), k);
      setTint(footTint, unlight(f.foot, L.foot), lum(P.foot), k);
      setTint(bearerTint, unlight(f.leg, L.foot), lum(P.leg), k);
    },
    dispose() {
      disposeGroup(group);
      spider.dispose();
      [tex, longTex, endTex, legTex, closeTex, footTex].forEach((t) => t.dispose());
      [topMat, longMat, endMat, legMat, colMat, footMat].forEach((m) => m.dispose());
    },
  };
}

export const MODEL_FACTORIES: Record<string, (env: THREE.Texture | null) => Promise<TableModel>> = {
  "the-mynd": createMynd,
  "the-caradoc": createCaradoc,
  "the-lawley": createLawley,
  "the-shire": createShire,
  "the-wrekin": createWrekin,
  "the-ragleth": createRagleth,
  "the-haughmond": createHaughmond,
};
/** Catalogue leg ids each 3D model can show (any other leg keeps the default base and shows a note). */
const FLOWYLINE_MODEL_LEGS = [...FLOW_BASES.keys()];
const RECT_PHOTO_LEGS = PHOTO_BASE_IDS.filter((i) => !PHOTO_BASES[i].round), ROUND_PHOTO_LEGS = PHOTO_BASE_IDS.filter((i) => PHOTO_BASES[i].round);
const CATALOGUE_LEGS = [...FRAME_IDS, "bold-center-x", "ul-spider-long", "ul-3d-spider-long", "light-spider-round-bar-steel", "conference-adjust"];
export const MODEL_LEGS: Record<string, string[]> = {
  "the-mynd": ["mynd-pedestal", ...ROUND_LEGS, ...FLOWYLINE_MODEL_LEGS, ...ROUND_PHOTO_LEGS],
  "the-caradoc": ["bold-center-double-x", "light-spider-oak-140", "light-spider-oak-180", "bold-spider-steel", "light-spider-slim-steel", "light-u-steel", "light-spider-steel", ...CATALOGUE_LEGS, ...FLOWYLINE_MODEL_LEGS, ...RECT_PHOTO_LEGS],
  "the-lawley": ["light-spider-slim-steel", "shire-barrel", "bold-spider-steel", "light-spider-oak-140", "light-spider-oak-180", "light-spider-steel", "bold-center-x", ...FLOWYLINE_MODEL_LEGS, ...RECT_PHOTO_LEGS],
  "the-shire": ["shire-barrel", "light-spider-slim-steel", "bold-spider-steel", "light-spider-oak-140", "light-spider-oak-180", "light-spider-steel", "bold-center-x", ...FLOWYLINE_MODEL_LEGS, ...RECT_PHOTO_LEGS],
  "the-wrekin": ["bold-spider-steel", "light-spider-slim-steel", "bold-center-double-x", "light-spider-oak-140", "light-spider-oak-180", "light-u-steel", "light-spider-steel", ...CATALOGUE_LEGS, ...FLOWYLINE_MODEL_LEGS, ...RECT_PHOTO_LEGS],
  "the-ragleth": ["light-spider-oak-140", "light-spider-oak-180", "bold-center-double-x", "bold-spider-steel", "light-spider-slim-steel", "light-u-steel", "light-spider-steel", ...CATALOGUE_LEGS, ...FLOWYLINE_MODEL_LEGS, ...RECT_PHOTO_LEGS],
  "the-haughmond": ["haughmond-trestle", "haughmond-metal-u", "bold-center-double-x", "light-spider-oak-140", "light-spider-oak-180", "bold-spider-steel", "light-spider-slim-steel", "light-u-steel", "light-spider-steel", ...CATALOGUE_LEGS, ...FLOWYLINE_MODEL_LEGS, ...RECT_PHOTO_LEGS],
};
