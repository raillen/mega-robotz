// Miniatura em software: rasterizador com z-buffer, câmera isométrica e sombreamento suave (Gouraud por pixel)
// com brilho especular forte, como plástico pintado do Medarot R (PS1).
// No estilo 'pbr' a miniatura lê os mesmos mapas assados do visualizador (core/materials/recipes.ts):
// cor, normal, rugosidade e metal, com reflexo de um estúdio simples e tom ACES. É uma aproximação do
// MeshPhysicalMaterial, boa para conferir os materiais sem navegador.
// Não usa WebGL, então roda em Node (CLI, testes).

import { encodePngRgba } from '../core/encoding/png.ts';
import { normalize, rotateMesh, scaleMesh } from '../core/geometry/mesh.ts';
import type { PaintPattern } from '../core/materials/atlas.ts';
import { bakeRegionMaps, clearcoatFor, MATERIAL_TILE_METERS, type MaterialMaps } from '../core/materials/recipes.ts';
import type { Finish } from '../model/appearance.ts';
import { MATERIAL_REGIONS, type GeneratedPart, type MaterialRegion, type MeshData, type Palette, type SlotId, type Vec3 } from '../model/contract.ts';
import { MOTIFS } from '../model/motifs.ts';
import type { Robot } from '../generators/robot.ts';

export interface ThumbnailOptions {
  readonly size?: number;
  /** Só para miniatura de peça: troca as cores de fábrica da família. O robô usa as cores da própria aparência. */
  readonly palette?: Palette;
  /** Direção da câmera para a cena. Padrão: isométrica vinda da frente-direita, de cima. */
  readonly viewDirection?: Vec3;
  readonly background?: readonly [number, number, number, number];
  /** Sombra redonda no chão, embaixo do robô. Padrão: ligada no robô, desligada na peça avulsa. */
  readonly groundShadow?: boolean;
  /** 'desenho' (padrão): cor chapada com contorno. 'pbr': mapas assados, reflexo de estúdio e tom ACES. */
  readonly style?: 'desenho' | 'pbr';
}

const MAP_CACHE = new Map<string, MaterialMaps>();
const PBR_MAP_SIZE = 128;
/** A miniatura não tem mipmap: lê os mapas reduzidos por média para o ruído fino não virar chuvisco. */
const PBR_THUMB_MAP_SIZE = 32;

function shrink(data: Uint8ClampedArray, size: number, to: number): Uint8ClampedArray {
  const step = size / to;
  const out = new Uint8ClampedArray(to * to * 4);
  for (let y = 0; y < to; y += 1) {
    for (let x = 0; x < to; x += 1) {
      for (let c = 0; c < 4; c += 1) {
        let sum = 0;
        for (let sy = 0; sy < step; sy += 1) for (let sx = 0; sx < step; sx += 1) sum += data[((y * step + sy) * size + x * step + sx) * 4 + c] ?? 0;
        out[(y * to + x) * 4 + c] = sum / (step * step);
      }
    }
  }
  return out;
}

function mapsFor(
  region: MaterialRegion,
  hex: string,
  finish: Finish,
  paintPattern: PaintPattern = 'solido',
  accentHex?: string,
): MaterialMaps {
  const patKey = region === 'placa' && paintPattern !== 'solido' ? `${paintPattern}|${(accentHex ?? '').toUpperCase()}` : 'solido';
  const key = `${region}|${hex}|${finish}|${patKey}`;
  let maps = MAP_CACHE.get(key);
  if (!maps) {
    const full = bakeRegionMaps(region, finish, hex, 1, PBR_MAP_SIZE, 'padrao', undefined, paintPattern, accentHex);
    const to = PBR_THUMB_MAP_SIZE;
    maps = {
      size: to,
      baseColor: shrink(full.baseColor, full.size, to),
      normal: shrink(full.normal, full.size, to),
      metallicRoughness: shrink(full.metallicRoughness, full.size, to),
      roughnessDetail: shrink(full.roughnessDetail, full.size, to),
    };
    MAP_CACHE.set(key, maps);
  }
  return maps;
}

const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linearToSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
/** Curva ACES de Narkowicz, a mesma família do ACESFilmicToneMapping do three.js. */
const aces = (x: number): number => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));

