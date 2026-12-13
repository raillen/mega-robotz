// Biblioteca reutilizável de detalhes mecânicos hard-surface e lofts orgânicos suaves (LOD-aware).
// Todos os helpers respeitam o orçamento PS1 do LOD2 (retornam cedo ou usam poucos segmentos no LOD2)
// e penetram >= 6-8 mm nos sólidos-mãe para garantir conectividade 100% sólida (zero ilhas flutuantes).

import type { Vec3 } from '../../model/contract.ts';
import { pushLoft, type LoftFrame, type LoftRing } from './loft.ts';
import {
  normalize,
  pushCylinder,
  pushEllipsoid,
  pushFrustum,
  pushBox,
  type Axis,
  type MeshBuilder,
} from './mesh.ts';
import { sides, type PartSketch } from '../../generators/sketch.ts';

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function catmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const calc = (v0: number, v1: number, v2: number, v3: number): number =>
    0.5 *
    (2 * v1 +
      (-v0 + v2) * t +
      (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 +
      (-v0 + 3 * v1 - 3 * v2 + v3) * t3);
  return [
    calc(p0[0], p1[0], p2[0], p3[0]),
    calc(p0[1], p1[1], p2[1], p3[1]),
    calc(p0[2], p1[2], p2[2], p3[2]),
  ];
}

function orientAxis(p: Vec3, axis: Axis): Vec3 {
  if (axis === 'y') return p;
  if (axis === 'x') return [p[1], -p[0], p[2]];
  return [p[0], -p[2], p[1]];
}

function axisFrame(axis: Axis): LoftFrame {
  return {
    along: orientAxis([0, 1, 0], axis),
    side: orientAxis([1, 0, 0], axis),
    up: orientAxis([0, 0, 1], axis),
  };
}

export interface CurvedLoftOptions {
  /** Pontos de controle ao longo da curva (mínimo 2). */
  readonly points: readonly Vec3[];
  /** Raios [rx, rz] correspondentes a cada ponto de controle. */
  readonly radii: readonly (readonly [number, number])[];
  /** Subdivisões por trecho entre pontos de controle no LOD0 (padrão 4). */
  readonly subdivisions?: number;
  /** Segmentos ao redor da circunferência no LOD0 (padrão 14). */
  readonly segments?: number;
  /** Expoente superelíptico (1 = elipse/cilindro, 0.55 = blindado chanfrado). */
  readonly exponent?: number;
  readonly capStart?: boolean;
  readonly capEnd?: boolean;
}

/**
 * Tubo orgânico ou blindado contínuo ao longo de uma spline Catmull-Rom com transporte paralelo.
 * Substitui cadeias de `pushBeam` facetadas em tentáculos, cobras, chifres curvos, caudas e pescoços.
 */
export function pushCurvedLoft(builder: MeshBuilder, options: CurvedLoftOptions): void {
  const { points, radii } = options;
  if (points.length < 2 || points.length !== radii.length) return;
  const lod = builder.style?.lod ?? 0;
  const sub = lod === 2 ? 1 : lod === 1 ? Math.max(1, Math.min(2, options.subdivisions ?? 3)) : Math.max(1, options.subdivisions ?? 4);
  const segs = lod === 2 ? 6 : lod === 1 ? Math.max(8, Math.round((options.segments ?? 14) * 0.65)) : options.segments ?? 14;

  const rings: LoftRing[] = [];
  const lastIdx = points.length - 1;
  for (let i = 0; i < lastIdx; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(lastIdx, i + 2)]!;
    const r1 = radii[i]!;
    const r2 = radii[i + 1]!;
    const steps = i === lastIdx - 1 ? sub : sub - 1;
    for (let s = 0; s <= steps; s += 1) {
      const t = s / sub;
      const center = points.length === 2 ? lerp3(p1, p2, t) : catmullRom(p0, p1, p2, p3, t);
      rings.push({
        center,
        rx: r1[0] + (r2[0] - r1[0]) * t,
        rz: r1[1] + (r2[1] - r1[1]) * t,
      });
    }
  }

  pushLoft(builder, {
    rings,
    segments: segs,
    exponent: options.exponent ?? 0.92,
    capStart: options.capStart ?? true,
    capEnd: options.capEnd ?? true,
  });
}

