// Biblioteca de diagramas SVG autorais em estilo técnico-editorial (inspirados nos cards visuais do VehicleCraft Studio).
// Converte todas as escolhas de anatomia, locomoção, cabeça, armas, caudas, asas e acabamentos em cards visuais imediatos.

function wrapSvg(inner: string): string {
  return `<svg class="vc-art" viewBox="0 0 64 48" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

const ACC = 'var(--vc-art-accent, #0f6858)';
const FILL = 'var(--vc-art-fill, #e2e8f0)';
const SOFT = 'var(--vc-art-soft, #cbd5e1)';

/** Diagrama SVG para Planos Corporais. */
export function bodyPlanArt(value: string): string {
  switch (value) {
    case 'ave':
      return wrapSvg(
        `<ellipse cx="30" cy="24" rx="11" ry="8" fill="${FILL}"/><circle cx="42" cy="14" r="4.5" fill="${FILL}"/><path d="M46 14l6 2-5 2" fill="${ACC}" stroke="${ACC}"/><path d="M27 32l-4 6 5 4M34 32l-3 6 6 4"/><path d="M22 23l-10-6 4 9" stroke="${ACC}"/>`,
      );
    case 'quadrupede':
      return wrapSvg(
        `<rect x="17" y="18" width="26" height="12" rx="5" fill="${FILL}"/><circle cx="48" cy="17" r="4.5" fill="${FILL}"/><path d="M21 30v12M27 30v12M36 30v12M41 30v12"/><path d="M17 22c-5-2-7-6-5-9" stroke="${ACC}"/>`,
      );
    case 'aranha':
      return wrapSvg(
        `<ellipse cx="32" cy="24" rx="9" ry="7" fill="${FILL}"/><circle cx="32" cy="16" r="3" fill="${ACC}" stroke="${ACC}"/><path d="M24 20L10 12 6 22M23 24L8 24 5 34M24 28L12 36 10 43M40 20L54 12 58 22M41 24L56 24 59 34M40 28L52 36 54 43"/>`,
      );
    case 'centopeia':
      return wrapSvg(
        `<circle cx="14" cy="24" r="5" fill="${FILL}"/><circle cx="24" cy="24" r="5" fill="${FILL}"/><circle cx="34" cy="24" r="5" fill="${FILL}"/><circle cx="44" cy="24" r="5" fill="${FILL}"/><circle cx="53" cy="24" r="4.5" fill="${ACC}" stroke="${ACC}"/><path d="M14 29l-3 8M24 29l-2 8M34 29l2 8M44 29l3 8M14 19l-3-7M24 19l-2-7M34 19l2-7M44 19l3-7"/>`,
      );
    case 'centauro':
      return wrapSvg(
        `<rect x="16" y="22" width="24" height="10" rx="4" fill="${FILL}"/><rect x="34" y="11" width="9" height="11" rx="3" fill="${FILL}"/><circle cx="38.5" cy="7" r="3.2" fill="${ACC}" stroke="${ACC}"/><path d="M20 32v10M25 32v10M34 32v10M39 32v10"/><path d="M43 15l8-2"/>`,
      );
    case 'tanque':
      return wrapSvg(
        `<rect x="14" y="28" width="36" height="11" rx="5.5" fill="${FILL}"/><circle cx="20" cy="33.5" r="2.5"/><circle cx="32" cy="33.5" r="2.5"/><circle cx="44" cy="33.5" r="2.5"/><rect x="21" y="16" width="20" height="11" rx="3" fill="${SOFT}"/><path d="M41 20h14" stroke="${ACC}" stroke-width="2.6"/>`,
      );
    case 'hover':
      return wrapSvg(
        `<circle cx="32" cy="11" r="4.5" fill="${FILL}"/><path d="M22 18h20l-4 13H26z" fill="${FILL}"/><ellipse cx="32" cy="36" rx="14" ry="3.5" stroke="${ACC}"/><path d="M24 41h16" stroke="${ACC}" stroke-dasharray="3 3"/>`,
      );
    case 'humanoide':
    default:
      return wrapSvg(
        `<circle cx="32" cy="9" r="4.5" fill="${FILL}"/><rect x="23" y="15" width="18" height="14" rx="4" fill="${FILL}"/><path d="M23 18l-8 10M41 18l8 10M28 29v13M36 29v13"/><path d="M28 19h8" stroke="${ACC}"/>`,
      );
  }
}

/** Diagrama SVG para Locomoção / Pernas. */
export function locomotionArt(value: string): string {
  switch (value) {
    case 'padrao':
      return wrapSvg(
        `<rect x="20" y="10" width="24" height="8" rx="3" fill="${FILL}"/><path d="M26 18v18h-4M38 18v18h4"/><circle cx="32" cy="14" r="2" fill="${ACC}" stroke="${ACC}"/>`,
      );
    case 'bipede':
      return wrapSvg(
        `<rect x="22" y="8" width="20" height="7" rx="3" fill="${FILL}"/><path d="M27 15v12l-2 12h6M37 15v12l2 12h-6"/><circle cx="27" cy="27" r="2" fill="${ACC}"/><circle cx="37" cy="27" r="2" fill="${ACC}"/>`,
      );
    case 'ave_reversa':
      return wrapSvg(
        `<path d="M26 10l-4 12 7 7-4 11M22 40h10M38 10l-4 12 7 7-4 11M34 40h10"/><circle cx="29" cy="29" r="2" fill="${ACC}"/><circle cx="41" cy="29" r="2" fill="${ACC}"/>`,
      );
    case 'quadrupede':
      return wrapSvg(
        `<rect x="14" y="13" width="36" height="8" rx="4" fill="${FILL}"/><path d="M18 21l-2 10 3 10M26 21l-1 10 2 10M38 21l1 10-2 10M46 21l2 10-3 10"/>`,
      );
    case 'aranha':
      return wrapSvg(
        `<ellipse cx="32" cy="20" rx="8" ry="6" fill="${FILL}"/><path d="M24 18L11 11 7 25M24 22L9 25 8 38M40 18L53 11 57 25M40 22L55 25 56 38"/><circle cx="32" cy="20" r="2.2" fill="${ACC}"/>`,
      );
    case 'centopeia':
      return wrapSvg(
        `<path d="M11 24h42" stroke-width="5" stroke="${SOFT}"/><path d="M15 24l-3 11M23 24l-2 12M31 24l0 12M39 24l2 12M47 24l3 11"/><circle cx="15" cy="24" r="3" fill="${FILL}"/><circle cx="23" cy="24" r="3" fill="${FILL}"/><circle cx="31" cy="24" r="3" fill="${FILL}"/><circle cx="39" cy="24" r="3" fill="${FILL}"/><circle cx="47" cy="24" r="3" fill="${ACC}"/>`,
      );
    case 'centauro':
      return wrapSvg(
        `<rect x="15" y="15" width="34" height="9" rx="4" fill="${FILL}"/><path d="M19 24v16M25 24v16M39 24v16M45 24v16"/><path d="M19 15l4-7h18l4 7" stroke="${ACC}"/>`,
      );
    case 'esteira':
      return wrapSvg(
        `<rect x="10" y="20" width="44" height="16" rx="8" fill="${FILL}"/><circle cx="18" cy="28" r="4"/><circle cx="32" cy="28" r="4" stroke="${ACC}"/><circle cx="46" cy="28" r="4"/>`,
      );
    case 'rodas':
      return wrapSvg(
        `<circle cx="21" cy="31" r="9" fill="${FILL}"/><circle cx="21" cy="31" r="3.5" stroke="${ACC}"/><circle cx="43" cy="31" r="9" fill="${FILL}"/><circle cx="43" cy="31" r="3.5" stroke="${ACC}"/><path d="M21 22V11h22v11"/>`,
      );
    case 'monoroda':
      return wrapSvg(
        `<circle cx="32" cy="28" r="13" fill="${FILL}"/><circle cx="32" cy="28" r="6" fill="#fff"/><circle cx="32" cy="28" r="2.5" fill="${ACC}" stroke="${ACC}"/><path d="M26 11h12v6H26z" fill="${SOFT}"/>`,
      );
    case 'foguete':
      return wrapSvg(
        `<path d="M24 10h16l2 14H22z" fill="${FILL}"/><path d="M23 24l-3 7h8l-2-7M41 24l3 7h-8l2-7" fill="${SOFT}"/><path d="M23 33l1 8 3-6M41 33l-1 8-3-6" stroke="${ACC}"/>`,
      );
    case 'flutuante':
      return wrapSvg(
        `<path d="M20 12h24l-5 14H25z" fill="${FILL}"/><ellipse cx="32" cy="33" rx="14" ry="3.5" stroke="${ACC}"/><ellipse cx="32" cy="40" rx="9" ry="2.2" stroke="${ACC}" opacity="0.65"/>`,
      );
    case 'anel_orbital':
      return wrapSvg(
        `<circle cx="32" cy="22" r="7" fill="${FILL}"/><ellipse cx="32" cy="26" rx="20" ry="6" stroke="${ACC}"/><ellipse cx="32" cy="26" rx="14" ry="12" transform="rotate(-22 32 26)" opacity="0.7"/>`,
      );
    case 'espiral_energia':
      return wrapSvg(
        `<path d="M32 8c11 3 11 9 0 12s-11 9 0 12c9 2 8 7-3 10" stroke="${ACC}" stroke-width="2.4"/><circle cx="32" cy="12" r="4" fill="${FILL}"/>`,
      );
    case 'pods_flutuantes':
      return wrapSvg(
        `<rect x="25" y="10" width="14" height="10" rx="4" fill="${FILL}"/><ellipse cx="16" cy="30" rx="6" ry="4" fill="${SOFT}"/><ellipse cx="32" cy="34" rx="7" ry="4" fill="${FILL}"/><ellipse cx="48" cy="30" rx="6" ry="4" fill="${SOFT}"/><path d="M16 36v4M32 40v4M48 36v4" stroke="${ACC}"/>`,
      );
    case 'tentaculos':
      return wrapSvg(
        `<ellipse cx="32" cy="15" rx="11" ry="7" fill="${FILL}"/><path d="M23 20c-6 6-10 12-6 18M28 22c-3 8-4 14 1 18M36 22c3 8 4 14-1 18M41 20c6 6 10 12 6 18" stroke="${ACC}" stroke-width="2.2"/><circle cx="28" cy="14" r="1.4" fill="currentColor"/><circle cx="36" cy="14" r="1.4" fill="currentColor"/>`,
      );
    case 'cauda_cobra':
      return wrapSvg(
        `<path d="M32 10c0 8-12 8-12 16s24 6 24 12-10 5-18 4" stroke="${ACC}" stroke-width="4.2" fill="none"/><path d="M32 10c0 8-12 8-12 16s24 6 24 12-10 5-18 4" stroke="${FILL}" stroke-width="2" fill="none"/><circle cx="24" cy="42" r="2.2" fill="${ACC}"/>`,
      );
    case 'sereia':
      return wrapSvg(
        `<path d="M26 10h12l-2 18c-1 5-6 8-11 10 3-4 2-7 1-10z" fill="${FILL}"/><path d="M25 36l-9 5 5-9M25 36l8 6-2-9" fill="${ACC}" stroke="${ACC}"/>`,
      );
    case 'hidrojato':
      return wrapSvg(
        `<rect x="19" y="10" width="9" height="19" rx="4" fill="${FILL}"/><rect x="36" y="10" width="9" height="19" rx="4" fill="${FILL}"/><path d="M19 18l-7 4 7 4M45 18l7 4-7 4" fill="${SOFT}"/><path d="M21 29h5l1 5h-7zM38 29h5l1 5h-7z" fill="${ACC}" stroke="${ACC}"/><path d="M19 39c3-2 6 2 9 0M36 39c3-2 6 2 9 0M23 43c4-2 8 2 12 0" stroke="${ACC}"/>`,
      );
    case 'mola':
      return wrapSvg(
        `<rect x="20" y="9" width="24" height="6" rx="2" fill="${FILL}"/><path d="M24 15l16 5-16 5 16 5-16 5 16 4" stroke="${ACC}" stroke-width="2.2"/><rect x="22" y="39" width="20" height="4" rx="2" fill="${SOFT}"/>`,
      );
    default:
      return wrapSvg(`<rect x="22" y="12" width="20" height="24" rx="4" fill="${FILL}"/>`);
  }
}

/** Diagrama SVG para Tipos de Pé. */
export function footArt(value: string): string {
  switch (value) {
    case 'galinha':
      return wrapSvg(
        `<path d="M32 9v16M32 25l-14 11M32 25v14M32 25l14 11M32 25l-10-4" stroke-width="2.3"/><circle cx="18" cy="36" r="1.8" fill="${ACC}"/><circle cx="32" cy="39" r="1.8" fill="${ACC}"/><circle cx="46" cy="36" r="1.8" fill="${ACC}"/>`,
      );
    case 'ave_rapina':
      return wrapSvg(
        `<path d="M32 8v15M32 23c-7 2-13 8-13 15M32 23v16M32 23c7 2 13 8 13 15" stroke-width="2.2"/><path d="M19 38l-3 4M32 39l0 4M45 38l3 4" stroke="${ACC}" stroke-width="2.4"/>`,
      );
    case 'palmateado':
      return wrapSvg(
        `<path d="M32 10v12" stroke-width="2.4"/><path d="M32 22L14 37c6 3 12 3 18 2 6 1 12 1 18-2L32 22Z" fill="${FILL}"/><path d="M32 22v17" stroke="${ACC}"/>`,
      );
    case 'macaco':
      return wrapSvg(
        `<path d="M30 10v14" stroke-width="2.4"/><ellipse cx="32" cy="29" rx="10" ry="6" fill="${FILL}"/><path d="M22 28l-7 3M26 35l-2 6M32 35v7M38 35l2 6M42 33l4 5" stroke="${ACC}"/>`,
      );
    case 'pata_fera':
    case 'fera':
      return wrapSvg(
        `<ellipse cx="32" cy="29" rx="13" ry="8" fill="${FILL}"/><circle cx="22" cy="20" r="3.2" fill="${SOFT}"/><circle cx="32" cy="17" r="3.4" fill="${SOFT}"/><circle cx="42" cy="20" r="3.2" fill="${SOFT}"/><path d="M22 15v-3M32 12v-3M42 15v-3" stroke="${ACC}"/>`,
      );
    case 'casco':
      return wrapSvg(
        `<path d="M25 10h14l2 14H23z" fill="${SOFT}"/><path d="M21 24h22l3 14H18z" fill="${FILL}"/><path d="M32 28v10" stroke="${ACC}" stroke-width="2.4"/>`,
      );
    case 'garra':
      return wrapSvg(
        `<rect x="24" y="10" width="16" height="12" rx="3" fill="${FILL}"/><path d="M24 22l-8 15 4 2M32 22v17M40 22l8 15-4 2" stroke="${ACC}" stroke-width="2.3"/>`,
      );
    case 'bota':
      return wrapSvg(
        `<path d="M22 10h14v16h12c3 0 5 2 5 5v6H19V13c0-2 1-3 3-3Z" fill="${FILL}"/><path d="M19 34h34" stroke="${ACC}" stroke-width="2.5"/>`,
      );
    case 'padrao':
    default:
      return wrapSvg(
        `<path d="M24 10h16v14h8v12H20V14c0-2 2-4 4-4Z" fill="${FILL}"/><path d="M20 33h28" stroke="${ACC}"/>`,
      );
  }
}

/** Diagrama SVG para Cabeça (crânio, olhos, boca, chifres, orelhas, crista). */
export function headPartArt(group: 'cranio' | 'olho' | 'boca' | 'chifre' | 'orelha' | 'crista', value: string): string {
  if (value === 'nenhuma' || value === 'nenhum') {
    return wrapSvg(`<circle cx="32" cy="24" r="11" stroke-dasharray="3 3" opacity="0.55"/><path d="M24 32l16-16" stroke="${ACC}"/>`);
  }
  if (value === 'padrao') {
    return wrapSvg(`<rect x="18" y="12" width="28" height="24" rx="6" fill="${FILL}"/><rect x="23" y="20" width="18" height="5" rx="2" fill="${ACC}" stroke="${ACC}"/>`);
  }

  if (group === 'cranio') {
    switch (value) {
      case 'redondo':
        return wrapSvg(`<circle cx="32" cy="24" r="14" fill="${FILL}"/><path d="M24 22h16" stroke="${ACC}" stroke-width="2.4"/><circle cx="32" cy="14" r="2" fill="${SOFT}"/>`);
      case 'quadrado':
        return wrapSvg(`<rect x="17" y="10" width="30" height="28" rx="3" fill="${FILL}"/><rect x="22" y="18" width="20" height="6" rx="1.5" fill="${ACC}" stroke="${ACC}"/>`);
      case 'focinho':
        return wrapSvg(`<path d="M14 17l6-6h16l6 8 9 3v8l-9 3-4 5H19l-5-8z" fill="${FILL}"/><path d="M43 22h8v5h-8z" fill="${ACC}" stroke="${ACC}"/><circle cx="32" cy="19" r="2.2" fill="${ACC}"/>`);
      case 'lobo':
        return wrapSvg(`<path d="M14 33l4-14 4-10 7 7h9l12 6-2 6-10 4-6 4H18z" fill="${FILL}"/><polygon points="20,17 24,7 29,15" fill="${ACC}" stroke="${ACC}"/><path d="M44 23l6 1-2 4-5-1z" fill="${ACC}"/><path d="M31 20l6-2-2 4z" fill="${ACC}" stroke="${ACC}"/><path d="M14 28l-5 2M15 33l-5 3" stroke="${ACC}" stroke-width="2"/>`);
      case 'tubarao':
        return wrapSvg(`<path d="M12 24l11-9 5-7 3 7c10 0 18 4 23 10-7 2-12 2-17 1l-4 7-10 2-11-5z" fill="${FILL}"/><polygon points="24,15 30,6 32,16" fill="${ACC}" stroke="${ACC}"/><path d="M35 28l3 4 3-4 3 4 3-3" stroke="${ACC}" stroke-width="1.8"/><path d="M21 24v7M25 24v7M29 25v6" stroke="${ACC}" stroke-width="1.6"/>`);
      case 'aguia':
        return wrapSvg(`<path d="M15 30c0-11 7-17 17-17 7 0 12 3 15 7l6 3c-2 6-5 9-9 10-3-3-6-4-11-4H19z" fill="${FILL}"/><path d="M42 20c5 1 9 4 11 10-4-2-7-3-11-3z" fill="${ACC}" stroke="${ACC}"/><path d="M29 19l9 2-7 3z" fill="${ACC}"/>`);
      case 'dragao':
        return wrapSvg(`<path d="M14 29l5-10 13-3 15 4 5 5-5 6-13 3-13 1z" fill="${FILL}"/><path d="M23 16L13 7l6 12M31 15L23 6l4 11" fill="${ACC}" stroke="${ACC}"/><path d="M38 29l2 4 3-4 3 4 2-3" stroke="${ACC}" stroke-width="1.8"/><circle cx="34" cy="21" r="2.2" fill="${ACC}"/>`);
      case 'bico':
        return wrapSvg(`<ellipse cx="27" cy="24" rx="12" ry="11" fill="${FILL}"/><path d="M38 20l14 4-13 6z" fill="${ACC}" stroke="${ACC}"/><circle cx="31" cy="20" r="2.2" fill="currentColor"/>`);
      case 'aracnideo':
        return wrapSvg(`<polygon points="32,9 47,19 42,36 22,36 17,19" fill="${FILL}"/><circle cx="26" cy="22" r="2.6" fill="${ACC}" stroke="${ACC}"/><circle cx="38" cy="22" r="2.6" fill="${ACC}" stroke="${ACC}"/><circle cx="22" cy="27" r="1.6" fill="${ACC}"/><circle cx="42" cy="27" r="1.6" fill="${ACC}"/><path d="M26 36l-3 5M38 36l3 5" stroke="${ACC}" stroke-width="2.2"/>`);
      case 'torre':
        return wrapSvg(`<rect x="23" y="8" width="18" height="32" rx="3" fill="${FILL}"/><rect x="19" y="16" width="26" height="8" rx="2" fill="${SOFT}"/><circle cx="32" cy="20" r="3" fill="${ACC}" stroke="${ACC}"/><path d="M32 8V4M41 12h6" stroke="${ACC}" stroke-width="2"/>`);
      default:
        return wrapSvg(`<circle cx="32" cy="24" r="13" fill="${FILL}"/>`);
    }
  }

  if (group === 'olho') {
    switch (value) {
      case 'visor':
        return wrapSvg(`<rect x="12" y="16" width="40" height="16" rx="6" fill="${FILL}"/><rect x="16" y="20" width="32" height="8" rx="3" fill="${ACC}" stroke="${ACC}"/>`);
      case 'redondo':
        return wrapSvg(`<circle cx="22" cy="24" r="7" fill="${FILL}"/><circle cx="22" cy="24" r="3" fill="${ACC}" stroke="${ACC}"/><circle cx="42" cy="24" r="7" fill="${FILL}"/><circle cx="42" cy="24" r="3" fill="${ACC}" stroke="${ACC}"/>`);
      case 'fenda':
        return wrapSvg(`<path d="M13 22l15 4-14 3zM51 22l-15 4 14 3z" fill="${ACC}" stroke="${ACC}"/>`);
      case 'composto':
        return wrapSvg(`<circle cx="21" cy="24" r="6" fill="${ACC}" opacity="0.35"/><circle cx="43" cy="24" r="6" fill="${ACC}" opacity="0.35"/><circle cx="19" cy="22" r="2" fill="${ACC}"/><circle cx="24" cy="26" r="2" fill="${ACC}"/><circle cx="40" cy="26" r="2" fill="${ACC}"/><circle cx="45" cy="22" r="2" fill="${ACC}"/>`);
      case 'pedunculo':
        return wrapSvg(`<rect x="19" y="29" width="26" height="10" rx="5" fill="${FILL}"/><path d="M25 29l-4-14M39 29l4-14" stroke-width="2.4"/><circle cx="21" cy="14" r="4.5" fill="${FILL}"/><circle cx="21" cy="14" r="2" fill="${ACC}" stroke="${ACC}"/><circle cx="43" cy="14" r="4.5" fill="${FILL}"/><circle cx="43" cy="14" r="2" fill="${ACC}" stroke="${ACC}"/>`);
      default:
        return wrapSvg(`<rect x="15" y="15" width="34" height="18" rx="9" fill="${FILL}"/><circle cx="32" cy="24" r="6" fill="${ACC}" stroke="${ACC}"/><circle cx="32" cy="24" r="2" fill="#fff" stroke="none"/>`);
    }
  }

  if (group === 'boca') {
    switch (value) {
      case 'grade':
        return wrapSvg(`<rect x="16" y="17" width="32" height="14" rx="4" fill="${FILL}"/><path d="M22 17v14M28 17v14M36 17v14M42 17v14" stroke="${ACC}"/>`);
      case 'mandibula':
        return wrapSvg(`<path d="M16 16h32v11l-7 9H23l-7-9z" fill="${FILL}"/><path d="M22 25h20" stroke="${ACC}" stroke-width="2.4"/>`);
      case 'bico_galinha':
        return wrapSvg(`<polygon points="20,24 44,18 44,30" fill="${ACC}" stroke="${ACC}"/><path d="M24 24h18" stroke="#fff"/>`);
      case 'bico_rapina':
        return wrapSvg(`<path d="M18 18h20c7 0 11 5 11 13-4-4-8-5-14-5H18z" fill="${ACC}" stroke="${ACC}"/>`);
      case 'presas':
        return wrapSvg(`<path d="M16 18h32v6H16z" fill="${FILL}"/><polygon points="21,24 25,36 28,24" fill="${ACC}" stroke="${ACC}"/><polygon points="36,24 39,36 43,24" fill="${ACC}" stroke="${ACC}"/>`);
      case 'queliceras':
        return wrapSvg(`<path d="M22 14c-8 6-8 16 4 22l2-5c-6-4-6-10-1-13z" fill="${ACC}" stroke="${ACC}"/><path d="M42 14c8 6 8 16-4 22l-2-5c6-4 6-10 1-13z" fill="${ACC}" stroke="${ACC}"/>`);
      case 'tromba':
        return wrapSvg(`<rect x="18" y="12" width="22" height="12" rx="4" fill="${FILL}"/><path d="M36 19c10 0 13 6 12 13-1 5-6 7-10 5" stroke="${ACC}" stroke-width="4.5" fill="none"/><path d="M43 23h5M44 29h5" stroke="#fff" stroke-width="1.3"/>`);
      default:
        return wrapSvg(`<path d="M20 24h24" stroke="${ACC}"/>`);
    }
  }

  if (group === 'chifre') {
    switch (value) {
      case 'unico':
        return wrapSvg(`<circle cx="32" cy="34" r="9" fill="${FILL}"/><polygon points="32,6 37,25 27,25" fill="${ACC}" stroke="${ACC}"/>`);
      case 'duplo':
        return wrapSvg(`<circle cx="32" cy="33" r="9" fill="${FILL}"/><path d="M24 26L17 10l9 12M40 26l7-16-9 12" fill="${ACC}" stroke="${ACC}"/>`);
      case 'curvo':
        return wrapSvg(`<circle cx="32" cy="33" r="9" fill="${FILL}"/><path d="M23 27c-9-3-11-12-5-17M41 27c9-3 11-12 5-17" stroke="${ACC}" stroke-width="2.6"/>`);
      case 'besouro':
        return wrapSvg(`<circle cx="32" cy="34" r="8" fill="${FILL}"/><path d="M32 26V11M32 11l-7-4M32 11l7-4" stroke="${ACC}" stroke-width="2.6"/>`);
      case 'pincas':
        return wrapSvg(`<circle cx="32" cy="34" r="8" fill="${FILL}"/><path d="M25 28c-7-6-6-15 3-19M39 28c7-6 6-15-3-19" stroke="${ACC}" stroke-width="2.6"/>`);
      case 'galhada':
        return wrapSvg(`<circle cx="32" cy="35" r="7.5" fill="${FILL}"/><path d="M26 29L15 15M20 21l-5 1M18 18v-6M38 29l11-14M44 21l5 1M46 18v-6" stroke="${ACC}" stroke-width="2.2"/>`);
      default:
        return wrapSvg(`<polygon points="32,10 38,30 26,30" fill="${ACC}"/>`);
    }
  }

  if (group === 'orelha') {
    switch (value) {
      case 'pontuda':
        return wrapSvg(`<circle cx="32" cy="28" r="10" fill="${FILL}"/><polygon points="22,22 17,8 29,18" fill="${ACC}" stroke="${ACC}"/><polygon points="42,22 47,8 35,18" fill="${ACC}" stroke="${ACC}"/>`);
      case 'redonda':
        return wrapSvg(`<circle cx="32" cy="26" r="11" fill="${FILL}"/><circle cx="17" cy="25" r="5" fill="${ACC}" opacity="0.28"/><circle cx="17" cy="25" r="5" stroke="${ACC}"/><circle cx="47" cy="25" r="5" fill="${ACC}" opacity="0.28"/><circle cx="47" cy="25" r="5" stroke="${ACC}"/>`);
      case 'grande':
        return wrapSvg(`<circle cx="32" cy="33" r="9" fill="${FILL}"/><ellipse cx="25" cy="14" rx="3.5" ry="9.5" fill="${ACC}" opacity="0.25" stroke="${ACC}"/><ellipse cx="39" cy="14" rx="3.5" ry="9.5" fill="${ACC}" opacity="0.25" stroke="${ACC}"/>`);
      case 'antena':
        return wrapSvg(`<rect x="20" y="22" width="24" height="16" rx="5" fill="${FILL}"/><path d="M24 22l-5-13M40 22l5-13" stroke="${ACC}" stroke-width="2.2"/><circle cx="19" cy="8" r="2" fill="${ACC}"/><circle cx="45" cy="8" r="2" fill="${ACC}"/>`);
      default:
        return wrapSvg(`<circle cx="32" cy="25" r="10" fill="${FILL}"/><rect x="14" y="18" width="6" height="14" rx="3" fill="${ACC}" stroke="${ACC}"/><rect x="44" y="18" width="6" height="14" rx="3" fill="${ACC}" stroke="${ACC}"/>`);
    }
  }

  // crista
  switch (value) {
    case 'crista_galinha':
      return wrapSvg(`<circle cx="32" cy="31" r="9" fill="${FILL}"/><path d="M24 23c0-7 4-9 5-4 1-6 6-7 6-1 2-5 6-4 5 5z" fill="${ACC}" stroke="${ACC}"/>`);
    case 'moicano':
      return wrapSvg(`<circle cx="32" cy="31" r="9" fill="${FILL}"/><polygon points="29,22 32,7 35,22" fill="${ACC}" stroke="${ACC}"/>`);
    case 'juba':
      return wrapSvg(`<path d="M32 7l5 6 8-2 1 8 7 5-5 7 3 8-8 1-5 6-6-6-8-1 3-8-5-7 7-5 1-8 8 2z" fill="${ACC}" opacity="0.22" stroke="${ACC}"/><circle cx="32" cy="26" r="8.5" fill="${FILL}"/>`);
    case 'gola':
      return wrapSvg(`<path d="M12 29l9-12h22l9 12-7 8H19z" fill="${ACC}" opacity="0.24" stroke="${ACC}"/><circle cx="32" cy="22" r="8.5" fill="${FILL}"/>`);
    case 'pluma':
      return wrapSvg(`<circle cx="27" cy="29" r="9" fill="${FILL}"/><path d="M26 20c5-11 18-13 26-7-7 1-11 5-14 11-4-3-8-4-12-4z" fill="${ACC}" stroke="${ACC}"/>`);
    default:
      return wrapSvg(`<circle cx="32" cy="31" r="9" fill="${FILL}"/><path d="M23 24l-4-8 7 5M32 22V9M41 24l4-8-7 5" stroke="${ACC}" stroke-width="2.4"/>`);
  }
}

/** Diagrama SVG para Armas / Modos de Braço. */
export function armModeArt(value: string): string {
  switch (value) {
    case 'padrao':
      return wrapSvg(`<rect x="24" y="8" width="16" height="10" rx="4" fill="${FILL}"/><rect x="26" y="18" width="12" height="14" rx="3" fill="${SOFT}"/><circle cx="32" cy="36" r="4.5" fill="${ACC}" stroke="${ACC}"/>`);
    case 'membro':
      return wrapSvg(`<rect x="25" y="8" width="14" height="11" rx="4" fill="${FILL}"/><rect x="27" y="20" width="10" height="12" rx="3" fill="${FILL}"/><path d="M27 33v7M30 33v8M34 33v8M37 33v7" stroke="${ACC}"/>`);
    case 'asa':
      return wrapSvg(`<path d="M12 16c12-4 28-4 40 4-4 8-12 12-20 12l-6 6-4-7-10-4z" fill="${FILL}" stroke="${ACC}"/>`);
    case 'pata':
      return wrapSvg(`<path d="M27 9h10l2 20H25z" fill="${FILL}"/><ellipse cx="32" cy="33" rx="10" ry="5.5" fill="${SOFT}"/><path d="M25 38l-2 4M32 39v4M39 38l2 4" stroke="${ACC}" stroke-width="2.2"/>`);
    case 'pedipalpo':
      return wrapSvg(`<path d="M20 12l8 10 4 12" stroke-width="3"/><path d="M32 34c-7 2-10-2-7-7M32 34c8 4 13-1 10-8" stroke="${ACC}" stroke-width="2.4"/>`);
    case 'lamina':
      return wrapSvg(`<path d="M16 36l6-6" stroke-width="3"/><polygon points="22,30 49,9 46,20 28,34" fill="${ACC}" stroke="${ACC}"/><path d="M19 27l8 8"/>`);
    case 'serra':
      return wrapSvg(`<rect x="13" y="18" width="16" height="12" rx="3" fill="${FILL}"/><rect x="29" y="20" width="22" height="8" rx="4" fill="${SOFT}"/><path d="M31 18l3-3 3 3 3-3 3 3 3-3 3 3M31 30l3 3 3-3 3 3 3-3 3 3 3-3" stroke="${ACC}"/>`);
    case 'bazooka':
      return wrapSvg(`<rect x="12" y="17" width="38" height="14" rx="4" fill="${FILL}"/><rect x="46" y="15" width="7" height="18" rx="2" fill="${ACC}" stroke="${ACC}"/><circle cx="22" cy="24" r="3" fill="${SOFT}"/>`);
    case 'canhao':
      return wrapSvg(`<rect x="14" y="17" width="20" height="14" rx="4" fill="${FILL}"/><path d="M34 20h18M34 28h18" stroke="${ACC}" stroke-width="3.2"/><rect x="48" y="18" width="5" height="12" rx="1" fill="${SOFT}"/>`);
    case 'escudo':
      return wrapSvg(`<path d="M32 8l16 6v12c0 9-7 14-16 17-9-3-16-8-16-17V14z" fill="${FILL}"/><path d="M32 13v24M22 22h20" stroke="${ACC}" stroke-width="2.2"/>`);
    case 'martelo':
      return wrapSvg(`<path d="M16 38l16-16" stroke-width="3"/><rect x="28" y="10" width="20" height="14" rx="2.5" transform="rotate(35 38 17)" fill="${ACC}" stroke="${ACC}"/>`);
    case 'broca':
      return wrapSvg(`<rect x="12" y="18" width="14" height="12" rx="3" fill="${FILL}"/><polygon points="26,16 54,24 26,32" fill="${SOFT}" stroke="${ACC}"/><path d="M32 18v12M39 20v8M46 22v4" stroke="${ACC}"/>`);
    case 'pinca':
      return wrapSvg(`<rect x="24" y="29" width="16" height="11" rx="3" fill="${FILL}"/><path d="M26 29c-9-4-10-15 1-20l2 9c-3 2-3 5 0 7M38 29c9-4 10-15-1-20l-2 9c3 2 3 5 0 7" fill="${ACC}" stroke="${ACC}"/>`);
    default:
      return wrapSvg(`<rect x="22" y="12" width="20" height="24" rx="4" fill="${FILL}"/>`);
  }
}

/** Diagrama SVG para Tipos de Mão. */
export function handArt(value: string): string {
  switch (value) {
    case 'punho':
      return wrapSvg(`<rect x="20" y="15" width="24" height="20" rx="5" fill="${FILL}"/><path d="M26 15v8M32 15v8M38 15v8M20 24h24" stroke="${ACC}" stroke-width="2"/><rect x="24" y="35" width="16" height="5" rx="2" fill="${SOFT}"/>`);
    case 'luva':
      return wrapSvg(`<rect x="22" y="22" width="20" height="16" rx="4" fill="${FILL}"/><path d="M24 22V12M29 22V10M35 22V10M40 22V13M22 30l-6-4" stroke="${ACC}" stroke-width="2.2"/>`);
    case 'macaco':
      return wrapSvg(`<rect x="23" y="24" width="18" height="14" rx="4" fill="${FILL}"/><path d="M25 24c0-9 1-14 3-15M30 24c0-10 1-15 3-15M36 24c0-10 1-14 3-14M23 33l-7-3" stroke="${ACC}" stroke-width="2.2"/>`);
    case 'garra':
      return wrapSvg(`<rect x="22" y="25" width="20" height="13" rx="4" fill="${FILL}"/><path d="M24 25l-4-14 6 9M32 25V9l4 11M40 25l4-14-6 9" fill="${ACC}" stroke="${ACC}"/>`);
    case 'pinca':
      return armModeArt('pinca');
    case 'padrao':
    default:
      return wrapSvg(`<rect x="23" y="19" width="18" height="17" rx="4" fill="${FILL}"/><path d="M26 19v-5M32 19v-6M38 19v-5" stroke="${ACC}" stroke-width="2.2"/>`);
  }
}

/** Diagrama SVG para Caudas Pélvicas. */
export function tailArt(value: string): string {
  switch (value) {
    case 'nenhuma':
      return wrapSvg(`<circle cx="32" cy="24" r="10" stroke-dasharray="3 3" opacity="0.55"/><path d="M25 31l14-14" stroke="${ACC}"/>`);
    case 'escorpiao':
      return wrapSvg(`<path d="M18 39c16 2 28-6 28-19 0-10-8-14-16-11" stroke-width="4" stroke="${FILL}"/><path d="M18 39c16 2 28-6 28-19 0-10-8-14-16-11" stroke-width="2.2" stroke="currentColor"/><circle cx="29" cy="10" r="3.6" fill="${ACC}" stroke="${ACC}"/><path d="M25 11l-7 4 4 4" stroke="${ACC}" stroke-width="2.3"/>`);
    case 'felina':
      return wrapSvg(`<path d="M14 35c12 2 18-10 26-18 5-5 11-4 11 2" stroke="${ACC}" stroke-width="3"/>`);
    case 'reptil':
      return wrapSvg(`<path d="M12 24c12-4 24 4 40 2-12 6-26 8-40 4z" fill="${FILL}" stroke="${ACC}"/>`);
    case 'leque_penas':
      return wrapSvg(`<path d="M32 38L14 17M32 38L23 12M32 38V10M32 38L41 12M32 38L50 17" stroke="${ACC}" stroke-width="2.5"/><circle cx="32" cy="38" r="4" fill="${FILL}"/>`);
    case 'mecanica':
      return wrapSvg(`<rect x="14" y="21" width="9" height="6" rx="2" fill="${FILL}"/><rect x="26" y="21" width="9" height="6" rx="2" fill="${SOFT}"/><rect x="38" y="21" width="9" height="6" rx="2" fill="${FILL}"/><polygon points="48,19 56,24 48,29" fill="${ACC}" stroke="${ACC}"/>`);
    case 'preensil':
      return wrapSvg(`<path d="M14 34c10 0 18-8 24-16 6-8 14-4 12 4-2 6-9 5-8-1" stroke="${ACC}" stroke-width="2.8"/>`);
    case 'clava':
      return wrapSvg(`<path d="M13 24h26" stroke-width="3.2"/><circle cx="45" cy="24" r="8" fill="${FILL}" stroke="${ACC}"/><path d="M45 13v3M45 32v3M53 24h3M50 18l3-2M50 30l3 2" stroke="${ACC}"/>`);
    case 'lamina':
      return wrapSvg(`<path d="M12 26c10 0 18-3 24-6" stroke-width="2.8"/><polygon points="34,20 55,14 48,28 34,26" fill="${ACC}" stroke="${ACC}"/>`);
    default:
      return wrapSvg(`<path d="M16 30c12 0 20-8 32-12" stroke="${ACC}" stroke-width="2.5"/>`);
  }
}

/** Diagrama SVG para Asas Dorsais. */
export function wingArt(value: string): string {
  switch (value) {
    case 'nenhuma':
      return wrapSvg(`<circle cx="32" cy="24" r="10" stroke-dasharray="3 3" opacity="0.55"/><path d="M25 31l14-14" stroke="${ACC}"/>`);
    case 'penas':
      return wrapSvg(`<path d="M30 26L10 11c0 12 6 19 16 21M34 26l20-15c0 12-6 19-16 21" fill="${FILL}" stroke="${ACC}"/><path d="M14 21l11 3M50 21l-11 3" stroke="${ACC}"/>`);
    case 'membrana':
    case 'morcego':
      return wrapSvg(`<path d="M30 26L10 11l3 23 7-6 6 5 4-7M34 26l20-15-3 23-7-6-6 5-4-7" fill="${FILL}" stroke="${ACC}"/>`);
    case 'inseto':
      return wrapSvg(`<ellipse cx="20" cy="19" rx="11" ry="6" transform="rotate(-22 20 19)" fill="${FILL}" stroke="${ACC}"/><ellipse cx="44" cy="19" rx="11" ry="6" transform="rotate(22 44 19)" fill="${FILL}" stroke="${ACC}"/><ellipse cx="22" cy="30" rx="8" ry="4" transform="rotate(15 22 30)" fill="${SOFT}"/><ellipse cx="42" cy="30" rx="8" ry="4" transform="rotate(-15 42 30)" fill="${SOFT}"/>`);
    case 'elitro':
      return wrapSvg(`<path d="M31 12c-11 1-17 11-16 25 8 1 13-3 16-10zM33 12c11 1 17 11 16 25-8 1-13-3-16-10z" fill="${FILL}" stroke="${ACC}"/><path d="M32 10v28" stroke="${ACC}" stroke-width="2.2"/>`);
    case 'jato':
      return wrapSvg(`<polygon points="29,22 9,14 14,29 29,29" fill="${FILL}" stroke="${ACC}"/><polygon points="35,22 55,14 50,29 35,29" fill="${FILL}" stroke="${ACC}"/><path d="M16 31l-2 7M48 31l2 7" stroke="${ACC}" stroke-width="2.4"/>`);
    case 'padrao':
    default:
      return wrapSvg(`<path d="M28 24L10 10l6 14-6 14zM36 24l18-14-6 14 6 14z" fill="${ACC}" opacity="0.28" stroke="${ACC}"/>`);
  }
}

/** Diagrama SVG para Mochila / Dorso. */
export function backPodArt(value: string): string {
  switch (value) {
    case 'nenhum':
      return wrapSvg(`<circle cx="32" cy="24" r="10" stroke-dasharray="3 3" opacity="0.55"/><path d="M25 31l14-14" stroke="${ACC}"/>`);
    case 'mochila':
      return wrapSvg(`<rect x="19" y="10" width="26" height="28" rx="6" fill="${FILL}"/><rect x="23" y="15" width="18" height="9" rx="2.5" fill="${SOFT}" stroke="${ACC}"/><path d="M25 29h14M28 10v-3h8v3" stroke="${ACC}" stroke-width="2"/>`);
    case 'propulsor':
      return wrapSvg(`<rect x="18" y="10" width="11" height="22" rx="4" fill="${FILL}"/><rect x="35" y="10" width="11" height="22" rx="4" fill="${FILL}"/><path d="M29 18h6M21 34l2 7 3-5M43 34l-2 7-3-5" stroke="${ACC}" stroke-width="2.2"/>`);
    case 'tanque':
      return wrapSvg(`<rect x="18" y="11" width="12" height="26" rx="6" fill="${FILL}"/><rect x="34" y="11" width="12" height="26" rx="6" fill="${FILL}"/><path d="M18 19h12M34 19h12M18 29h12M34 29h12M30 24h4" stroke="${ACC}" stroke-width="2"/>`);
    case 'radar':
      return wrapSvg(`<path d="M20 34a16 16 0 0 1 22-22z" fill="${FILL}" stroke="${ACC}"/><path d="M31 23l8-8" stroke="${ACC}" stroke-width="2.2"/><path d="M39 11a8 8 0 0 1 7 7M43 7a13 13 0 0 1 8 11" stroke="${ACC}" opacity="0.65"/><path d="M24 34v6h16" stroke-width="2.2"/>`);
    case 'capa':
      return wrapSvg(`<path d="M20 11h24l7 29c-6-3-12 2-19 0-7 2-13-3-19 0z" fill="${FILL}" stroke="${ACC}"/><path d="M27 11l-3 28M37 11l3 28" opacity="0.45"/>`);
    case 'canhao_dorsal':
      return wrapSvg(`<rect x="18" y="20" width="28" height="16" rx="4" fill="${FILL}"/><path d="M25 20V8M39 20V8" stroke="${ACC}" stroke-width="4"/><path d="M22 8h6M36 8h6" stroke="${ACC}"/>`);
    case 'padrao':
    default:
      return wrapSvg(`<polygon points="22,12 42,12 46,28 18,28" fill="${FILL}"/><path d="M24 28l-2 9M32 28v11M40 28l2 9" stroke="${ACC}" stroke-width="2.4"/>`);
  }
}

/** Diagrama SVG para Acabamentos de Pintura. */
export function finishArt(value: string): string {
  switch (value) {
    case 'metalico':
    case 'metal':
      return wrapSvg(`<circle cx="32" cy="24" r="14" fill="${SOFT}" stroke="${ACC}"/><path d="M23 15l18 18M27 12l12 12" stroke="#fff" stroke-width="2.2"/>`);
    case 'fosco':
      return wrapSvg(`<circle cx="32" cy="24" r="14" fill="${FILL}"/><circle cx="32" cy="24" r="9" stroke-dasharray="2 3" opacity="0.5"/>`);
    case 'ceramica':
      return wrapSvg(`<circle cx="32" cy="24" r="14" fill="#fff" stroke="${ACC}"/><path d="M23 17a10 10 0 0 1 10-4" stroke="${ACC}" stroke-width="2.4"/>`);
    case 'brilhante':
      return wrapSvg(`<circle cx="32" cy="24" r="14" fill="${FILL}" stroke="${ACC}"/><path d="M24 16a9 9 0 0 1 9-3" stroke="#fff" stroke-width="3"/><path d="M44 10l2 4 4 2-4 2-2 4-2-4-4-2 4-2z" fill="${ACC}" stroke="none"/>`);
    case 'acetinado':
    case 'tinta':
    default:
      return wrapSvg(`<circle cx="32" cy="24" r="14" fill="${FILL}"/><path d="M24 17a9 9 0 0 1 8-3" stroke="#fff" stroke-width="2.2"/>`);
  }
}

/** Diagrama SVG para Blindagem do Chassi (Leve, Padrão, Reforçada, Pesada). */
export function armorTierArt(value: string): string {
  switch (value) {
    case 'leve':
      return wrapSvg(
        `<path d="M32 9l13 5v10c0 8-5.5 13-13 16-7.5-3-13-8-13-16V14z" fill="${FILL}"/><path d="M27 24l4-7h5l-3 5h5l-7 9 1.5-7z" fill="${ACC}" stroke="${ACC}"/>`,
      );
    case 'reforcada':
      return wrapSvg(
        `<path d="M32 7l17 6v12c0 10-7 15-17 18-10-3-17-8-17-18V13z" fill="${SOFT}"/><path d="M32 12l12 4.5v8.5c0 7-5 11-12 13.5-7-2.5-12-6.5-12-13.5v-8.5z" fill="${FILL}" stroke="${ACC}"/><path d="M32 12v26.5" stroke="${ACC}"/>`,
      );
    case 'pesada':
      return wrapSvg(
        `<path d="M32 6l19 6v13c0 10.5-8 16-19 19-11-3-19-8.5-19-19V12z" fill="${SOFT}" stroke-width="2.4"/><path d="M32 11l14 4.5v9c0 7.5-5.5 11.5-14 14-8.5-2.5-14-6.5-14-14v-9z" fill="${FILL}" stroke="${ACC}" stroke-width="2.2"/><path d="M22 22h20M32 11v27.5" stroke="${ACC}" stroke-width="2.2"/><circle cx="24" cy="17" r="1.4" fill="${ACC}"/><circle cx="40" cy="17" r="1.4" fill="${ACC}"/>`,
      );
    case 'padrao':
    default:
      return wrapSvg(
        `<path d="M32 8l15 5.5v11c0 9-6.5 14-15 17-8.5-3-15-8-15-17v-11z" fill="${FILL}"/><path d="M24 23h16M32 15v16" stroke="${ACC}" stroke-width="2.1"/>`,
      );
  }
}
