// Peças de corpo: cabeça, tronco, perna e mochila (acessório). Por enquanto são peças "cinza":
// forma por família e raridade, sem arma. Cabeça e mochila com arma entram na próxima etapa.

import { pushBox, pushCylinder, pushFrustum } from '../../core/geometry/mesh.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { PartModel } from '../../model/catalog.ts';
import type { Rarity } from '../../model/contract.ts';
import { addPoint, sides, familyBulk, rarityLevel, type PartSketch } from '../sketch.ts';

export interface BodyBuildOptions {
  readonly model: PartModel;
  readonly rarity: Rarity;
  readonly rng: DeterministicRng;
}

/** Cabeça e tronco variam menos que os membros: um tórax fino demais some na câmera isométrica. */
function softBulk(bulk: number): number {
  return 1 + (bulk - 1) * 0.4;
}

/** Cabeça: origem no pescoço, cresce em +Y até 0,31 m. O visor emissivo olha para +Z. */
export function buildHead(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const vespa = model.familia === 'vespa';
  const bulk = softBulk(familyBulk(model.familia, model.peso));

  pushCylinder(sketch.regions.junta, { center: [0, 0.03, 0], length: 0.06, radiusBottom: 0.045, radiusTop: 0.04, sides: sides(sketch, 8) });

  const skullW = Math.min(0.24, (vespa ? 0.17 : 0.21) * bulk * rng.nextRange(0.95, 1.05));
  const skullD = vespa ? 0.2 : 0.23;
  const skullBottom = 0.055;
  const skullTop = vespa ? 0.25 : 0.24;
  pushFrustum(sketch.regions.placa, {
    center: [0, (skullBottom + skullTop) / 2, 0],
    length: skullTop - skullBottom,
    bottom: [skullW * 0.85, skullD * 0.9],
    top: [skullW, skullD],
  });

  // Visor: faixa emissiva na frente. É o "olho" do robô.
  const visorY = skullBottom + (skullTop - skullBottom) * 0.55;
  const frontZ = skullD / 2;
  pushBox(sketch.regions.emissivo, [0, visorY, frontZ + 0.006], [skullW * (vespa ? 0.55 : 0.75), vespa ? 0.03 : 0.025, 0.012]);
  addPoint(sketch, 'olho', [0, visorY, frontZ + 0.012], [0, 0, 1]);

  if (vespa) {
    // Antenas gêmeas: silhueta fina e alta.
    for (const side of [-1, 1]) {
      pushFrustum(sketch.regions.acento, {
        center: [side * skullW * 0.3, skullTop + 0.03, -0.02],
        length: 0.06,
        bottom: [0.018, 0.018],
        top: [0.006, 0.006],
      });
    }
  } else {
    // Crista central: silhueta de capacete.
    pushFrustum(sketch.regions.acento, {
      center: [0, skullTop + 0.025, -0.01],
      length: 0.05,
      bottom: [0.03, skullD * 0.8],
      top: [0.018, skullD * 0.5],
    });
    // Protetores laterais.
    for (const side of [-1, 1]) {
      pushBox(sketch.regions.junta, [side * (skullW / 2 + 0.006), visorY - 0.02, 0], [0.012, 0.08, skullD * 0.5]);
    }
  }
  for (let i = 0; i < Math.min(level, 2); i += 1) {
    pushBox(sketch.regions.acento, [0, skullBottom + 0.02 + i * 0.03, frontZ + 0.004], [skullW * 0.3, 0.012, 0.008]);
  }
  addPoint(sketch, 'nuca', [0, visorY, -skullD / 2], [0, 0, -1], true);
}

/** Tronco: origem na cintura, cresce em +Y até 0,50 m. O núcleo emissivo fica no peito. */
export function buildTorso(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const vespa = model.familia === 'vespa';
  const bulk = softBulk(familyBulk(model.familia, model.peso));

  pushBox(sketch.regions.junta, [0, 0.05, 0], [0.2, 0.1, 0.14]);
  pushBox(sketch.regions.junta, [0, 0.16, -0.01], [0.12, 0.12, 0.1]);

  const chestBottom = 0.2;
  const chestTop = 0.47;
  const chestTopW = Math.min(0.35, (vespa ? 0.3 : 0.33) * bulk * rng.nextRange(0.96, 1.04));
  const chestD = Math.min(0.27, (vespa ? 0.2 : 0.24) * bulk);
  pushFrustum(sketch.regions.placa, {
    center: [0, (chestBottom + chestTop) / 2, 0],
    length: chestTop - chestBottom,
    bottom: [chestTopW * (vespa ? 0.6 : 0.78), chestD * 0.85],
    top: [chestTopW, chestD],
  });
  // Abdômen: placa menor.
  pushFrustum(sketch.regions.placa, {
    center: [0, 0.14, 0.01],
    length: 0.08,
    bottom: [0.14, 0.12],
    top: [0.16, 0.13],
  });

  // Gola em cor de destaque.
  pushFrustum(sketch.regions.acento, {
    center: [0, chestTop + 0.015, -0.005],
    length: 0.03,
    bottom: [chestTopW * 0.5, chestD * 0.6],
    top: [chestTopW * 0.35, chestD * 0.45],
  });

  // Núcleo: o coração do robô, um ponto natural para mirar e para o efeito de quebra.
  const coreY = chestBottom + (chestTop - chestBottom) * 0.6;
  const frontZ = chestD / 2;
  pushBox(sketch.regions.emissivo, [0, coreY, frontZ + 0.006], [vespa ? 0.05 : 0.07, vespa ? 0.07 : 0.05, 0.012]);
  addPoint(sketch, 'nucleo', [0, coreY, frontZ + 0.012], [0, 0, 1], true);

  for (let i = 0; i < level; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const y = chestTop - 0.05 - Math.floor(i / 2) * 0.06;
    pushBox(sketch.regions.acento, [side * chestTopW * 0.3, y, frontZ + 0.004], [chestTopW * 0.2, 0.025, 0.008]);
  }
}