export interface HelixLoftOptions {
  readonly center: Vec3;
  readonly topY: number;
  readonly bottomY: number;
  readonly radiusTop: number;
  readonly radiusBottom: number;
  readonly tubeRadiusTop: number;
  readonly tubeRadiusBottom: number;
  readonly turns: number;
  readonly phaseOffset?: number;
  readonly stepsPerTurn?: number;
  readonly segments?: number;
  readonly exponent?: number;
}

/**
 * Hélice 3D contínua de alto acabamento (sem degraus de tubos desconexos):
 * usada em lâminas espirais de broca industrial e molas helicoidais verdadeiras.
 */
export function pushHelixLoft(builder: MeshBuilder, options: HelixLoftOptions): void {
  const lod = builder.style?.lod ?? 0;
  const stepsPerTurn = lod === 2 ? 6 : lod === 1 ? 10 : options.stepsPerTurn ?? 18;
  const totalSteps = Math.max(4, Math.round(options.turns * stepsPerTurn));
  const segs = lod === 2 ? 5 : lod === 1 ? 8 : options.segments ?? 10;
  const phase = options.phaseOffset ?? 0;
  const [cx, , cz] = options.center;

  const rings: LoftRing[] = [];
  for (let i = 0; i <= totalSteps; i += 1) {
    const t = i / totalSteps;
    const angle = phase + t * options.turns * Math.PI * 2;
    const r = options.radiusTop + (options.radiusBottom - options.radiusTop) * t;
    const y = options.topY + (options.bottomY - options.topY) * t;
    const tubeR = options.tubeRadiusTop + (options.tubeRadiusBottom - options.tubeRadiusTop) * t;
    rings.push({
      center: [cx + Math.cos(angle) * r, y, cz + Math.sin(angle) * r],
      rx: tubeR,
      rz: tubeR,
    });
  }

  pushLoft(builder, {
    rings,
    segments: segs,
    exponent: options.exponent ?? 0.85,
    capStart: true,
    capEnd: true,
  });
}

export interface ThrusterBellOptions {
  /** Posição do topo/base da garganta (onde encaixa no corpo, +direction). */
  readonly center: Vec3;
  /** Comprimento total do bocal sino. */
  readonly length: number;
  /** Raio na entrada (garganta estreita). */
  readonly throatRadius: number;
  /** Raio na saída (boca larga do sino). */
  readonly exitRadius: number;
  /** Eixo e sentido de exaustão (-1 = aponta para o lado negativo do eixo, +1 = positivo). */
  readonly axis?: Axis;
  readonly exhaustDir?: -1 | 1;
  /** Adiciona aletas externas de resfriamento no LOD0. */
  readonly ribs?: number;
  /** Inclui núcleo emissivo interno recuado na boca do sino. */
  readonly glow?: boolean;
}

/**
 * Bocal de foguete / propulsor De Laval contornado (garganta -> sino parabólico -> lábio reforçado -> turbina emissiva).
 * Visual de mecha de alto nível (Gundam / Armored Core / Medabots voadores).
 */
