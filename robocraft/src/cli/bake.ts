// Gera exemplos em out/: robôs (GLB + receita JSON + miniatura PNG + LOD), peças do catálogo e uma folha de contato.
// Uso: npm run bake [-- seed]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { encodePngRgba } from '../core/encoding/png.ts';
import { exportPartGlb, exportRobotGlb, DEFAULT_PALETTE, ARCHETYPE_ACCENTS } from '../export/glb.ts';
import { partThumbnailPng, robotThumbnailPng, robotThumbnailRgba } from '../export/thumbnail.ts';
import { generatePart } from '../generators/part.ts';
import { buildRobot, recipeFromModel, rollRobot, type RobotRecipe } from '../generators/robot.ts';
import { PART_MODELS, findModel } from '../model/catalog.ts';
import { CHASSIS } from '../model/chassis.ts';
import type { Rarity, SlotId } from '../model/contract.ts';

const OUT = 'out';
const baseSeed = process.argv[2] ?? 'robocraft';

function fixed(nome: string, chassi: 'larga' | 'esguia', ids: Record<SlotId, string>, raridade: Rarity, seed: string): RobotRecipe {
  const pecas = {} as Record<SlotId, ReturnType<typeof recipeFromModel>>;
  for (const [slot, id] of Object.entries(ids) as [SlotId, string][]) {
    const model = findModel(id);
    if (!model) throw new Error(`Modelo ${id} não existe.`);
    pecas[slot] = recipeFromModel(model, `${seed}:${slot}`, raridade);
  }
  return { nome, chassi, pecas };
}

// Quatro robôs de vitrine, um por família de arma implementada.
const showcase: { recipe: RobotRecipe; accent: string }[] = [
  {
    recipe: fixed('Vespa Ferrão', 'esguia', { cabeca: 'VSP-CB', tronco: 'VSP-TR', bracoDireito: 'VSP-01-BD', bracoEsquerdo: 'VSP-02-BE', pernaDireita: 'VSP-PD', pernaEsquerda: 'VSP-PE', acessorio: 'VSP-AC' }, 'rara', `${baseSeed}-1`),
    accent: ARCHETYPE_ACCENTS.batedor,
  },
  {
    recipe: fixed('Couraça Revólver', 'larga', { cabeca: 'CRC-CB', tronco: 'CRC-TR', bracoDireito: 'CRC-02-BD', bracoEsquerdo: 'CRC-01-BE', pernaDireita: 'CRC-PD', pernaEsquerda: 'CRC-PE', acessorio: 'CRC-AC' }, 'avancada', `${baseSeed}-2`),
    accent: ARCHETYPE_ACCENTS.assalto,
  },
  {
    recipe: fixed('Vespa Enxame', 'esguia', { cabeca: 'VSP-CB', tronco: 'VSP-TR', bracoDireito: 'VSP-03-BD', bracoEsquerdo: 'VSP-04-BE', pernaDireita: 'VSP-PD', pernaEsquerda: 'VSP-PE', acessorio: 'VSP-AC' }, 'epica', `${baseSeed}-3`),
    accent: ARCHETYPE_ACCENTS.franco_atirador,
  },
  {
    recipe: fixed('Couraça Morteiro', 'larga', { cabeca: 'CRC-CB', tronco: 'CRC-TR', bracoDireito: 'CRC-03-BD', bracoEsquerdo: 'CRC-04-BE', pernaDireita: 'CRC-PD', pernaEsquerda: 'CRC-PE', acessorio: 'CRC-AC' }, 'lendaria', `${baseSeed}-4`),
    accent: ARCHETYPE_ACCENTS.colosso,
  },
];
for (let i = 1; i <= 4; i += 1) {
  showcase.push({ recipe: rollRobot(`${baseSeed}-selvagem-${i}`, i % 2 === 0 ? 'esguia' : 'larga', `Selvagem ${i}`), accent: DEFAULT_PALETTE.acento });
}

mkdirSync(join(OUT, 'robos'), { recursive: true });
mkdirSync(join(OUT, 'pecas'), { recursive: true });

const SHEET_CELL = 256;
const sheet = new Uint8ClampedArray(SHEET_CELL * showcase.length * SHEET_CELL * 4);
const background: [number, number, number, number] = [30, 33, 38, 255];

showcase.forEach(({ recipe, accent }, index) => {
  const palette = { ...DEFAULT_PALETTE, acento: accent };
  const slug = recipe.nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
  const robot = buildRobot(recipe);
  for (const d of robot.diagnostics) console.warn(`[${d.severity}] ${d.path}: ${d.message} ${d.hint}`);
  writeFileSync(join(OUT, 'robos', `${slug}.glb`), exportRobotGlb(robot, palette));
  writeFileSync(join(OUT, 'robos', `${slug}.json`), JSON.stringify(recipe, null, 2));
  writeFileSync(join(OUT, 'robos', `${slug}.png`), robotThumbnailPng(robot, { palette, size: 384 }));
  for (const lod of [1, 2] as const) {
    writeFileSync(join(OUT, 'robos', `${slug}.lod${lod}.glb`), exportRobotGlb(buildRobot(recipe, { lod }), palette));
  }
  const cell = robotThumbnailRgba(robot, { palette, size: SHEET_CELL, background });
  for (let y = 0; y < SHEET_CELL; y += 1) {
    sheet.set(cell.subarray(y * SHEET_CELL * 4, (y + 1) * SHEET_CELL * 4), (y * SHEET_CELL * showcase.length + index * SHEET_CELL) * 4);
  }
  const lods = [0, 1, 2].map((lod) => buildRobot(recipe, { lod: lod as 0 | 1 | 2 }).triangleCount).join(' / ');
  console.log(`${recipe.nome.padEnd(18)} ${robot.chassis.label.padEnd(15)} triângulos LOD0/1/2: ${lods}  hash ${robot.hash}`);
});
writeFileSync(join(OUT, 'folha-de-contato.png'), encodePngRgba(SHEET_CELL * showcase.length, SHEET_CELL, sheet));

for (const model of PART_MODELS) {
  const { part } = generatePart(recipeFromModel(model, `${baseSeed}:${model.id}`, 'rara'), CHASSIS.larga);
  if (!part) continue;
  writeFileSync(join(OUT, 'pecas', `${model.id}.glb`), exportPartGlb(part));
  writeFileSync(join(OUT, 'pecas', `${model.id}.png`), partThumbnailPng(part, { size: 192 }));
}
console.log(`Pronto: ${showcase.length} robôs e ${PART_MODELS.length} peças em ${OUT}/`);