/** Perna: origem no quadril, convenção do lado esquerdo, desce em -Y até o chão (-0,95 m). */
export function buildLeg(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const vespa = model.familia === 'vespa';
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const axisX = 0.005;

  pushCylinder(sketch.regions.junta, { center: [axisX, -0.03, 0], length: 0.09, radiusBottom: 0.04, radiusTop: 0.04, sides: sides(sketch, 6), axis: 'x' });

  const thighW = 0.1 * bulk * rng.nextRange(0.95, 1.05);
  pushFrustum(sketch.regions.placa, {
    center: [axisX, -0.25, 0],
    length: 0.34,
    bottom: [thighW * 0.8, thighW * 0.85],
    top: [thighW, thighW * 1.05],
  });

  const kneeY = -0.46;
  pushCylinder(sketch.regions.junta, { center: [axisX, kneeY, 0], length: 0.08, radiusBottom: 0.042, radiusTop: 0.042, sides: sides(sketch, 6), axis: 'x' });
  pushFrustum(sketch.regions.acento, {
    center: [axisX, kneeY, 0.055],
    length: 0.08,
    bottom: [0.05, 0.03],
    top: [0.06, 0.02],
  });
  addPoint(sketch, 'joelho', [axisX, kneeY, 0], [1, 0, 0], true);

  const shinTop = -0.49;
  const shinBottom = -0.86;
  const shinW = (vespa ? 0.08 : 0.11) * bulk;
  pushFrustum(sketch.regions.placa, {
    center: [axisX, (shinTop + shinBottom) / 2, vespa ? -0.005 : 0.005],
    length: shinTop - shinBottom,
    bottom: [shinW * (vespa ? 0.7 : 1.05), shinW * (vespa ? 0.75 : 1.1)],
    top: [shinW, shinW * 1.1],
  });
  if (!vespa) {
    // Caneleira blindada na frente.
    pushBox(sketch.regions.placa, [axisX, -0.66, shinW * 0.55 + 0.01], [shinW * 0.8, 0.22, 0.02]);
  }
  for (let i = 0; i < level; i += 1) {
    pushBox(sketch.regions.acento, [axisX + shinW * 0.5 + 0.004, -0.56 - i * 0.06, 0], [0.008, 0.035, shinW * 0.6]);
  }
  if (level >= 3) {
    pushBox(sketch.regions.emissivo, [axisX, -0.3, thighW * 0.52 + 0.003], [0.012, 0.12, 0.006]);
  }

  pushBox(sketch.regions.junta, [axisX, -0.88, 0.01], [0.06, 0.04, 0.07]);
  const footLength = vespa ? 0.22 : 0.26;
  const footW = Math.min(0.13, (vespa ? 0.08 : 0.11) * bulk);
  pushFrustum(sketch.regions.placa, {
    center: [axisX, -0.925, 0.04],
    length: 0.05,
    bottom: [footW, footLength],
    top: [footW * 0.8, footLength * 0.7],
  });
  addPoint(sketch, 'pe', [axisX, -0.95, 0.04], [0, -1, 0]);
}

/** Mochila: origem no encaixe das costas, ocupa z <= 0. Propulsores apontam para -Y. */
export function buildBackpack(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const vespa = model.familia === 'vespa';
  const bulk = familyBulk(model.familia, model.peso);

  const packW = Math.min(0.3, 0.24 * bulk * rng.nextRange(0.96, 1.04));
  pushFrustum(sketch.regions.placa, {
    center: [0, -0.02, -0.07],
    length: 0.28,
    bottom: [packW * 0.85, 0.12],
    top: [packW, 0.13],
  });
  pushBox(sketch.regions.junta, [0, 0.02, -0.004], [packW * 0.5, 0.12, 0.008]);

  for (const [i, side] of [-1, 1].entries()) {
    const x = side * packW * 0.32;
    pushCylinder(sketch.regions.junta, { center: [x, -0.19, -0.09], length: 0.08, radiusBottom: 0.04, radiusTop: 0.03, sides: sides(sketch, 6), caps: false });
    // Bocal aberto (sem tampas) e o brilho fecha a ponta de baixo.
    pushCylinder(sketch.regions.emissivo, { center: [x, -0.235, -0.09], length: 0.01, radiusBottom: 0.032, radiusTop: 0.036, sides: sides(sketch, 6) });
    addPoint(sketch, `propulsor_${i + 1}`, [x, -0.24, -0.09], [0, -1, 0]);
  }

  if (vespa) {
    // Asas finas: silhueta de vespa.
    for (const side of [-1, 1]) {
      pushFrustum(sketch.regions.acento, {
        center: [side * (packW / 2 + 0.06), 0.06, -0.05],
        length: 0.2,
        bottom: [0.12, 0.012],
        top: [0.08, 0.012],
      });
    }
  } else {
    // Tanques laterais.
    for (const side of [-1, 1]) {
      pushCylinder(sketch.regions.acento, { center: [side * (packW / 2 + 0.035), -0.02, -0.08], length: 0.2, radiusBottom: 0.032, radiusTop: 0.032, sides: sides(sketch, 6) });
    }
  }
  if (level >= 2) {
    pushBox(sketch.regions.emissivo, [0, 0.06, -0.137], [packW * 0.4, 0.015, 0.006]);
  }
  addPoint(sketch, 'mochila', [0, 0, -0.14], [0, 0, -1], true);
}