export function pushThrusterBell(sketch: PartSketch, options: ThrusterBellOptions): void {
  const axis = options.axis ?? 'y';
  const dir = options.exhaustDir ?? -1;
  const lod = sketch.lod;
  const r = sketch.regions;
  const half = options.length / 2;

  // Perfil parabólico de sino De Laval: colar de montagem -> garganta -> expansão suave -> lábio espesso.
  const profile: readonly [number, number][] =
    lod === 2
      ? [
          [-half, options.throatRadius * 1.04],
          [half, options.exitRadius],
        ]
      : [
          [-half, options.throatRadius * 1.06],
          [-half * 0.65, options.throatRadius * 0.88],
          [-half * 0.25, options.throatRadius + (options.exitRadius - options.throatRadius) * 0.36],
          [half * 0.25, options.throatRadius + (options.exitRadius - options.throatRadius) * 0.76],
          [half * 0.78, options.exitRadius * 0.99],
          [half, options.exitRadius * 1.03],
        ];

  const rings: LoftRing[] = profile.map(([t, rad]) => ({
    center: add3(options.center, orientAxis([0, t * dir, 0], axis)),
    rx: rad,
    rz: rad,
  }));

  pushLoft(r.junta, {
    rings,
    segments: lod === 2 ? 8 : lod === 1 ? 14 : 22,
    exponent: 1,
    frame: axisFrame(axis),
    capStart: true,
    capEnd: true,
  });

  if (lod < 2) {
    // Anel metálico de reforço na garganta do sino.
    const collarPos = add3(options.center, orientAxis([0, -half * 0.65 * dir, 0], axis));
    pushCylinder(r.acento, {
      center: collarPos,
      length: options.length * 0.16,
      radiusBottom: options.throatRadius * 1.08,
      radiusTop: options.throatRadius * 1.08,
      sides: sides(sketch, 14),
      axis,
    });
  }

  // Aletas externas de dissipação térmica no LOD0.
  const ribCount = lod === 0 ? options.ribs ?? 6 : 0;
  if (ribCount > 0) {
    const f = axisFrame(axis);
    for (let i = 0; i < ribCount; i += 1) {
      const a = (i / ribCount) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const radial = add3(scale3(f.side, ca), scale3(f.up, sa));
      const p0 = add3(
        add3(options.center, scale3(f.along, -half * 0.45 * dir)),
        scale3(radial, options.throatRadius * 0.9),
      );
      const p1 = add3(
        add3(options.center, scale3(f.along, half * 0.72 * dir)),
        scale3(radial, options.exitRadius * 0.96),
      );
      const ribThick = Math.max(0.005, options.exitRadius * 0.11);
      pushCurvedLoft(r.acento, {
        points: [p0, p1],
        radii: [
          [ribThick, ribThick * 1.1],
          [ribThick * 0.8, ribThick * 0.95],
        ],
        subdivisions: 1,
        segments: 6,
        exponent: 0.45,
      });
    }
  }

  if (options.glow ?? true) {
    // Núcleo emissivo recuado na boca do sino + anel interno.
    const glowPos = add3(options.center, orientAxis([0, half * 0.96 * dir, 0], axis));
    pushCylinder(r.emissivo, {
      center: glowPos,
      length: Math.max(0.012, options.length * 0.16),
      radiusBottom: options.exitRadius * 0.76,
      radiusTop: options.exitRadius * 0.72,
      sides: sides(sketch, 14),
      axis,
    });
  }
}

/**
 * Grade de entrada de ar / dissipador de calor com moldura recuada e aletas horizontais (LOD0/1).
 * Assinatura clássica de Gunpla / Medabots para peito, canela, bochechas e tanques.
 */
export function pushVentGrille(
  sketch: PartSketch,
  center: Vec3,
  size: readonly [number, number, number],
  axis: 'z' | 'x' = 'z',
  slats = 3,
): void {
  if (sketch.lod === 2) return;
  const r = sketch.regions;
  const [w, h, d] = size;
  // Moldura escura recuada (penetra fundo na placa-mãe).
  pushBox(r.junta, center, [w, h, d]);
  const count = sketch.lod === 1 ? Math.min(2, slats) : slats;
  const step = h / (count + 1);
  for (let i = 0; i < count; i += 1) {
    const y = center[1] - h / 2 + step * (i + 1);
    if (axis === 'z') {
      pushBox(r.acento, [center[0], y, center[2] + d * 0.18], [w * 0.84, Math.max(0.004, step * 0.36), d * 0.82]);
    } else {
      pushBox(r.acento, [center[0] + Math.sign(center[0] || 1) * d * 0.18, y, center[2]], [w * 0.82, Math.max(0.004, step * 0.36), d * 0.84]);
    }
  }
}

