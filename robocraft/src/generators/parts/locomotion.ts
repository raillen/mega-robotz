// Locomoção: o que a peça de perna usa para andar. Inspirado nos clássicos de Medarot R:
// esteira de tanque robusta (TND, Piggyback), rodas com garfo de choque (DGI, KKG),
// propulsor flutuante em saia blindada (Airy Ram, ONF) e multipernas aracnídeas (Gairot, BTA).
//
// Tudo na convenção do lado esquerdo, dentro do envelope da perna (x ∈ [-0.085, 0.09], y ∈ [-0.95, 0.02], z ∈ [-0.13, 0.2]),
// com o fundo exatamente em -0,95 m (chão) e 100% conectado (zero hastes finas ou detalhes soltos).

import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum } from '../../core/geometry/mesh.ts';
import { pushHydraulicPiston, pushJointDrum, pushOpticLens, pushThrusterBell, pushVentGrille } from '../../core/geometry/mecha-details.ts';
import type { Vec3 } from '../../model/contract.ts';
import { addPoint, attachCenter, frontZ, sides, familyBulk, rarityLevel, type PartSketch } from '../sketch.ts';
import type { BodyBuildOptions } from './body.ts';

const AXIS_X = 0.004;
const GROUND = -0.95;

/** Quadril: junta esférica cinza robusta que liga a peça ao chassi, igual em toda locomoção. */
function hip(sketch: PartSketch): void {
  pushEllipsoid(sketch.regions.junta, { center: [AXIS_X, -0.032, 0], radii: [0.048, 0.048, 0.048] });
}

