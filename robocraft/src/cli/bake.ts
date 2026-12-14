// Gera exemplos em out/: robôs (GLB + receita JSON + miniatura PNG, desenho e PBR + LOD), peças do catálogo e uma folha de contato.
// Uso: npm run bake [-- seed]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { encodePngRgba } from '../core/encoding/png.ts';
import { exportPartGlb, exportRobotGlb } from '../export/glb.ts';
import { partThumbnailPng, robotThumbnailPng, robotThumbnailRgba } from '../export/thumbnail.ts';
import { validateGlb } from '../export/validate-glb.ts';
import { generatePart } from '../generators/part.ts';
import { buildRobot, recipeFromModel, rollRobot, type RobotRecipe } from '../generators/robot.ts';
import { PART_MODELS, findModel, modelsFor } from '../model/catalog.ts';
import { CHASSIS } from '../model/chassis.ts';
import { VISUAL_FAMILIES, type Rarity, type SlotId } from '../model/contract.ts';
import { MOTIFS } from '../model/motifs.ts';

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

function assertValidGlb(label: string, glb: Uint8Array): void {
  const report = validateGlb(glb);
  if (!report.valid) {
    const details = report.issues.map((i) => `[${i.code}] ${i.path}: ${i.message}`).join('\n  ');
    throw new Error(`Falha na validação GLB de ${label}:\n  ${details}`);
  }
}

// Um robô de vitrine por motivo (família), com a arma de assinatura no braço direito, e três selvagens.
const SHOWCASE_RARITY: readonly Rarity[] = ['comum', 'avancada', 'rara', 'epica', 'lendaria'];
const showcase: { recipe: RobotRecipe }[] = VISUAL_FAMILIES.map((familia, i) => {
  const pick = (slot: SlotId, index = 0): string => {
    const options = modelsFor(slot).filter((m) => m.familia === familia);
    const model = options[index % options.length];
    if (!model) throw new Error(`Sem peça de ${slot} para ${familia}.`);
    return model.id;
  };
  const m = MOTIFS[familia];
  const ids: Record<SlotId, string> = {
    cabeca: pick('cabeca'),
    tronco: pick('tronco'),
    bracoDireito: pick('bracoDireito'),
    bracoEsquerdo: pick('bracoEsquerdo', 1),
    pernaDireita: pick('pernaDireita'),
    pernaEsquerda: pick('pernaEsquerda'),
    acessorio: pick('acessorio'),
  };
  const rarity = SHOWCASE_RARITY[i % SHOWCASE_RARITY.length] ?? 'rara';
  return { recipe: fixed(m.nome, m.esguio ? 'esguia' : 'larga', ids, rarity, `${baseSeed}-${familia}`) };
});
for (let i = 1; i <= 3; i += 1) {
  const recipe = rollRobot(`${baseSeed}-selvagem-${i}`, i % 2 === 0 ? 'esguia' : 'larga', `Selvagem ${i}`);
  showcase.push({ recipe });
}

mkdirSync(join(OUT, 'robos'), { recursive: true });
mkdirSync(join(OUT, 'pecas'), { recursive: true });

const SHEET_CELL = 256;
const sheet = new Uint8ClampedArray(SHEET_CELL * showcase.length * SHEET_CELL * 4);
const background: [number, number, number, number] = [30, 33, 38, 255];
let validatedGlbs = 0;

showcase.forEach(({ recipe }, index) => {
  const slug = recipe.nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
  const robot = buildRobot(recipe);
  for (const d of robot.diagnostics) console.warn(`[${d.severity}] ${d.path}: ${d.message} ${d.hint}`);
  const glb0 = exportRobotGlb(robot);
  assertValidGlb(`robos/${slug}.glb`, glb0);
  validatedGlbs += 1;
  writeFileSync(join(OUT, 'robos', `${slug}.glb`), glb0);
  writeFileSync(join(OUT, 'robos', `${slug}.json`), JSON.stringify(recipe, null, 2));
  writeFileSync(join(OUT, 'robos', `${slug}.png`), robotThumbnailPng(robot, { size: 384 }));
  writeFileSync(join(OUT, 'robos', `${slug}.pbr.png`), robotThumbnailPng(robot, { size: 384, style: 'pbr' }));
  for (const lod of [1, 2] as const) {
    const glbLod = exportRobotGlb(buildRobot(recipe, { lod }));
    assertValidGlb(`robos/${slug}.lod${lod}.glb`, glbLod);
    validatedGlbs += 1;
    writeFileSync(join(OUT, 'robos', `${slug}.lod${lod}.glb`), glbLod);
  }
  const cell = robotThumbnailRgba(robot, { size: SHEET_CELL, background });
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
  const partGlb = exportPartGlb(part);
  assertValidGlb(`pecas/${model.id}.glb`, partGlb);
  validatedGlbs += 1;
  writeFileSync(join(OUT, 'pecas', `${model.id}.glb`), partGlb);
  writeFileSync(join(OUT, 'pecas', `${model.id}.png`), partThumbnailPng(part, { size: 192 }));
}
console.log(`Pronto: ${showcase.length} robôs e ${PART_MODELS.length} peças em ${OUT}/ (${validatedGlbs} GLBs validados com sucesso)`);