/**
 * Pistão hidráulico exposto (cilindro externo escuro + haste cromada + colarinhos de ancoragem).
 * Some no LOD2 para preservar o teto PS1.
 */
export function pushHydraulicPiston(sketch: PartSketch, from: Vec3, to: Vec3, radius = 0.01): void {
  if (sketch.lod === 2) return;
  const r = sketch.regions;
  const mid = lerp3(from, to, 0.56);
  const segs = sketch.lod === 0 ? 10 : 6;
  // Camisa externa do pistão (junta escura)
  pushCurvedLoft(r.junta, {
    points: [from, mid],
    radii: [
      [radius * 1.15, radius * 1.15],
      [radius * 1.15, radius * 1.15],
    ],
    subdivisions: 1,
    segments: segs,
    exponent: 1,
  });
  // Haste interna metálica (acento) entrando fundo na camisa e chegando até `to`
  pushCurvedLoft(r.acento, {
    points: [lerp3(from, to, 0.42), to],
    radii: [
      [radius * 0.7, radius * 0.7],
      [radius * 0.7, radius * 0.7],
    ],
    subdivisions: 1,
    segments: segs,
    exponent: 1,
  });
  if (sketch.lod === 0) {
    pushEllipsoid(r.junta, { center: from, radii: [radius * 1.4, radius * 1.4, radius * 1.4] });
    pushEllipsoid(r.junta, { center: to, radii: [radius * 1.25, radius * 1.25, radius * 1.25] });
  }
}

/**
 * Tambor mecânico de articulação (joelho, cotovelo, quadril, tornozelo):
 * núcleo cilíndrico + tampas laterais chanfradas + cubo de parafusos (LOD0).
 */
export function pushJointDrum(
  sketch: PartSketch,
  center: Vec3,
  width: number,
  radius: number,
  axis: Axis = 'x',
): void {
  const r = sketch.regions;
  pushCylinder(r.junta, {
    center,
    length: width,
    radiusBottom: radius,
    radiusTop: radius,
    sides: sides(sketch, 14),
    axis,
  });
  if (sketch.lod === 2) return;
  for (const s of [-1, 1]) {
    const capOffset = orientAxis([0, s * (width * 0.48), 0], axis);
    pushCylinder(r.acento, {
      center: add3(center, capOffset),
      length: Math.max(0.01, width * 0.16),
      radiusBottom: radius * 0.76,
      radiusTop: radius * 0.64,
      sides: sides(sketch, 12),
      axis,
    });
    if (sketch.lod === 0) {
      const hubOffset = orientAxis([0, s * (width * 0.54), 0], axis);
      pushCylinder(r.junta, {
        center: add3(center, hubOffset),
        length: Math.max(0.008, width * 0.1),
        radiusBottom: radius * 0.36,
        radiusTop: radius * 0.32,
        sides: sides(sketch, 8),
        axis,
      });
    }
  }
}

/**
 * Lente óptica multi-camada (aro blindado escuro + colarinho de destaque + lente emissiva convexa).
 */
export function pushOpticLens(
  sketch: PartSketch,
  center: Vec3,
  radius: number,
  depth = 0.018,
  axis: Axis = 'z',
  outwardSign: 1 | -1 = 1,
): void {
  const r = sketch.regions;
  const hi = sketch.lod < 2;
  if (hi) {
    pushCylinder(r.junta, {
      center,
      length: depth,
      radiusBottom: radius * 1.28,
      radiusTop: radius * 1.18,
      sides: sides(sketch, 12),
      axis,
    });
  }
  const ringPos = add3(center, orientAxis([0, outwardSign * depth * 0.25, 0], axis));
  if (sketch.lod === 0) {
    pushCylinder(r.acento, {
      center: ringPos,
      length: depth * 0.55,
      radiusBottom: radius * 1.08,
      radiusTop: radius * 1.02,
      sides: sides(sketch, 12),
      axis,
    });
  }
  const lensPos = add3(center, orientAxis([0, outwardSign * depth * 0.42, 0], axis));
  pushCylinder(r.emissivo, {
    center: lensPos,
    length: depth * 0.55,
    radiusBottom: radius * 0.9,
    radiusTop: radius * 0.76,
    sides: sides(sketch, 12),
    axis,
  });
}

