import type { Milliseconds, Points, Timestamp } from "../types.ts";

/** Durée d'une partie chronométrée. */
export const GAME_DURATION_MS: Milliseconds = 60_000;

/**
 * - `timed` : 60 s, enchaînements tirés au hasard ;
 * - `fullRun` : tous les enchaînements une fois, dans l'ordre, sans limite de temps.
 */
export type GameFormat = "timed" | "fullRun";

const MAX_TIME_BONUS: Points = 10_000;
/** Durée (ms) pour laquelle le bonus de temps vaut la moitié du maximum. */
const HALF_BONUS_MS: Milliseconds = 60_000;

/**
 * Bonus de fin d'un parcours complet.
 *
 * @param elapsedMs - Durée du parcours.
 * @returns 10 000 points pour un temps nul, 5 000 pour une minute, puis de moins en moins.
 * @remarks Le bonus baisse sans palier : chaque seconde gagnée rapporte des points.
 * @example
 * ```ts
 * timeBonusFor(60_000); // 5000
 * ```
 */
export function timeBonusFor(elapsedMs: Milliseconds): Points {
  return Math.round((MAX_TIME_BONUS * HALF_BONUS_MS) / (HALF_BONUS_MS + elapsedMs));
}

/**
 * Temps d'une partie, commun aux deux jeux.
 *
 * @remarks Ne lit jamais l'horloge : l'instant présent est toujours passé en paramètre.
 */
export class GameClock {
  /** Partie chronométrée ou parcours complet. */
  readonly format: GameFormat;
  private readonly startedAt: Timestamp;
  private finishedAt: Timestamp | undefined;

  /**
   * @param format - Partie chronométrée ou parcours complet.
   * @param now - Instant du début de la partie.
   */
  constructor(format: GameFormat, now: Timestamp) {
    this.format = format;
    this.startedAt = now;
  }

  /**
   * Termine un parcours complet ; une partie chronométrée se termine seule.
   *
   * @param now - Instant de la fin.
   * @remarks Un deuxième appel ne change rien : la première fin compte.
   */
  finish(now: Timestamp): void {
    this.finishedAt ??= now;
  }

  /**
   * @param now - Instant présent.
   * @returns La durée de la partie, plafonnée à 60 s pour une partie chronométrée.
   */
  elapsedMs(now: Timestamp): Milliseconds {
    const elapsed = (this.finishedAt ?? now) - this.startedAt;
    return this.format === "timed" ? Math.min(GAME_DURATION_MS, elapsed) : elapsed;
  }

  /**
   * @param now - Instant présent.
   * @returns `true` après 60 s, ou une fois le parcours terminé.
   */
  isOver(now: Timestamp): boolean {
    if (this.format === "fullRun") return this.finishedAt !== undefined;
    return this.elapsedMs(now) >= GAME_DURATION_MS;
  }
}
