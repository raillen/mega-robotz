// Carrega as texturas prontas de public/texturas/ (copiadas com `npm run texturas -- <pasta>`).
// O repositório não traz as imagens; sem elas, o visualizador fica nas receitas assadas.

import { TEXTURE_SET_NAMES, TEXTURE_WEAR_FILE, type TextureImage, type TextureLibrary, type TextureSet } from '../core/materials/texture-sets.ts';

async function loadImage(url: string): Promise<TextureImage | undefined> {
  try {
    const response = await fetch(url);
    if (!response.ok || !(response.headers.get('content-type') ?? '').startsWith('image/')) return undefined;
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data };
  } catch {
    return undefined;
  }
}

/** Lê o que houver. Um conjunto só entra se tiver albedo, normal e rugosidade. Sem nenhum, devolve undefined. */
export async function loadTextureLibrary(base = new URL('texturas/', document.baseURI).href): Promise<TextureLibrary | undefined> {
  const sets: Record<string, TextureSet> = {};
  await Promise.all(
    TEXTURE_SET_NAMES.map(async (name) => {
      const [albedo, normal, roughness, metallic] = await Promise.all([
        loadImage(`${base}${name}_albedo.png`),
        loadImage(`${base}${name}_normal.png`),
        loadImage(`${base}${name}_roughness.png`),
        name === 'metal-pintado-lascado' ? loadImage(`${base}${name}_metallic.png`) : Promise.resolve(undefined),
      ]);
      if (albedo && normal && roughness) sets[name] = metallic ? { albedo, normal, roughness, metallic } : { albedo, normal, roughness };
    }),
  );
  if (Object.keys(sets).length === 0) return undefined;
  const wear = await loadImage(`${base}${TEXTURE_WEAR_FILE}`);
  return wear ? { sets, wear } : { sets };
}