/**
 * Pena aerodinâmica curva esculpida (perfil em arco com curvatura suave e ponta afiada).
 * Substitui varetas planas em asas de ave, leque caudal de galinha e plumas.
 */
export function pushSculptedFeather(
  builder: MeshBuilder,
  base: Vec3,
  tip: Vec3,
  baseWidth: number,
  tipWidth: number,
  thickness: number,
  archOffset: Vec3,
): void {
  const lod = builder.style?.lod ?? 0;
  const dir = sub3(tip, base);
  const len = Math.hypot(dir[0], dir[1], dir[2]);
  if (len < 1e-4) return;

  const p1 = add3(lerp3(base, tip, 0.34), scale3(archOffset, 0.72));
  const p2 = add3(lerp3(base, tip, 0.7), archOffset);
  const p3 = tip;
  const midW = Math.max(baseWidth, tipWidth) * 1.12;

  pushCurvedLoft(builder, {
    points: [base, p1, p2, p3],
    radii: [
      [baseWidth * 0.46, thickness * 0.55],
      [midW * 0.5, thickness * 0.5],
      [baseWidth * 0.42, thickness * 0.38],
      [Math.max(0.004, tipWidth * 0.3), thickness * 0.2],
    ],
    subdivisions: lod === 0 ? 3 : 1,
    segments: lod === 0 ? 10 : 6,
    exponent: 0.62,
  });
}

/**
 * Tira de rebites/parafusos cravados na superfície (LOD0 apenas).
 */
export function pushBoltRow(sketch: PartSketch, from: Vec3, to: Vec3, count: number, radius = 0.0055): void {
  if (sketch.lod !== 0 || count < 1) return;
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const p = lerp3(from, to, t);
    pushEllipsoid(sketch.regions.junta, { center: p, radii: [radius, radius, radius] });
  }
}

/**
 * Placa blindada chanfrada de reforço (sobreposta em camadas com borda inclinada),
 * ótima para peito, coxas, canelas, escudos e carapaças Zoids (LOD0/1).
 */
export function pushArmorSubplate(
  builder: MeshBuilder,
  center: Vec3,
  size: readonly [number, number, number],
  taper = 0.78,
  axis: Axis = 'z',
): void {
  const [w, h, d] = size;
  if (axis === 'z') {
    pushFrustum(builder, {
      center,
      length: d,
      bottom: [w, h],
      top: [w * taper, h * taper],
      axis: 'z',
    });
  } else if (axis === 'x') {
    pushFrustum(builder, {
      center,
      length: w,
      bottom: [h, d],
      top: [h * taper, d * taper],
      axis: 'x',
    });
  } else {
    pushFrustum(builder, {
      center,
      length: h,
      bottom: [w, d],
      top: [w * taper, d * taper],
      axis: 'y',
    });
  }
}

/** Calcula uma normal aproximada perpendicular à direção `a -> b` para arcos de penas e barbatanas. */
export function perpHint(a: Vec3, b: Vec3, up: Vec3 = [0, 1, 0]): Vec3 {
  const d = normalize(sub3(b, a));
  const c = cross3(d, up);
  if (Math.hypot(c[0], c[1], c[2]) < 0.15) return normalize(cross3(d, [1, 0, 0]));
  return normalize(c);
}