/** Estúdio do visualizador resumido em uma função da altura do reflexo: teto claro, faixa de horizonte, chão escuro. */
function studio(ry: number): number {
  const ceiling = ry > 0.55 ? 1.6 * (ry - 0.55) / 0.45 : 0;
  const horizon = Math.exp(-((ry - 0.02) * (ry - 0.02)) / 0.004) * 0.9;
  const dome = ry > 0 ? 0.16 + 0.1 * ry : 0.08;
  return dome + horizon + ceiling;
}

interface ColoredMesh {
  readonly mesh: MeshData;
  readonly offset: Vec3;
  readonly scale: Vec3;
  readonly region: MaterialRegion;
  readonly color: string;
  readonly accentColor?: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function worldPoint(mesh: MeshData, i: number, offset: Vec3, scale: Vec3): Vec3 {
  return [
    (mesh.positions[i * 3] ?? 0) * scale[0] + offset[0],
    (mesh.positions[i * 3 + 1] ?? 0) * scale[1] + offset[1],
    (mesh.positions[i * 3 + 2] ?? 0) * scale[2] + offset[2],
  ];
}

function render(
  meshes: readonly ColoredMesh[],
  options: ThumbnailOptions,
  finish: Finish = 'acetinado',
  groundShadow = false,
  paintPattern: PaintPattern = 'solido',
): Uint8ClampedArray {
  const pbr = options.style === 'pbr';
  const size = options.size ?? 256;
  const scale = 2; // supersampling 2×2
  const W = size * scale;
  const d = normalize(options.viewDirection ?? [-1, -0.75, -1]);
  const right = normalize(cross(d, [0, 1, 0]));
  const up = cross(right, d);
  const light = normalize([0.35, 1, 0.55]);

  // Projeção e enquadramento.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { mesh, offset, scale: meshScale } of meshes) {
    for (let i = 0; i < mesh.positions.length / 3; i += 1) {
      const p = worldPoint(mesh, i, offset, meshScale);
      const sx = dot(p, right);
      const sy = dot(p, up);
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
  }
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const margin = W * 0.08;
  const k = (W - margin * 2) / span;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const toScreen = (p: Vec3): Vec3 => [W / 2 + (dot(p, right) - cx) * k, W / 2 - (dot(p, up) - cy) * k, dot(p, d)];

  const depth = new Float32Array(W * W).fill(Infinity);
  const color = new Uint8ClampedArray(W * W * 4);

  // Brilho do acabamento: plástico pintado com reflexo branco bem marcado (a leitura das referências do Medarot R).
  const gloss = finish === 'metalico' ? { spec: 0.75, power: 40 } : finish === 'fosco' ? { spec: 0.16, power: 10 } : { spec: 0.5, power: 26 };
  const half = normalize([light[0] - d[0], light[1] - d[1], light[2] - d[2]]);
  const fill = normalize([-0.6, 0.2, -0.3]);
  for (const { mesh, offset, region, color: hex, accentColor, scale: meshScale } of meshes) {
    const base = hexToRgb(hex);
    const maps = pbr ? mapsFor(region, hex, finish, paintPattern, accentColor) : null;
    const coat = clearcoatFor(finish, region);
    // A junta (Tinpet) é metal cinza: brilho mais duro que a carcaça.
    const g = region === 'junta' ? { spec: Math.max(gloss.spec, 0.55), power: 34 } : gloss;
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const ia = mesh.indices[t] ?? 0;
      const ib = mesh.indices[t + 1] ?? 0;
      const ic = mesh.indices[t + 2] ?? 0;
      const vertexNormal = (i: number): Vec3 =>
        normalize([
          (mesh.normals[i * 3] ?? 0) / meshScale[0],
          (mesh.normals[i * 3 + 1] ?? 0) / meshScale[1],
          (mesh.normals[i * 3 + 2] ?? 0) / meshScale[2],
        ]);
      const world = (i: number): Vec3 => worldPoint(mesh, i, offset, meshScale);
      const wa = world(ia);
      const wb = world(ib);
      const wc = world(ic);
      // Face de costas pela normal geométrica: com normais suaves, a do vértice não decide sozinha.
      const faceNormal = cross([wb[0] - wa[0], wb[1] - wa[1], wb[2] - wa[2]], [wc[0] - wa[0], wc[1] - wa[1], wc[2] - wa[2]]);
      if (dot(faceNormal, d) >= 0) continue;
      const a = toScreen(wa);
      const b = toScreen(wb);
      const c = toScreen(wc);
      const na = vertexNormal(ia);
      const nb = vertexNormal(ib);
      const nc = vertexNormal(ic);
      // Luz por pixel com a normal interpolada: formas arredondadas ganham degradê contínuo e um reflexo.
      const shade = (w0: number, w1: number, w2: number): readonly [number, number] => {
        if (region === 'emissivo') return [1.08, 0];
        const n = normalize([
          na[0] * w0 + nb[0] * w1 + nc[0] * w2,
          na[1] * w0 + nb[1] * w1 + nc[1] * w2,
          na[2] * w0 + nb[2] * w1 + nc[2] * w2,
        ]);
        const lambert = Math.max(0, dot(n, light));
        const back = Math.max(0, dot(n, fill));
        const spec = Math.pow(Math.max(0, dot(n, half)), g.power) * g.spec;
        return [0.34 + 0.78 * lambert + 0.18 * back, spec * 255];
      };
      // PBR aproximado: textura pela UV (projeção de caixa em metros), normal do mapa no eixo da caixa,
      // difuso de Lambert, brilho de Blinn-Phong pela rugosidade, Fresnel de Schlick e reflexo do estúdio.
      const uv = (i: number): readonly [number, number] => [(mesh.uvs[i * 2] ?? 0) / MATERIAL_TILE_METERS, (mesh.uvs[i * 2 + 1] ?? 0) / MATERIAL_TILE_METERS];
      const ua = uv(ia);
      const ub = uv(ib);
      const uc = uv(ic);
      const shadePbr = (m: MaterialMaps, w0: number, w1: number, w2: number): readonly [number, number, number] => {
        const u = ua[0] * w0 + ub[0] * w1 + uc[0] * w2;
        const v = ua[1] * w0 + ub[1] * w1 + uc[1] * w2;
        const tx = ((Math.floor(u * m.size) % m.size) + m.size) % m.size;
        const ty = ((Math.floor(v * m.size) % m.size) + m.size) % m.size;
        const t = (ty * m.size + tx) * 4;
        const albedo: Vec3 = [srgbToLinear((m.baseColor[t] ?? 0) / 255), srgbToLinear((m.baseColor[t + 1] ?? 0) / 255), srgbToLinear((m.baseColor[t + 2] ?? 0) / 255)];
        if (region === 'emissivo') return [linearToSrgb(aces(albedo[0] * 1.9)) * 255, linearToSrgb(aces(albedo[1] * 1.9)) * 255, linearToSrgb(aces(albedo[2] * 1.9)) * 255];
        const rough = Math.max(0.05, (m.metallicRoughness[t + 1] ?? 128) / 255);
        const metal = (m.metallicRoughness[t + 2] ?? 0) / 255;
        let n = normalize([na[0] * w0 + nb[0] * w1 + nc[0] * w2, na[1] * w0 + nb[1] * w1 + nc[1] * w2, na[2] * w0 + nb[2] * w1 + nc[2] * w2]);
        // Eixos da projeção de caixa (geometry/mesh.ts): x domina -> (z, y); y domina -> (x, z); z domina -> (x, y).
        const ax = Math.abs(n[0]);
        const ay = Math.abs(n[1]);
        const az = Math.abs(n[2]);
        const tangent: Vec3 = ax >= ay && ax >= az ? [0, 0, 1] : [1, 0, 0];
        const bitangent: Vec3 = ax >= ay && ax >= az ? [0, 1, 0] : ay >= az ? [0, 0, 1] : [0, 1, 0];
        const mx = ((m.normal[t] ?? 128) / 255) * 2 - 1;
        const my = ((m.normal[t + 1] ?? 128) / 255) * 2 - 1;
        const mz = ((m.normal[t + 2] ?? 255) / 255) * 2 - 1;
        n = normalize([tangent[0] * mx + bitangent[0] * my + n[0] * mz, tangent[1] * mx + bitangent[1] * my + n[1] * mz, tangent[2] * mx + bitangent[2] * my + n[2] * mz]);
        const view: Vec3 = [-d[0], -d[1], -d[2]];
        const nv = Math.max(0, dot(n, view));
        const lambert = Math.max(0, dot(n, light));
        const back = Math.max(0, dot(n, fill));
        const power = Math.min(400, 2 / Math.max(0.002, rough * rough * rough * rough) - 2);
        const blinn = Math.pow(Math.max(0, dot(n, half)), power) * ((power + 8) / 25) * lambert;
        const reflectY = 2 * nv * n[1] - view[1];
        const fresnel = Math.pow(1 - nv, 5);
        const env = studio(reflectY);
        const out: [number, number, number] = [0, 0, 0];
        for (let c = 0; c < 3; c += 1) {
          const alb = albedo[c] ?? 0;
          const f0 = 0.04 * (1 - metal) + alb * metal;
          const f = f0 + (1 - f0) * fresnel * (1 - rough);
          const diffuse = alb * (1 - metal) * (0.1 + 1.25 * lambert + 0.2 * back + 0.1 * (n[1] * 0.5 + 0.5));
          const glossy = f * (blinn * 1.6 + env * (1 - rough * 0.85)) + metal * alb * 0.08;
          const coatSpec = coat.clearcoat * (0.04 + 0.96 * fresnel) * (Math.pow(Math.max(0, dot(n, half)), 120) * 6 * lambert + env * 0.6);
          out[c] = linearToSrgb(aces((diffuse + glossy + coatSpec) * 1.05)) * 255;
        }
        return out;
      };
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
      const x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
      const y1 = Math.min(W - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-9) continue;
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          const px = x + 0.5;
          const py = y + 0.5;
          const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
          const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0 * a[2] + w1 * b[2] + w2 * c[2];
          const index = y * W + x;
          if (z >= (depth[index] ?? Infinity)) continue;
          depth[index] = z;
          if (maps) {
            const rgb = shadePbr(maps, w0, w1, w2);
            color[index * 4] = rgb[0];
            color[index * 4 + 1] = rgb[1];
            color[index * 4 + 2] = rgb[2];
            color[index * 4 + 3] = 255;
            continue;
          }
          const [k, spec] = shade(w0, w1, w2);
          color[index * 4] = Math.min(255, base[0] * k + spec);
          color[index * 4 + 1] = Math.min(255, base[1] * k + spec);
          color[index * 4 + 2] = Math.min(255, base[2] * k + spec);
          color[index * 4 + 3] = 255;
        }
      }
    }
  }

  // Sombra no chão: cada pixel vazio é levado de volta ao plano y = 0 e escurece dentro de uma elipse sob os pés.
  // Assenta o robô no cartão sem custo de luz de verdade (mesma ideia da sombra redonda da cena 3D).
  if (groundShadow) {
    const det = right[0] * up[2] - right[2] * up[0];
    if (Math.abs(det) > 1e-3) {
      for (let y = 0; y < W; y += 1) {
        for (let x = 0; x < W; x += 1) {
          const index = y * W + x;
          if ((color[index * 4 + 3] ?? 0) > 0) continue;
          const sr = (x + 0.5 - W / 2) / k + cx;
          const su = (W / 2 - (y + 0.5)) / k + cy;
          const gx = (sr * up[2] - su * right[2]) / det;
          const gz = (right[0] * su - up[0] * sr) / det;
          const dist = Math.hypot(gx / 0.34, (gz - 0.02) / 0.24);
          if (dist >= 1) continue;
          const t = Math.min(1, Math.max(0, (dist - 0.35) / 0.65));
          const alpha = 0.38 * (1 - t * t * (3 - 2 * t));
          color[index * 4] = 15;
          color[index * 4 + 1] = 23;
          color[index * 4 + 2] = 42;
          color[index * 4 + 3] = Math.round(alpha * 255);
        }
      }
    }
  }

  // Contorno: escurece pixels na borda da silhueta ou onde a profundidade salta (lê bem de longe).
  // No PBR o contorno sai, como no visualizador.
  const outlined = new Uint8ClampedArray(color);
  const jump = 0.06;
  for (let y = 1; y < (pbr ? 0 : W - 1); y += 1) {
    for (let x = 1; x < W - 1; x += 1) {
      const i = y * W + x;
      const z = depth[i] ?? Infinity;
      if (!Number.isFinite(z)) continue;
      let edge = false;
      for (const n of [i - 1, i + 1, i - W, i + W]) {
        const zn = depth[n] ?? Infinity;
        if (!Number.isFinite(zn) || zn - z > jump) edge = true;
      }
      if (edge) {
        outlined[i * 4] = 24;
        outlined[i * 4 + 1] = 26;
        outlined[i * 4 + 2] = 30;
      }
    }
  }

  // Reduz 2×2 -> 1 (antisserrilhado) e aplica o fundo.
  const bg = options.background ?? [0, 0, 0, 0];
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const acc = [0, 0, 0, 0];
      for (let sy = 0; sy < scale; sy += 1) {
        for (let sx = 0; sx < scale; sx += 1) {
          const i = ((y * scale + sy) * W + (x * scale + sx)) * 4;
          const alpha = (outlined[i + 3] ?? 0) / 255;
          for (let c = 0; c < 3; c += 1) acc[c] = (acc[c] ?? 0) + (outlined[i + c] ?? 0) * alpha + (bg[c] ?? 0) * (1 - alpha);
          acc[3] = (acc[3] ?? 0) + Math.max(alpha * 255, bg[3] ?? 0);
        }
      }
      const o = (y * size + x) * 4;
      const samples = scale * scale;
      const a = (acc[3] ?? 0) / samples;
      for (let c = 0; c < 3; c += 1) {
        // Desfaz a mistura com o fundo transparente para não escurecer a borda.
        const value = (acc[c] ?? 0) / samples;
        out[o + c] = (bg[3] ?? 0) === 0 && a > 0 ? value * (255 / a) : value;
      }
      out[o + 3] = a;
    }
  }
  return out;
}