/** Esteira de tanque: torre de suspensão blindada + casco de lagarta largo com rodas motrizes e para-lama esculpido. */
export function buildTreads(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const r = sketch.regions;
  hip(sketch);

  // Casco de lagarta encorpado (26 cm de altura, comprimento total 31,5 cm dentro de [-0.124, 0.194])
  // combinado com coxa blindada + torre de suspensão robusta — sem "perna de pau" fina!
  const height = 0.26 * rng.nextRange(0.97, 1.03);
  const radius = height / 2;
  const width = Math.min(0.144, 0.134 * bulk);
  const zFront = 0.192 - radius;
  const zBack = -0.122 + radius;
  const zMid = (zFront + zBack) / 2;
  const cy = GROUND + radius;
  const treadTop = GROUND + height;

  // Bloco blindado superior do quadril (coxa de tanque, -0.045 até -0.44)
  const hipArmorW = Math.min(0.154, 0.138 * bulk);
  pushFrustum(r.placa, {
    center: [AXIS_X, -0.24, 0.016],
    length: 0.39,
    top: [hipArmorW * 0.86, 0.15],
    bottom: [hipArmorW, 0.185],
  });
  // Colarinho de suspensão pesada ligando a coxa blindada ao casco da lagarta (sobrepõe fundo nos dois).
  const suspTop = -0.42;
  const suspBot = treadTop - 0.04;
  pushFrustum(r.junta, {
    center: [AXIS_X, (suspTop + suspBot) / 2, zMid],
    length: suspTop - suspBot,
    top: [width * 0.78, 0.165],
    bottom: [width * 0.9, 0.21],
  });
  if (sketch.lod < 2) {
    // Amortecedores hidráulicos laterais reais cravados entre a coxa blindada e o para-lama.
    for (const dz of [-0.052, 0.052]) {
      const px = Math.min(0.072, AXIS_X + width * 0.38);
      pushHydraulicPiston(sketch, [px, suspTop + 0.02, zMid + dz], [px, suspBot - 0.02, zMid + dz], 0.012);
    }
    if (sketch.lod === 0) {
      // Grade de ventilação na coxa blindada do tanque.
      pushVentGrille(sketch, [AXIS_X, -0.22, 0.095], [hipArmorW * 0.52, 0.09, 0.016], 'z', 3);
    }
  }

  // Lagarta: duas rodas motrizes nas pontas e faixa blindada entre elas.
  for (const z of [zFront, zBack]) {
    pushCylinder(r.junta, { center: [AXIS_X, cy, z], length: width, radiusBottom: radius, radiusTop: radius, sides: sides(sketch, 16), axis: 'x' });
  }
  pushBox(r.junta, [AXIS_X, cy, zMid], [width, height, Math.max(0.02, zFront - zBack)]);

  // Rodas de apoio e cubos motrizes cravados nas laterais da lagarta.
  const wheels = sketch.lod >= 2 ? 2 : 4;
  for (let i = 0; i < wheels; i += 1) {
    const z = zBack + ((zFront - zBack) * i) / Math.max(1, wheels - 1);
    for (const side of [-1, 1]) {
      pushCylinder(r.acento, {
        center: [AXIS_X + side * (width / 2 - 0.002), cy, z],
        length: 0.016,
        radiusBottom: radius * 0.58,
        radiusTop: radius * 0.5,
        sides: sides(sketch, 10),
        axis: 'x',
      });
      if (sketch.lod === 0) {
        pushCylinder(r.junta, {
          center: [AXIS_X + side * (width / 2 + 0.003), cy, z],
          length: 0.01,
          radiusBottom: radius * 0.26,
          radiusTop: radius * 0.24,
          sides: sides(sketch, 8),
          axis: 'x',
        });
      }
    }
  }

  // Garras de tração da esteira no topo (LOD0), afundadas na banda.
  if (sketch.lod === 0) {
    for (let i = 0; i < 5; i += 1) {
      const z = zBack + ((zFront - zBack) * (i + 0.5)) / 5;
      pushBox(r.placa, [AXIS_X, cy + radius - 0.005, z], [width * 0.94, 0.016, 0.02]);
    }
  }

  // Para-lama blindado de tanque cobrindo a parte superior da lagarta (estritamente dentro de [-0.124, 0.194]).
  const fenderLen = Math.min(0.304, zFront - zBack + radius * 1.65);
  const fenderY = cy + radius * 0.62;
  pushEllipsoid(r.placa, {
    center: [AXIS_X, fenderY, zMid],
    radii: [Math.min(0.08, width / 2 + 0.006), radius * 0.72, fenderLen / 2],
    dome: true,
    exponent: 0.52,
  });
  // Faixa lateral blindada sondada na face externa do para-lama (zero vão!).
  const fenderSideAt = attachCenter(
    sketch,
    [0.3, fenderY + 0.028, zMid],
    [-1, 0, 0],
    0.014,
    [AXIS_X + width / 2, fenderY + 0.028, zMid],
    0.72,
    ['placa'],
  );
  pushBox(r.acento, [Math.min(0.079, fenderSideAt[0]), fenderSideAt[1], fenderSideAt[2]], [0.014, 0.028, fenderLen * 0.62]);

  // Farol embutido na frente real do para-lama com lente óptica detalhada.
  const lampY = fenderY + 0.036;
  const lampZ = frontZ(sketch, AXIS_X, lampY, zMid + fenderLen / 2 - 0.02, ['placa']) - 0.006;
  pushOpticLens(sketch, [AXIS_X, lampY, Math.min(0.182, lampZ + 0.004)], 0.02, 0.018, 'z', 1);

  if (level >= 2) {
    for (const dz of [-0.045, 0.045]) {
      const boltAt = attachCenter(sketch, [0.3, fenderY + 0.025, zMid + dz], [-1, 0, 0], 0.014, [AXIS_X + width / 2, fenderY + 0.025, zMid + dz], 0.7, ['placa', 'acento']);
      pushEllipsoid(r.junta, { center: [Math.min(0.08, boltAt[0]), boltAt[1], boltAt[2]], radii: [0.008, 0.008, 0.008] });
    }
  }
  addPoint(sketch, 'joelho', [AXIS_X, -0.43, zMid], [1, 0, 0], true);
  addPoint(sketch, 'pe', [AXIS_X, GROUND, zMid], [0, -1, 0]);
}