export interface SculptedBladeOptions {
  /** Ponto base onde a lâmina sai do guarda-mão/emissor. */
  readonly base: Vec3;
  /** Comprimento total da lâmina. */
  readonly length: number;
  /** Largura máxima da folha da lâmina (corda de dorso até fio de corte). */
  readonly width: number;
  /** Espessura máxima da espinha (eixo lateral X). */
  readonly thickness: number;
  /** Curvatura em direção ao fio/dorso ao longo do comprimento (ex.: katana). */
  readonly curve?: number;
  /** Direção principal da lâmina: 'down' (-Y, padrão de braço) ou 'back' (-Z, cauda). */
  readonly orientation?: 'down' | 'back';
  /** Perfil de silhueta da folha. */
  readonly style?: 'katana' | 'broadsword' | 'tonfa' | 'energy' | 'scythe';
  /** Região principal da folha (padrão: placa). */
  readonly bladeRegion?: 'placa' | 'acento' | 'emissivo';
  /** Região do fio de corte chanfrado (padrão: emissivo no energy, acento nos demais). */
  readonly edgeRegion?: 'placa' | 'acento' | 'emissivo' | 'junta';
  /** Adiciona nervura/espinha metálica reforçada no dorso. */
  readonly spineRib?: boolean;
  /** Adiciona fio energizado/chanfrado contrastante na borda frontal. */
  readonly edgeStrip?: boolean;
}

/** Emite um triângulo com normal facetada limpa (realça o vinco de gume sob luz PBR!) e UVs em metros. */
function pushFacetTri(builder: MeshBuilder, a: Vec3, b: Vec3, c: Vec3): void {
  const ab = sub3(b, a);
  const ac = sub3(c, a);
  const cr = cross3(ab, ac);
  const len = Math.hypot(cr[0], cr[1], cr[2]);
  if (len < 1e-9) return;
  const n: Vec3 = [cr[0] / len, cr[1] / len, cr[2] / len];
  const baseIdx = builder.positions.length / 3;
  const pts: readonly Vec3[] = [a, b, c];
  for (const p of pts) {
    builder.positions.push(p[0], p[1], p[2]);
    builder.normals.push(n[0], n[1], n[2]);
    // UV em metros usando plano dominante (Y/Z para lâminas verticais ou Z/Y para cauda)
    builder.uvs.push(p[1] + p[0], p[2]);
  }
  builder.indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
}

function pushFacetQuad(builder: MeshBuilder, a: Vec3, b: Vec3, c: Vec3, d: Vec3): void {
  pushFacetTri(builder, a, b, c);
  pushFacetTri(builder, a, c, d);
}

/**
 * Lâmina hard-surface esculpida de verdade (seção hexagonal/diamante chanfrada com vinco central,
 * barriga larga estilo katana/espada mecha, ponta biselada tipo tanto/clip-point e fio de corte contrastante).
 * Substitui vigas retangulares que pareciam "varas"!
 */
