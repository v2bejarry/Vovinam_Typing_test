import { GAME_DURATION_MS, timeBonusFor } from "./clock.ts";
import { MAX_POINTS_PER_CARD } from "./click-game.ts";
import { MAX_POINTS_PER_CHAR, normalize } from "./typing-game.ts";
import { NHAP_MON_QUYEN } from "../data/techniques.ts";
import { SEQUENCE_BONUS_PER_STEP } from "./game-common.ts";
import type { GameKind, Milliseconds, Mode, Points } from "../types.ts";

// Vérifie qu'un résultat envoyé au serveur aurait pu être obtenu en jouant.
// Les bornes viennent des règles de score des jeux : si elles changent, les bornes suivent.

/** Résultat d'une partie, tel que le client l'envoie. */
export interface GameResult {
  /** Score final, bonus compris. */
  readonly score: Points;
  /** Précision, en pourcentage (0 à 100). */
  readonly accuracy: number;
  /**
   * Vitesse, en mots par minute. En frappe, 1 mot = 5 caractères corrects ;
   * en clics, 1 mot = 1 bonne carte.
   */
  readonly speed: number;
  /** Durée de la partie. */
  readonly durationMs: Milliseconds;
}

/** Vitesse maximale crédible, en mots par minute : au-delà, le résultat est refusé. */
export const MAX_SPEED: Readonly<Record<GameKind, number>> = {
  typing: 250, // environ 21 caractères par seconde, au-dessus des records humains
  clicks: 240, // 4 bonnes cartes par seconde
};

/** Caractères (frappe) ou cartes (clics) qui font un « mot » pour la vitesse. */
const UNITS_PER_WORD: Readonly<Record<GameKind, number>> = { typing: 5, clicks: 1 };

/** Points maximaux par caractère ou par carte, bonus d'enchaînement et arrondi compris. */
const MAX_POINTS_PER_UNIT: Readonly<Record<GameKind, Points>> = {
  typing: MAX_POINTS_PER_CHAR + SEQUENCE_BONUS_PER_STEP + 1,
  clicks: MAX_POINTS_PER_CARD + SEQUENCE_BONUS_PER_STEP + 1,
};

/**
 * @param kind - Jeu.
 * @returns Le nombre de caractères (frappe) ou de cartes (clics) d'un Nhập môn quyền complet.
 */
function fullRunUnits(kind: GameKind): number {
  const steps = NHAP_MON_QUYEN.flatMap((sequence) => sequence.steps);
  return kind === "typing" ? steps.reduce((total, { name }) => total + normalize(name).length, 0) : steps.length;
}

/**
 * Cherche les incohérences d'un résultat.
 *
 * @param kind - Jeu joué.
 * @param mode - Mode joué.
 * @param result - Résultat reçu, dont les types sont déjà vérifiés.
 * @returns La liste des problèmes trouvés, vide si le résultat est crédible.
 * @remarks Vérifie :
 * - la durée : 60 s pile pour une partie chronométrée ;
 * - la vitesse : pas plus que {@link MAX_SPEED} ;
 * - pour un Nhập môn quyền : la vitesse correspond au quyền entier, fait dans la durée annoncée ;
 * - le score : pas plus que le maximum possible avec le nombre de caractères ou de cartes réussis.
 * @example
 * ```ts
 * resultProblems("typing", "single", { score: 1_000_000, accuracy: 100, speed: 40, durationMs: 60_000 });
 * // ["score impossible : au plus 30200 points avec cette vitesse et cette durée"]
 * ```
 */
export function resultProblems(kind: GameKind, mode: Mode, result: GameResult): string[] {
  const { score, speed, durationMs } = result;
  const problems: string[] = [];
  const fullRun = mode === "nhapMon";

  if (!fullRun && durationMs !== GAME_DURATION_MS) {
    problems.push(`durée impossible : une partie chronométrée dure ${GAME_DURATION_MS / 1000} s`);
  }
  if (speed > MAX_SPEED[kind]) {
    problems.push(`vitesse impossible : au plus ${MAX_SPEED[kind]} mots/min`);
  }

  // Caractères ou cartes réussis, déduits de la vitesse et de la durée.
  const units = (speed * UNITS_PER_WORD[kind] * durationMs) / 60_000;
  const timeBonus = fullRun ? timeBonusFor(durationMs) : 0;

  if (fullRun) {
    const expected = fullRunUnits(kind);
    if (Math.abs(units - expected) > 0.5 + expected * 0.001) {
      const unit = kind === "typing" ? "caractères" : "cartes";
      problems.push(`vitesse incohérente : un Nhập môn quyền complet compte ${expected} ${unit}`);
    }
    if (score < timeBonus) problems.push("score impossible : il est plus petit que le bonus de temps");
  }

  const maxScore = Math.ceil(units) * MAX_POINTS_PER_UNIT[kind] + timeBonus;
  if (score > maxScore) {
    problems.push(`score impossible : au plus ${maxScore} points avec cette vitesse et cette durée`);
  }
  return problems;
}