/** Roda: perna blindada com garfo telescópico robusto, pinça de freio e roda grande com raios embutidos. */
export function buildWheel(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const r = sketch.regions;
  hip(sketch);

  // Coxa blindada conectada firmemente ao quadril e joelho.
  const thighW = 0.106 * bulk;
  pushCylinder(r.junta, { center: [AXIS_X, -0.22, 0], length: 0.36, radiusBottom: thighW * 0.38, radiusTop: thighW * 0.42, sides: sides(sketch, 10) });
  pushCylinder(r.placa, { center: [AXIS_X, -0.21, 0.002], length: 0.28, radiusBottom: thighW * 0.46, radiusTop: thighW * 0.52, sides: sides(sketch, 10) });
  pushEllipsoid(r.placa, { center: [AXIS_X, -0.165, 0.006], radii: [Math.min(0.08, thighW * 0.68), 0.102, Math.min(0.078, thighW * 0.7)], exponent: 0.64 });

  const kneeY = -0.4;
  pushCylinder(r.junta, { center: [AXIS_X, kneeY, 0], length: thighW * 0.86, radiusBottom: 0.044, radiusTop: 0.044, sides: sides(sketch, 12), axis: 'x' });
  pushEllipsoid(r.acento, { center: [AXIS_X, kneeY + 0.004, 0.032], radii: [0.042, 0.048, 0.026], exponent: 0.68 });
  addPoint(sketch, 'joelho', [AXIS_X, kneeY, 0], [1, 0, 0], true);

  // Roda larga e esportiva com aro recuado e raios DENTRO da largura da roda (nunca flutuando fora!).
  const radius = Math.min(0.16, 0.152 * rng.nextRange(0.96, 1.04));
  const width = Math.min(0.086, 0.076 * bulk);
  const cz = 0.032;
  const cy = GROUND + radius;

  // Ponte/coroa do garfo abaixo do joelho ligando as duas hastes.
  pushBox(r.junta, [AXIS_X, kneeY - 0.042, 0.012], [width + 0.056, 0.044, 0.058]);

  // Carenagem blindada de panturrilha cobrindo o topo do garfo (elimina o visual de muleta fina!).
  const shroudTop = kneeY - 0.036;
  const shroudBot = cy + radius + 0.015;
  if (shroudTop - shroudBot > 0.04) {
    pushFrustum(r.placa, {
      center: [AXIS_X, (shroudTop + shroudBot) / 2, 0.018],
      length: shroudTop - shroudBot + 0.02,
      top: [Math.min(0.146, width + 0.056), 0.095],
      bottom: [Math.min(0.156, width + 0.068), 0.115],
    });
    if (sketch.lod === 0) {
      pushBox(r.acento, [AXIS_X, (shroudTop + shroudBot) / 2, 0.068], [width * 0.62, (shroudTop - shroudBot) * 0.62, 0.022]);
    }
  }

  // Garfo duplo telescópico reforçado do joelho até o eixo da roda + pistões hidráulicos e pinça de freio.
  for (const side of [-1, 1]) {
    const forkX = Math.max(-0.072, Math.min(0.076, AXIS_X + side * (width / 2 + 0.016)));
    pushBeam(r.placa, [AXIS_X + side * (width * 0.36), kneeY - 0.03, 0.01], [forkX, cy, cz], [0.042, 0.048], [0.03, 0.038]);
    if (sketch.lod === 0) {
      pushEllipsoid(r.junta, { center: [forkX, cy, cz], radii: [0.016, 0.028, 0.028] });
      pushHydraulicPiston(sketch, [forkX, kneeY - 0.05, 0.032], [forkX, cy + 0.02, cz + 0.022], 0.009);
    }
  }
  if (sketch.lod === 0) {
    // Pinça de freio de alto desempenho abraçando o disco traseiro da roda.
    pushBox(r.acento, [AXIS_X, cy + radius * 0.35, cz - radius * 0.56], [width + 0.014, 0.056, 0.042]);
  }

  // Pneu escuro + aros + cubo central atravessando todo o garfo.
  pushCylinder(r.junta, { center: [AXIS_X, cy, cz], length: width, radiusBottom: radius, radiusTop: radius, sides: sides(sketch, 22), axis: 'x' });
  for (const side of [-1, 1]) {
    pushCylinder(r.placa, {
      center: [AXIS_X + side * (width / 2 - 0.003), cy, cz],
      length: 0.016,
      radiusBottom: radius * 0.72,
      radiusTop: radius * 0.66,
      sides: sides(sketch, 16),
      axis: 'x',
    });
  }
  pushCylinder(r.acento, { center: [AXIS_X, cy, cz], length: width + 0.046, radiusBottom: radius * 0.24, radiusTop: radius * 0.24, sides: sides(sketch, 12), axis: 'x' });

  // Raios cravados DENTRO da face do aro (width / 2 - 0.001) — perfeitamente ancorados ao cubo e ao aro!
  if (sketch.lod < 2) {
    const spokes = 5;
    const spokeX = AXIS_X + width / 2 - 0.001;
    for (let i = 0; i < spokes; i += 1) {
      const a = (i / spokes) * Math.PI * 2;
      const tip: Vec3 = [spokeX, cy + Math.cos(a) * radius * 0.64, cz + Math.sin(a) * radius * 0.64];
      pushBeam(r.acento, [spokeX, cy, cz], tip, [0.016, 0.012], [0.012, 0.01]);
    }
  }

  // Para-lama curvo conectado diretamente à coroa do garfo por uma haste central sólida!
  const fenderTopY = cy + radius * 0.86;
  pushEllipsoid(r.placa, { center: [AXIS_X, fenderTopY, cz - 0.008], radii: [width / 2 + 0.012, 0.038, radius * 0.8], dome: true, exponent: 0.58 });
  pushBeam(r.junta, [AXIS_X, kneeY - 0.045, 0.012], [AXIS_X, fenderTopY + 0.012, cz - 0.01], [0.042, 0.032], [0.038, 0.028]);

  if (level >= 3) {
    pushCylinder(r.emissivo, { center: [Math.min(0.084, AXIS_X + width / 2 + 0.022), cy, cz], length: 0.01, radiusBottom: radius * 0.13, radiusTop: radius * 0.11, sides: sides(sketch, 10), axis: 'x' });
  }
  addPoint(sketch, 'pe', [AXIS_X, GROUND, cz], [0, -1, 0]);
}

