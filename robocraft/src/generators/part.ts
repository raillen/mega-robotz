// Ponto de entrada: receita de peça -> peça gerada + diagnósticos.
// Fluxo: valida a receita, desenha na convenção do lado esquerdo, espelha se for lado direito,
// confere envelope, pontos obrigatórios e orçamento de triângulos.

import {
  computeBounds,
  finalizeMesh,
  hashMeshes,
  mirrorMeshX,
  scaleMesh,
  triangleCount,
} from '../core/geometry/mesh.ts';
import { createComponentRng } from '../core/random/prng.ts';
import { findModel } from '../model/catalog.ts';
import { boundsInside, slotEnvelope, slotSide, type ChassisSpec } from '../model/chassis.ts';
import {
  MATERIAL_REGIONS,
  RARITIES,
  type Diagnostic,
  type GeneratedPart,
  type MaterialRegion,
  type MeshData,
  type NamedPoint,
  type PartRecipe,
  type SlotId,
} from '../model/contract.ts';
import {
  effectiveArmMode,
  effectiveFootType,
  effectiveLegLocomotion,
  hasHeadOverrides,
  type RobotCustomization,
} from '../model/customization.ts';
import { requiredPointIds, WEAPON_SPECS } from '../model/weapons.ts';
import { buildArm } from './parts/arm.ts';
import { buildBackpack, buildHead, buildLeg, buildTorso } from './parts/body.ts';
import { createSketch, rarityLevel, type Lod } from './sketch.ts';
import {
  applyArmWeaponCustomTransform,
  buildCustomArm,
  hasArmWeaponTransform,
  snapshotSketchMarks,
} from './subparts/arm-modes.ts';
import { buildCustomHead } from './subparts/head-custom.ts';
import { buildCustomLeg } from './subparts/legs-feet.ts';
import { buildBodyPlanTorso } from './subparts/torso-plans.ts';
import {
  buildBlade,
  buildCannon,
  buildConeWeapon,
  buildGatling,
  buildGun,
  buildImpact,
  buildLaser,
  buildMissilePod,
  buildShieldWeapon,
  buildSupportWeapon,
} from './weapons/arm-weapons.ts';

/** Versão atual do gerador. Mudou a forma? Suba a versão: receitas antigas guardam a versão com que nasceram. */
export const GENERATOR_VERSION = 7;

/**
 * Alerta de triângulos por encaixe (LOD0). Na versão 5 deixou de ser teto: a forma lisa, de brinquedo moldado,
 * vem antes da conta. O número só pega peça que explodiu por engano (10 a 20 vezes o normal). O teto de verdade
 * ficou no LOD2, o que a câmera longe usa.
 */
export const TRIANGLE_BUDGET: Readonly<Record<SlotId, number>> = {
  cabeca: 9000,
  tronco: 12000,
  bracoDireito: 14000,
  bracoEsquerdo: 14000,
  pernaDireita: 12000,
  pernaEsquerda: 12000,
  acessorio: 9000,
};

export interface PartResult {
  readonly part?: GeneratedPart;
  readonly diagnostics: readonly Diagnostic[];
}

function diag(severity: Diagnostic['severity'], code: string, message: string, hint: string, path: string): Diagnostic {
  return { severity, code, message, hint, path };
}

/** Confere a receita sem gerar nada. Erros aqui impedem a geração. */
export function checkRecipe(recipe: PartRecipe): Diagnostic[] {
  const path = `pecas.${recipe.encaixe}`;
  const out: Diagnostic[] = [];
  const model = findModel(recipe.modelo);
  if (!model) {
    out.push(diag('erro', 'modelo_desconhecido', `O modelo "${recipe.modelo}" não existe na tabela.`, 'Use um id de src/model/catalog.ts.', `${path}.modelo`));
    return out;
  }
  if (model.encaixe !== recipe.encaixe) {
    out.push(diag('erro', 'encaixe_errado', `O modelo ${model.id} é de ${model.encaixe}, não de ${recipe.encaixe}.`, 'Troque o modelo ou o encaixe.', `${path}.encaixe`));
  }
  if (model.familia !== recipe.familia || model.categoria !== recipe.categoria || model.montagem !== recipe.montagem) {
    out.push(diag('erro', 'receita_diverge_do_modelo', `A receita não bate com o modelo ${model.id} (família, categoria ou montagem).`, 'Monte a receita com recipeFromModel().', path));
  }
  if (recipe.versaoGerador > GENERATOR_VERSION) {
    out.push(diag('erro', 'versao_futura', `A receita pede a versão ${recipe.versaoGerador} do gerador, e esta é a ${GENERATOR_VERSION}.`, 'Atualize o RoboCraft.', `${path}.versaoGerador`));
  }
  if (recipe.categoria !== 'nenhuma') {
    const spec = WEAPON_SPECS[recipe.categoria];
    if (!spec.slots.includes(recipe.encaixe)) {
      out.push(diag('erro', 'encaixe_nao_aceita_arma', `${spec.label} não monta em ${recipe.encaixe}.`, `Encaixes aceitos: ${spec.slots.join(', ')}.`, `${path}.categoria`));
    }
    if (recipe.montagem === 'nenhuma' || !spec.mounts.includes(recipe.montagem)) {
      out.push(diag('erro', 'montagem_invalida', `${spec.label} não aceita a montagem "${recipe.montagem}".`, `Montagens aceitas: ${spec.mounts.join(', ')}.`, `${path}.montagem`));
    }
    if (!spec.implemented) {
      out.push(diag('erro', 'familia_sem_gerador', `A família ${spec.label} ainda não tem gerador.`, 'Escolha uma categoria de arma suportada.', `${path}.categoria`));
    }
  }
  return out;
}