export function pushSculptedBlade(sketch: PartSketch, options: SculptedBladeOptions): void {
  const r = sketch.regions;
  const style = options.style ?? 'broadsword';
  const orient = options.orientation ?? 'down';
  const bladeBuilder = r[options.bladeRegion ?? 'placa'];
  const edgeBuilder = r[options.edgeRegion ?? (style === 'energy' ? 'emissivo' : 'acento')];
  const curve = options.curve ?? (style === 'katana' ? 0.022 : style === 'scythe' ? 0.055 : 0.008);
  const [bx, by, bz] = options.base;
  const len = options.length;
  const halfT = options.thickness * 0.5;
  const doubleEdged = style === 'broadsword' || style === 'energy';

  // Estações ao longo da lâmina: [t, larguraFront, larguraBack, espessuraScale, curvaFator]
  // Mantém a lâmina LARGA até t=0.82 antes de chanfrar abruptamente na ponta (leitura imediata de espada!).
  const stations: readonly (readonly [number, number, number, number, number])[] =
    sketch.lod === 2
      ? [
          [0.0, 0.54, 0.44, 1.0, 0.0],
          [0.72, 0.62, 0.42, 0.82, 0.55],
          [1.0, 0.0, 0.0, 0.0, 1.0],
        ]
      : style === 'katana'
        ? [
            [0.0, 0.54, 0.36, 1.0, 0.0],
            [0.14, 0.58, 0.38, 0.96, 0.04],
            [0.48, 0.62, 0.36, 0.88, 0.28],
            [0.78, 0.58, 0.3, 0.72, 0.68],
            [0.91, 0.38, 0.18, 0.42, 0.88],
            [1.0, 0.0, 0.0, 0.0, 1.0],
          ]
        : style === 'scythe'
          ? [
              [0.0, 0.46, 0.34, 1.0, 0.0],
              [0.24, 0.68, 0.42, 0.95, 0.16],
              [0.58, 0.78, 0.38, 0.84, 0.48],
              [0.82, 0.58, 0.24, 0.62, 0.78],
              [1.0, 0.0, 0.0, 0.0, 1.0],
            ]
          : style === 'tonfa'
            ? [
                [0.0, 0.56, 0.38, 1.0, 0.0],
                [0.18, 0.62, 0.4, 0.94, 0.05],
                [0.64, 0.64, 0.34, 0.82, 0.22],
                [0.86, 0.46, 0.18, 0.54, 0.45],
                [1.0, 0.0, 0.0, 0.0, 1.0],
              ]
            : [
                // broadsword / energy: base larga, cintura leve, barriga forte, ponta diamante!
                [0.0, 0.54, 0.48, 1.0, 0.0],
                [0.15, 0.52, 0.46, 0.96, 0.0],
                [0.48, 0.6, 0.52, 0.9, 0.15],
                [0.78, 0.56, 0.48, 0.78, 0.4],
                [0.9, 0.34, 0.28, 0.46, 0.7],
                [1.0, 0.0, 0.0, 0.0, 1.0],
              ];

  const toWorld = (localX: number, along: number, chord: number): Vec3 => {
    if (orient === 'down') {
      return [bx + localX, by - along, bz + chord];
    }
    // Cauda apontando para -Z, fio voltado para cima (+Y)
    return [bx + localX, by + chord, bz - along];
  };

  // Constrói anéis de 6 vértices (seção diamante/hexagonal):
  // 0: fio frontal (+chord), 1: vinco direito (+x), 2: ombro traseiro dir (+x),
  // 3: dorso (-chord), 4: ombro traseiro esq (-x), 5: vinco esquerdo (-x)
  const rings: Vec3[][] = [];
  for (const [t, wf, wb, ts, cf] of stations) {
    const along = t * len;
    const shift = cf * curve;
    const front = wf * options.width + shift;
    const back = -wb * options.width + shift;
    const tx = halfT * ts;
    const ridgeChord = doubleEdged ? shift : shift + (wf - wb) * options.width * 0.18;
    const backShoulderChord = doubleEdged ? back * 0.55 + shift * 0.45 : back * 0.88 + shift * 0.12;
    const backShoulderX = doubleEdged ? tx * 0.65 : tx * 0.88;

    rings.push([
      toWorld(0, along, front),
      toWorld(tx, along, ridgeChord),
      toWorld(backShoulderX, along, backShoulderChord),
      toWorld(0, along, back),
      toWorld(-backShoulderX, along, backShoulderChord),
      toWorld(-tx, along, ridgeChord),
    ]);
  }

  // Tampa da base (t = 0)
  const r0 = rings[0]!;
  const baseCenter = toWorld(0, 0, (stations[0]![1] - stations[0]![2]) * options.width * 0.25);
  for (let k = 0; k < 6; k += 1) {
    const kn = (k + 1) % 6;
    if (orient === 'down') {
      pushFacetTri(bladeBuilder, baseCenter, r0[kn]!, r0[k]!);
    } else {
      pushFacetTri(bladeBuilder, baseCenter, r0[k]!, r0[kn]!);
    }
  }

  // Corpos laterais biselados + ponta convergente
  for (let i = 0; i < rings.length - 1; i += 1) {
    const cur = rings[i]!;
    const nxt = rings[i + 1]!;
    const isTip = i === rings.length - 2;
    const tipPt = nxt[0]!;
    for (let k = 0; k < 6; k += 1) {
      const kn = (k + 1) % 6;
      if (isTip) {
        if (orient === 'down') {
          pushFacetTri(bladeBuilder, cur[k]!, cur[kn]!, tipPt);
        } else {
          pushFacetTri(bladeBuilder, cur[kn]!, cur[k]!, tipPt);
        }
      } else if (orient === 'down') {
        pushFacetQuad(bladeBuilder, cur[k]!, cur[kn]!, nxt[kn]!, nxt[k]!);
      } else {
        pushFacetQuad(bladeBuilder, cur[kn]!, cur[k]!, nxt[k]!, nxt[kn]!);
      }
    }
  }

  // Fio de corte biselado contrastante (brilho nítido de lâmina afiada / gume de energia)
  if ((options.edgeStrip ?? true) && sketch.lod < 2) {
    const edgeRings: Vec3[][] = [];
    for (const [t, wf, , ts, cf] of stations) {
      const along = t * len;
      const shift = cf * curve;
      const tipEdge = wf * options.width + shift + (t < 0.99 ? 0.0045 : 0);
      const innerEdge = wf * options.width * 0.62 + shift;
      const et = Math.max(0.0018, halfT * ts * 0.56);
      edgeRings.push([
        toWorld(0, along, tipEdge),
        toWorld(et, along, innerEdge),
        toWorld(-et, along, innerEdge),
      ]);
    }
    for (let i = 0; i < edgeRings.length - 1; i += 1) {
      const a = edgeRings[i]!;
      const b = edgeRings[i + 1]!;
      const isTip = i === edgeRings.length - 2;
      if (isTip) {
        if (orient === 'down') {
          pushFacetTri(edgeBuilder, a[0]!, a[1]!, b[0]!);
          pushFacetTri(edgeBuilder, a[2]!, a[0]!, b[0]!);
        } else {
          pushFacetTri(edgeBuilder, a[1]!, a[0]!, b[0]!);
          pushFacetTri(edgeBuilder, a[0]!, a[2]!, b[0]!);
        }
      } else if (orient === 'down') {
        pushFacetQuad(edgeBuilder, a[0]!, a[1]!, b[1]!, b[0]!);
        pushFacetQuad(edgeBuilder, a[2]!, a[0]!, b[0]!, b[2]!);
      } else {
        pushFacetQuad(edgeBuilder, a[1]!, a[0]!, b[0]!, b[1]!);
        pushFacetQuad(edgeBuilder, a[0]!, a[2]!, b[2]!, b[0]!);
      }
    }
  }

  // Espinha / nervura metálica reforçada no dorso (LOD0) para leitura mecânica de arma forjada
  if ((options.spineRib ?? true) && sketch.lod === 0 && stations.length >= 4) {
    const spinePts: Vec3[] = [];
    const spineRadii: (readonly [number, number])[] = [];
    const count = Math.min(stations.length - 1, 4);
    for (let i = 0; i < count; i += 1) {
      const [t, , wb, ts, cf] = stations[i]!;
      const along = t * len;
      const shift = cf * curve;
      const spineChord = -wb * options.width * (doubleEdged ? 0.08 : 0.72) + shift;
      spinePts.push(toWorld(0, along, spineChord));
      spineRadii.push([halfT * ts * 1.18, Math.max(0.005, options.width * 0.1 * (1 - t * 0.45))]);
    }
    pushCurvedLoft(r.junta, {
      points: spinePts,
      radii: spineRadii,
      subdivisions: 1,
      segments: 6,
      exponent: 0.55,
    });
  }
}

