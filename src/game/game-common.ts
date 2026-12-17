import type { GameClock, GameFormat } from "./clock.ts";
import type { Ratio, Timestamp } from "../types.ts";

// Règles et outils communs aux deux jeux.

/** Nombre de techniques sans faute pour gagner un cran de multiplicateur. */
const COMBO_STEP = 3;
/** Multiplicateur de score maximal. */
export const MAX_MULTIPLIER = 5;

/** Bonus par étape pour un enchaînement (2 étapes ou plus) terminé sans faute. */
export const SEQUENCE_BONUS_PER_STEP = 50;

/** Ce que tout jeu expose à la boucle d'affichage, quel que soit son type. */
export interface GameStatus {
  /** Chronomètre de la partie. */
  readonly clock: GameClock;
  /** Part des étapes faites, utile pour un parcours complet. */
  readonly progress: Ratio;
  /**
   * @param now - Instant présent.
   * @returns `true` quand la partie est finie.
   */
  isOver(now: Timestamp): boolean;
}

/** Réglages d'une partie. */
export interface GameOptions {
  /** Chronométrée (60 s) ou parcours complet sans limite de temps. */
  readonly format: GameFormat;
  /** Source de hasard, entre 0 (inclus) et 1 (exclu). */
  readonly random: () => number;
}

const DEFAULT_OPTIONS: GameOptions = { format: "timed", random: Math.random };

/**
 * Complète les réglages donnés avec les valeurs par défaut.
 *
 * @param options - Réglages à changer ; les autres gardent leur valeur par défaut.
 * @returns Tous les réglages.
 * @example
 * ```ts
 * withDefaults({ format: "fullRun" }); // { format: "fullRun", random: Math.random }
 * ```
 */
export function withDefaults(options: Partial<GameOptions>): GameOptions {
  return { ...DEFAULT_OPTIONS, ...options };
}

/**
 * Multiplicateur de score : +1 tous les `COMBO_STEP` (3) techniques sans faute, jusqu'à ×5.
 *
 * @param combo - Nombre de techniques réussies sans faute d'affilée.
 * @returns Un entier entre 1 et 5.
 * @example
 * ```ts
 * multiplierFor(0); // 1
 * multiplierFor(7); // 3
 * ```
 */
export function multiplierFor(combo: number): number {
  return Math.min(MAX_MULTIPLIER, 1 + Math.floor(combo / COMBO_STEP));
}

/**
 * Mélange une liste.
 *
 * @typeParam T - Type des éléments.
 * @param items - Liste d'origine.
 * @param random - Source de hasard ; à remplacer dans les tests pour un résultat prévisible.
 * @returns Une nouvelle liste avec les mêmes éléments dans un autre ordre.
 * @remarks Ne modifie pas `items`.
 */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  return items
    .map((item) => ({ item, key: random() }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item);
}
