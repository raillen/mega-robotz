// Favoritos locais no navegador (Roadmap item 13): salva e recarrega receitas completas em localStorage.
// Funciona com segurança também em Node (testes) com um storage injetável opcional.

import type { RobotRecipe } from '../generators/robot.ts';
import { parseRecipe, serializeRecipe } from './recipe-io.ts';

export const FAVORITES_STORAGE_KEY = 'robocraft.favoritos.v1';

export interface FavoriteRobot {
  readonly id: string;
  readonly nome: string;
  readonly salvoEm: number;
  readonly json: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Modo privado ou ambiente sem storage.
  }
  return null;
}

function readRaw(storage: StorageLike | null): FavoriteRobot[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FavoriteRobot =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.nome === 'string' &&
        typeof item.salvoEm === 'number' &&
        typeof item.json === 'string',
    );
  } catch {
    return [];
  }
}

function writeRaw(storage: StorageLike | null, items: readonly FavoriteRobot[]): boolean {
  if (!storage) return false;
  try {
    storage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

export function listFavorites(storage: StorageLike | null = defaultStorage()): readonly FavoriteRobot[] {
  return readRaw(storage).sort((a, b) => b.salvoEm - a.salvoEm);
}

export function saveFavorite(
  recipe: RobotRecipe,
  customName?: string,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now(),
): FavoriteRobot | null {
  const nome = (customName ?? recipe.nome).trim().slice(0, 40) || 'Robô Favorito';
  const json = serializeRecipe({ ...recipe, nome });
  const existing = readRaw(storage);
  const id = `fav-${now.toString(36)}-${(existing.length + 1).toString(36)}`;
  const entry: FavoriteRobot = { id, nome, salvoEm: now, json };
  const next = [entry, ...existing.filter((item) => item.nome !== nome)].slice(0, 24);
  return writeRaw(storage, next) ? entry : null;
}

export function deleteFavorite(id: string, storage: StorageLike | null = defaultStorage()): readonly FavoriteRobot[] {
  const next = readRaw(storage).filter((item) => item.id !== id);
  writeRaw(storage, next);
  return next;
}

export function loadFavoriteRecipe(id: string, storage: StorageLike | null = defaultStorage()): RobotRecipe | null {
  const entry = readRaw(storage).find((item) => item.id === id);
  if (!entry) return null;
  const parsed = parseRecipe(entry.json);
  return parsed.recipe;
}