/** RGBA cru (size × size × 4), para compor folhas de contato. */
export function robotThumbnailRgba(robot: Robot, options: ThumbnailOptions = {}): Uint8ClampedArray {
  const brokenSlots = new Set<SlotId>(robot.appearance.pecasQuebradas);
  const meshes: ColoredMesh[] = [{ mesh: robot.frame, offset: [0, 0, 0], scale: [1, 1, 1], region: 'junta', color: robot.framePalette.junta }];
  for (const placed of robot.parts) {
    const isBroken = brokenSlots.has(placed.slot);
    const detachRegion = isBroken ? placed.part.damage.detachRegion : undefined;
    const hasRot = placed.rotation.some((v) => Math.abs(v) > 1e-6);
    for (const region of MATERIAL_REGIONS) {
      if (detachRegion && region === detachRegion) continue;
      const raw = placed.part.regions[region];
      if (!raw) continue;
      if (hasRot) {
        const rotated = rotateMesh(scaleMesh(raw, placed.scale), placed.rotation);
        meshes.push({ mesh: rotated, offset: placed.socket, scale: [1, 1, 1], region, color: placed.palette[region], accentColor: placed.palette.acento });
      } else {
        meshes.push({ mesh: raw, offset: placed.socket, scale: placed.scale, region, color: placed.palette[region], accentColor: placed.palette.acento });
      }
    }
  }
  for (const attach of robot.attachments) {
    const hasRot = attach.rotation.some((v) => Math.abs(v) > 1e-6);
    for (const region of MATERIAL_REGIONS) {
      const raw = attach.regions[region];
      if (!raw) continue;
      const finalMesh = hasRot ? rotateMesh(scaleMesh(raw, attach.scale), attach.rotation) : raw;
      meshes.push({
        mesh: finalMesh,
        offset: attach.position,
        scale: hasRot ? [1, 1, 1] : attach.scale,
        region,
        color: attach.palette[region],
        accentColor: attach.palette.acento,
      });
    }
  }
  return render(meshes, options, robot.appearance.acabamento, options.groundShadow ?? true, robot.appearance.padraoPintura);
}

export function partThumbnailRgba(part: GeneratedPart, options: ThumbnailOptions = {}): Uint8ClampedArray {
  const palette = options.palette ?? MOTIFS[part.recipe.familia].paleta;
  const meshes: ColoredMesh[] = [];
  for (const region of MATERIAL_REGIONS) {
    const mesh = part.regions[region];
    if (mesh) meshes.push({ mesh, offset: [0, 0, 0], scale: [1, 1, 1], region, color: palette[region] });
  }
  return render(meshes, options);
}

export function robotThumbnailPng(robot: Robot, options: ThumbnailOptions = {}): Uint8Array {
  const size = options.size ?? 256;
  return encodePngRgba(size, size, robotThumbnailRgba(robot, options));
}

export function partThumbnailPng(part: GeneratedPart, options: ThumbnailOptions = {}): Uint8Array {
  return encodePngRgba(options.size ?? 256, options.size ?? 256, partThumbnailRgba(part, options));
}
