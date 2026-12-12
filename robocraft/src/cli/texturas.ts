// Copia as texturas prontas para public/texturas/, onde o visualizador as procura.
// Uso: npm run texturas -- <pasta com os PNGs>
// As imagens ficam fora do Git (veja .gitignore): cada pessoa usa as suas, com a licença que tiver.

import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { textureFileNames } from '../core/materials/texture-sets.ts';

const source = process.argv[2];
if (!source) {
  console.error('Uso: npm run texturas -- <pasta com os PNGs>');
  process.exit(1);
}
const from = resolve(source);
const to = resolve(import.meta.dirname, '../../public/texturas');
mkdirSync(to, { recursive: true });
const missing: string[] = [];
let copied = 0;
for (const name of textureFileNames()) {
  const file = join(from, name);
  if (!existsSync(file)) {
    missing.push(name);
    continue;
  }
  copyFileSync(file, join(to, name));
  copied += 1;
}
console.log(`${copied} arquivos copiados para ${to}`);
if (missing.length) console.log(`Faltaram (a região usa a receita assada no lugar): ${missing.join(', ')}`);
