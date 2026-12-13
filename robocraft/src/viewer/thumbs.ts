// Miniaturas dos cartões. Usa o mesmo renderizador de software da CLI (sem WebGL extra),
// com cache por chave e uma fila que roda nos intervalos livres, como as miniaturas fora de tela do VehicleCraft.

import { partThumbnailRgba, robotThumbnailRgba } from '../export/thumbnail.ts';
import { recipeFromModel, buildRobot } from '../generators/robot.ts';
import { generatePart } from '../generators/part.ts';
import type { PartModel } from '../model/catalog.ts';
import { CHASSIS } from '../model/chassis.ts';
import type { ChassisId, Palette, VisualFamily } from '../model/contract.ts';
import type { ArchetypePreset } from '../model/customization.ts';
import { familyRecipe } from '../studio/studio.ts';

const SIZE = 132;
const cache = new Map<string, string>();
const queue: { key: string; make: () => Uint8ClampedArray | null; done: (url: string) => void }[] = [];
let scheduled = false;

function toDataUrl(rgba: Uint8ClampedArray): string {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), SIZE, SIZE), 0, 0);
  return canvas.toDataURL('image/png');
}

function pump(): void {
  scheduled = false;
  const started = performance.now();
  // Faz miniaturas por até 12 ms e devolve a vez para a interface.
  while (queue.length > 0 && performance.now() - started < 12) {
    const job = queue.shift();
    if (!job) break;
    let url = cache.get(job.key);
    if (url === undefined) {
      const rgba = job.make();
      url = rgba ? toDataUrl(rgba) : '';
      cache.set(job.key, url);
    }
    job.done(url);
  }
  if (queue.length > 0) schedule();
}

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
  if (idle) idle(pump);
  else window.setTimeout(pump, 16);
}

function request(key: string, make: () => Uint8ClampedArray | null, done: (url: string) => void): void {
  const hit = cache.get(key);
  if (hit !== undefined) {
    done(hit);
    return;
  }
  queue.push({ key, make, done });
  schedule();
}

/** Liga uma miniatura a um <img>. A imagem fica no cache para a próxima vez. */
export function partThumb(img: HTMLImageElement, model: PartModel, chassi: ChassisId, palette: Palette): void {
  const key = `peca|${model.id}|${chassi}|${Object.values(palette).join('')}`;
  request(
    key,
    () => {
      const result = generatePart(recipeFromModel(model, `vitrine:${model.id}`, 'rara'), CHASSIS[chassi]);
      return result.part ? partThumbnailRgba(result.part, { size: SIZE, palette }) : null;
    },
    (url) => {
      if (url) img.src = url;
    },
  );
}

export function familyThumb(img: HTMLImageElement, familia: VisualFamily): void {
  request(
    `familia|${familia}`,
    () => robotThumbnailRgba(buildRobot(familyRecipe(familia, 'vitrine')), { size: SIZE }),
    (url) => {
      if (url) img.src = url;
    },
  );
}

export function presetThumb(img: HTMLImageElement, preset: ArchetypePreset): void {
  request(
    `preset|${preset.id}`,
    () => {
      const base = familyRecipe(preset.familia, `vitrine:${preset.id}`);
      const robot = buildRobot({
        ...base,
        nome: preset.nome,
        aparencia: {
          modoCores: 'unica',
          cores: preset.paleta,
          personalizacao: preset.personalizacao,
        },
      });
      return robotThumbnailRgba(robot, { size: SIZE });
    },
    (url) => {
      if (url) img.src = url;
    },
  );
}