/** Propulsor flutuante: saia blindada em três degraus intertravados com aletas enraizadas e turbina acesa. */
export function buildHover(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const r = sketch.regions;
  hip(sketch);

  const w0 = Math.min(0.162, 0.148 * bulk * rng.nextRange(0.97, 1.03));
  const d0 = Math.min(0.242, 0.224 * bulk);
  const tiers: readonly [number, number, number, number, number][] = [
    [-0.045, -0.365, 1, 0.86, -0.004],
    [-0.345, -0.625, 0.82, 0.64, -0.022],
    [-0.605, -0.84, 0.58, 0.34, -0.04],
  ];
  const jetX = -0.048;
  tiers.forEach(([top, bottom, ws, we, x], i) => {
    pushFrustum(i === 1 ? r.acento : r.placa, {
      center: [x, (top + bottom) / 2, 0.032],
      length: top - bottom,
      top: [w0 * ws, d0 * ws],
      bottom: [w0 * we, d0 * we],
    });
    if (i < 2) {
      pushBand(r.junta, [x, bottom + 0.008, 0.032], Math.min(0.082, (w0 * we) / 2 + 0.004), 0.024);
    }
  });

  // Bocal turbina De Laval profundamente encaixado no último degrau + chama de plasma até -0,95 m.
  if (sketch.lod === 0) {
    pushThrusterBell(sketch, {
      center: [jetX, -0.842, 0.032],
      length: 0.072,
      throatRadius: w0 * 0.17,
      exitRadius: w0 * 0.25,
      axis: 'y',
      exhaustDir: -1,
      ribs: 6,
      glow: true,
    });
    // Grades de admissão de ar na saia blindada superior.
    pushVentGrille(sketch, [AXIS_X, -0.2, Math.min(0.148, 0.032 + d0 * 0.44)], [w0 * 0.56, 0.072, 0.016], 'z', 3);
  } else {
    pushCylinder(r.junta, { center: [jetX, -0.848, 0.032], length: 0.056, radiusBottom: w0 * 0.24, radiusTop: w0 * 0.18, sides: sides(sketch, 12) });
  }
  pushFrustum(r.emissivo, { center: [jetX, -0.908, 0.032], length: 0.084, top: [w0 * 0.32, w0 * 0.32], bottom: [0.02, 0.02] });

  // Aleta estabilizadora lateral: nasce DENTRO do degrau 1 e se apoia também no degrau 2 (nunca solta no ar!).
  pushBeam(r.acento, [AXIS_X + w0 * 0.24, -0.22, 0.032], [Math.min(0.078, AXIS_X + w0 * 0.45), -0.47, 0.012], [0.052, 0.022], [0.016, 0.012]);
  if (sketch.lod === 0) {
    // Braço inferior que liga a ponta da aleta de volta ao degrau 2 (silhueta de asa delta fechada).
    pushBeam(r.junta, [-0.012, -0.45, 0.025], [Math.min(0.072, AXIS_X + w0 * 0.42), -0.455, 0.015], [0.022, 0.016], [0.014, 0.012]);
  }

  for (let i = 0; i < Math.min(level, 3); i += 1) {
    const x = AXIS_X + w0 * 0.24;
    const y = -0.12 - i * 0.072;
    const at = attachCenter(sketch, [x, y, 1], [0, 0, -1], 0.016, [x, y, 0.11], 0.68, ['placa']);
    pushEllipsoid(r.junta, { center: at, radii: [0.009, 0.009, 0.009] });
  }
  addPoint(sketch, 'joelho', [AXIS_X, -0.4, 0.032], [1, 0, 0], true);
  addPoint(sketch, 'pe', [jetX, GROUND, 0.032], [0, -1, 0]);
}