function mirrorPoint(point: NamedPoint): NamedPoint {
  return {
    id: point.id,
    position: [-point.position[0], point.position[1], point.position[2]],
    direction: [-point.direction[0], point.direction[1], point.direction[2]],
  };
}

export interface PartOptions {
  /** 0 = perto, 2 = longe. Menos lados nos cilindros e menos detalhe de raridade. Padrão 0. */
  readonly lod?: Lod;
  /** Personalização profunda opcional (planos corporais, cabeça, braço-arma, pés animais). */
  readonly customization?: RobotCustomization;
  /** Suprime a malha legada de `acessorio` quando a cauda/dorso/asas já estão montados nos sockets anatômicos. */
  readonly suppressAccessory?: boolean;
}

export function generatePart(recipe: PartRecipe, chassis: ChassisSpec, options: PartOptions = {}): PartResult {
  const diagnostics = checkRecipe(recipe);
  if (diagnostics.some((d) => d.severity === 'erro')) return { diagnostics };
  const model = findModel(recipe.modelo);
  if (!model) return { diagnostics };

  const path = `pecas.${recipe.encaixe}`;
  const rng = (component: string) => createComponentRng(recipe.seed, recipe.modelo, recipe.versaoGerador, component);
  const lod = options.lod ?? 0;
  const sketch = createSketch(lod);
  // No LOD mais baixo a raridade "desce" de nível só no detalhe; a receita continua a mesma.
  const detail = RARITIES[Math.max(0, RARITIES.indexOf(recipe.raridade) - lod)] ?? 'comum';
  const level = rarityLevel(detail);
  const custom = options.customization;
  let usedCustomGeometry = false;
  let replacedArmWeapon = false;

  switch (recipe.encaixe) {
    case 'cabeca':
      if (custom && hasHeadOverrides(custom.cabeca)) {
        buildCustomHead(sketch, { model, rarity: detail, rng: rng('cabeca') }, custom.cabeca);
        usedCustomGeometry = true;
        replacedArmWeapon = true;
      } else {
        buildHead(sketch, { model, rarity: detail, rng: rng('cabeca') });
      }
      break;
    case 'tronco':
      if (custom && custom.tronco.plano !== 'humanoide') {
        buildBodyPlanTorso(sketch, { model, rarity: detail, rng: rng('tronco') }, custom.tronco);
        usedCustomGeometry = true;
      } else {
        buildTorso(sketch, { model, rarity: detail, rng: rng('tronco') });
      }
      break;
    case 'pernaDireita':
    case 'pernaEsquerda': {
      const effLoc = custom ? effectiveLegLocomotion(custom) : 'padrao';
      const effFoot = custom ? effectiveFootType(custom) : 'padrao';
      if (custom && (effLoc !== 'padrao' || effFoot !== 'padrao')) {
        buildCustomLeg(
          sketch,
          { model, rarity: detail, rng: rng('perna') },
          effLoc === 'padrao' ? 'bipede' : effLoc,
          effFoot,
          custom.pernas,
          custom.tronco.segmentosColuna,
          custom.tronco.plano,
          recipe.encaixe === 'pernaDireita' ? 'direita' : 'esquerda',
        );
        usedCustomGeometry = true;
      } else {
        buildLeg(sketch, { model, rarity: detail, rng: rng('perna') });
      }
      break;
    }
    case 'acessorio':
      if (!options.suppressAccessory) {
        buildBackpack(sketch, { model, rarity: detail, rng: rng('mochila') });
      } else {
        usedCustomGeometry = true;
        replacedArmWeapon = true;
      }
      break;
    case 'bracoDireito':
    case 'bracoEsquerdo': {
      const effMode = custom ? effectiveArmMode(custom, recipe.encaixe) : 'padrao';
      const armCfg = custom ? (recipe.encaixe === 'bracoDireito' ? custom.bracoDireito : custom.bracoEsquerdo) : undefined;
      const handType = armCfg?.mao ?? 'padrao';
      if (custom && (effMode !== 'padrao' || handType === 'macaco' || handType === 'pinca')) {
        const mode = effMode === 'padrao' ? 'membro' : effMode;
        const foot = effectiveFootType(custom);
        buildCustomArm(
          sketch,
          { model, rarity: detail, rng: rng('braco'), replaceHand: mode !== 'membro' },
          mode,
          handType,
          -0.72,
          foot,
          armCfg,
        );
        usedCustomGeometry = true;
        replacedArmWeapon = true;
      } else {
        const replaceHand = recipe.montagem === 'mao';
        const arm = buildArm(sketch, { model, rarity: detail, rng: rng('braco'), replaceHand });
        const weaponMarks = snapshotSketchMarks(sketch);
        const weaponOptions = { model, mount: recipe.montagem === 'nenhuma' ? 'mao' : recipe.montagem, level, rng: rng('arma') } as const;
        if (recipe.categoria === 'lamina') buildBlade(sketch, arm, weaponOptions);
        else if (recipe.categoria === 'tiro') buildGun(sketch, arm, weaponOptions);
        else if (recipe.categoria === 'explosivo') buildMissilePod(sketch, arm, weaponOptions);
        else if (recipe.categoria === 'optico') buildLaser(sketch, arm, weaponOptions);
        else if (recipe.categoria === 'rajada') buildGatling(sketch, arm, weaponOptions);
        else if (recipe.categoria === 'impacto') buildImpact(sketch, arm, weaponOptions);
        else if (recipe.categoria === 'canhao') buildCannon(sketch, arm, weaponOptions);
        else if (recipe.categoria === 'cone') buildConeWeapon(sketch, arm, weaponOptions);
        else if (recipe.categoria === 'defesa') buildShieldWeapon(sketch, arm, weaponOptions);
        else if (recipe.categoria === 'suporte') buildSupportWeapon(sketch, arm, weaponOptions);
        if (armCfg && hasArmWeaponTransform(armCfg)) {
          applyArmWeaponCustomTransform(sketch, weaponMarks, [arm.axisX, arm.wristY, arm.forearmCenterZ], armCfg);
          usedCustomGeometry = true;
        }
      }
      break;
    }
  }

  // Malhas finais: escala da armação, depois espelho para o lado direito.
  const mirror = slotSide(recipe.encaixe) === 'direita';
  const [sx, sz] = chassis.bulk;
  const regions: Partial<Record<MaterialRegion, MeshData>> = {};
  for (const region of MATERIAL_REGIONS) {
    const builder = sketch.regions[region];
    if (builder.indices.length === 0) continue;
    let mesh = finalizeMesh(builder);
    if (sx !== 1 || sz !== 1) mesh = scaleMesh(mesh, [sx, 1, sz]);
    if (mirror) mesh = mirrorMeshX(mesh);
    regions[region] = mesh;
  }
  const scaledPoints = sketch.points.map((p): NamedPoint => ({
    id: p.id,
    position: [p.position[0] * sx, p.position[1], p.position[2] * sz],
    direction: p.direction,
  }));
  const points = mirror ? scaledPoints.map(mirrorPoint) : scaledPoints;

  const meshes = MATERIAL_REGIONS.flatMap((region) => {
    const mesh = regions[region];
    return mesh ? [mesh] : [];
  });
  const bounds = computeBounds(meshes);
  const tris = meshes.reduce((sum, mesh) => sum + triangleCount(mesh), 0);
  const out: Diagnostic[] = [...diagnostics];

  // Regra 1: a peça padrão do catálogo cabe no envelope do encaixe humanoide.
  if (!usedCustomGeometry) {
    const envelope = slotEnvelope(recipe.encaixe, chassis);
    if (!boundsInside(bounds, envelope)) {
      out.push(diag('erro', 'fora_do_envelope', `A peça ${model.id} sai do envelope de ${recipe.encaixe}.`, 'Reduza a peça ou revise os limites em chassis.ts.', `${path}.geometria`));
    }
  }
  // Regra 2: pontos nomeados obrigatórios existem (quando a arma do braço não foi substituída por modo custom).
  if (recipe.categoria !== 'nenhuma' && !replacedArmWeapon) {
    const ids = new Set(points.map((p) => p.id));
    for (const id of requiredPointIds(recipe.categoria, model.municao || 4)) {
      if (!ids.has(id)) {
        out.push(diag('erro', 'ponto_obrigatorio_ausente', `Falta o ponto "${id}" na peça ${model.id}.`, 'Sem ele a animação não sabe de onde sai o ataque.', `${path}.pontos`));
      }
    }
  }
  // Regra 3: orçamento de triângulos (folga maior para módulos multi-pernas aranha/centopeia).
  const budget = usedCustomGeometry ? TRIANGLE_BUDGET[recipe.encaixe] * 2 : TRIANGLE_BUDGET[recipe.encaixe];
  if (tris > budget) {
    out.push(diag('aviso', 'acima_do_orcamento', `A peça ${model.id} tem ${tris} triângulos (limite ${budget}).`, 'Reduza lados de cilindros ou detalhes de raridade.', `${path}.triangulos`));
  }

  const part: GeneratedPart = {
    recipe,
    regions,
    points,
    bounds,
    triangleCount: tris,
    hash: hashMeshes(meshes),
    damage: { sparkPointIds: sketch.sparks, detachRegion: 'acento' },
  };
  return { part, diagnostics: out };
}