/** Multipernas: saia blindada de transição + carapaça aracnídea baixa + 2 pernas anguladas em joelho dobrado por lado. */
export function buildMultiLeg(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const r = sketch.regions;
  hip(sketch);

  // Saia blindada encorpada descendo do quadril até o casco aracnídeo (elimina visual de "pernas de banqueta").
  pushFrustum(r.placa, {
    center: [AXIS_X, -0.26, 0.02],
    length: 0.42,
    top: [Math.min(0.12, 0.102 * bulk), 0.125],
    bottom: [Math.min(0.148, 0.132 * bulk), 0.172],
  });
  for (const y of [-0.16, -0.32, -0.45]) {
    pushBand(r.junta, [AXIS_X, y, 0.02], Math.min(0.072, 0.064 * bulk), 0.02);
  }

  // Tórax aracnídeo baixo e blindado (y = -0.56) para pernas compactas, musculosas e fortemente dobradas!
  const bodyY = -0.56;
  pushEllipsoid(r.placa, { center: [AXIS_X, bodyY, 0.032], radii: [0.076, 0.092, 0.138], exponent: 0.62 });
  pushEllipsoid(r.acento, { center: [AXIS_X + 0.004, bodyY + 0.048, 0.032], radii: [0.062, 0.058, 0.108], dome: true, exponent: 0.72 });

  // Duas pernas aracnídeas articuladas por lado: fêmur dispara para cima e para longe, tíbia robusta fecha em ângulo < > até o chão (-0,95 m).
  const thick = Math.min(0.058, 0.052 * bulk);
  const legSpecs: readonly { readonly zHip: number; readonly zKnee: number; readonly zFoot: number; readonly dirZ: number }[] = [
    { zHip: 0.088, zKnee: 0.164, zFoot: 0.104, dirZ: 1 },
    { zHip: -0.032, zKnee: -0.094, zFoot: -0.04, dirZ: -1 },
  ];
  for (const spec of legSpecs) {
    const jitter = rng.nextRange(-0.006, 0.006);
    const shoulder: Vec3 = [AXIS_X + 0.03, bodyY - 0.01, spec.zHip];
    const knee: Vec3 = [0.055, bodyY + 0.125 + jitter, spec.zKnee];
    const ankle: Vec3 = [0.042, GROUND + 0.095, spec.zFoot + spec.dirZ * 0.018];
    const foot: Vec3 = [0.034, GROUND + 0.028, spec.zFoot];

    // Coxa + fêmur elevado em ângulo acentuado + tambor de joelho aracnídeo + esporão protetor.
    pushEllipsoid(r.junta, { center: shoulder, radii: [0.028, 0.028, 0.028] });
    pushBeam(r.placa, shoulder, knee, [thick * 0.96, thick * 0.88], [thick * 0.86, thick * 0.82]);
    if (sketch.lod === 0) {
      pushJointDrum(sketch, knee, 0.044, 0.024, 'x');
      pushHydraulicPiston(sketch, [shoulder[0], shoulder[1] - 0.025, shoulder[2]], [knee[0] - 0.008, knee[1] - 0.035, knee[2] - spec.dirZ * 0.015], 0.008);
    } else {
      pushEllipsoid(r.junta, { center: knee, radii: [0.026, 0.026, 0.026] });
    }
    if (sketch.lod === 0) {
      pushBeam(r.acento, knee, [0.068, knee[1] + 0.052, Math.max(-0.118, Math.min(0.188, knee[2] + spec.dirZ * 0.01))], [0.024, 0.022], [0.005, 0.005]);
    }
    // Tíbia curta e encorpada descendo em diagonal forte até tornozelo + pata blindada no chão (-0,95 m).
    pushBeam(r.placa, knee, ankle, [thick * 0.92, thick * 0.86], [thick * 0.66, thick * 0.62]);
    const midShin: Vec3 = [(knee[0] + ankle[0]) / 2, (knee[1] + ankle[1]) / 2, (knee[2] + ankle[2]) / 2];
    pushEllipsoid(r.acento, { center: midShin, radii: [thick * 0.44, 0.024, thick * 0.44] });
    pushEllipsoid(r.junta, { center: ankle, radii: [0.022, 0.022, 0.022] });
    pushBeam(r.acento, ankle, [foot[0], foot[1] + 0.008, foot[2]], [thick * 0.7, thick * 0.66], [0.046, 0.046]);
    pushEllipsoid(r.acento, { center: foot, radii: [0.028, 0.028, 0.028], exponent: 0.76 });
  }

  if (level >= 2) {
    const sideAt = attachCenter(sketch, [0.3, bodyY, 0.032], [-1, 0, 0], 0.01, [AXIS_X + 0.072, bodyY, 0.032], 0.7, ['placa']);
    pushBox(r.emissivo, [Math.min(0.08, sideAt[0]), sideAt[1], sideAt[2]], [0.01, 0.028, 0.105]);
  }
  addPoint(sketch, 'joelho', [0.055, bodyY + 0.125, 0.032], [1, 0, 0], true);
  addPoint(sketch, 'pe', [AXIS_X, GROUND, 0.032], [0, -1, 0]);
}
