import { GameClock, timeBonusFor } from "./clock.ts";
import { TypingStatsDto, toDto, type TypeResultDto } from "../dto/dto.ts";
import {
  MAX_MULTIPLIER,
  SEQUENCE_BONUS_PER_STEP,
  multiplierFor,
  shuffle,
  withDefaults,
  type GameOptions,
  type GameStatus,
} from "./game-common.ts";
import type { Sequence, Technique } from "../data/techniques.ts";
import type { Ratio, Timestamp } from "../types.ts";

// Logique pure : aucun accès au DOM ni à l'horloge. L'instant présent (`now`, en ms)
// est toujours passé en paramètre, ce qui rend le jeu testable sans attendre 60 s.

const POINTS_PER_CHAR = 10;
/** Vitesse (caractères/s) qui donne un bonus de ×1. */
const REFERENCE_SPEED = 4;
const MIN_SPEED_FACTOR = 0.5;
const MAX_SPEED_FACTOR = 2;

/** Points maximaux pour un caractère : vitesse maximale, sans faute, multiplicateur ×5. */
export const MAX_POINTS_PER_CHAR = POINTS_PER_CHAR * MAX_SPEED_FACTOR * MAX_MULTIPLIER;
/**
 * Met un texte sous la forme utilisée pour comparer la frappe : minuscules, sans accents.
 *
 * @param text - Texte à comparer.
 * @returns Le texte en minuscules, sans signes diacritiques.
 * @remarks NFD sépare les lettres de leurs signes diacritiques, sauf « đ », lettre à part
 * entière sans décomposition Unicode : on la remplace donc explicitement.
 * @example
 * ```ts
 * normalize("Đấm thẳng"); // "dam thang"
 * ```
 */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("đ", "d");
}

/**
 * Jeu de frappe : taper le nom des techniques, étape par étape.
 *
 * @remarks Logique pure, sans DOM : chaque méthode reçoit l'instant présent.
 */
export class TypingGame implements GameStatus {
  private readonly sequences: readonly Sequence[];
  private readonly random: () => number;
  /** Chronomètre de la partie. */
  readonly clock: GameClock;
  private deck: Sequence[] = [];
  private currentSequence: Sequence;
  private step = 0;
  private sequenceErrors = 0;
  private techniqueStartedAt: Timestamp;
  private techniqueErrors = 0;
  private typed = 0;

  private score = 0;
  private combo = 0;
  private bestCombo = 0;
  private completed = 0;
  private completedSequences = 0;
  private timeBonus = 0;
  private correctKeys = 0;
  private wrongKeys = 0;

  /**
   * @param sequences - Enchaînements à taper ; dans l'ordre pour un parcours complet.
   * @param now - Instant du début de la partie.
   * @param options - Réglages ; par défaut, partie de 60 s au hasard.
   * @throws Error si `sequences` est vide.
   */
  constructor(sequences: readonly Sequence[], now: Timestamp, options: Partial<GameOptions> = {}) {
    const { format, random } = withDefaults(options);
    this.sequences = sequences;
    this.random = random;
    this.clock = new GameClock(format, now);
    this.techniqueStartedAt = now;
    this.currentSequence = this.draw();
  }

  /** Enchaînement en cours. */
  get sequence(): Sequence {
    return this.currentSequence;
  }

  /** Indice de l'étape à taper dans l'enchaînement courant. */
  get stepIndex(): number {
    return this.step;
  }

  /** Technique à taper. */
  get current(): Technique {
    const technique = this.currentSequence.steps[this.step];
    if (technique === undefined) throw new Error("Enchaînement sans étape.");
    return technique;
  }

  /** Nombre de caractères déjà validés dans la technique courante. */
  get position(): number {
    return this.typed;
  }

  /**
   * @param now - Instant présent.
   * @returns `true` quand le temps est écoulé ou le parcours terminé.
   */
  isOver(now: Timestamp): boolean {
    return this.clock.isOver(now);
  }

  /** Part des étapes faites, entre 0 et 1, pour un parcours complet. */
  get progress(): Ratio {
    return this.completed / this.sequences.reduce((total, { steps }) => total + steps.length, 0);
  }

  /**
   * Traite un caractère tapé.
   *
   * @param char - Caractère tapé, avec ou sans accent.
   * @param now - Instant de la frappe.
   * @returns `"correct"`, `"error"`, `"completed"` (technique finie) ou `"ignored"`
   * (partie finie, ou caractère vide une fois sans accent).
   * @remarks Une erreur ne fait pas avancer : il faut taper le bon caractère. Elle remet le combo à 0.
   */
  type(char: string, now: Timestamp): TypeResultDto {
    const typedChar = normalize(char);
    if (typedChar === "" || this.isOver(now)) return "ignored";

    const target = normalize(this.current.name);
    if (typedChar !== target[this.typed]) {
      this.wrongKeys++;
      this.techniqueErrors++;
      this.sequenceErrors++;
      this.combo = 0;
      return "error";
    }

    this.correctKeys++;
    this.typed++;
    if (this.typed < target.length) return "correct";

    this.completeTechnique(target.length, now);
    return "completed";
  }

  /**
   * @param now - Instant présent.
   * @returns Les statistiques de la partie à cet instant.
   */
  stats(now: Timestamp): TypingStatsDto {
    const keys = this.correctKeys + this.wrongKeys;
    const elapsedMinutes = this.clock.elapsedMs(now) / 60_000;
    return toDto(TypingStatsDto, {
      score: this.score,
      combo: this.combo,
      bestCombo: this.bestCombo,
      multiplier: multiplierFor(this.combo),
      completed: this.completed,
      completedSequences: this.completedSequences,
      accuracy: keys === 0 ? 1 : this.correctKeys / keys,
      wpm: elapsedMinutes === 0 ? 0 : this.correctKeys / 5 / elapsedMinutes,
      elapsedMs: this.clock.elapsedMs(now),
      timeBonus: this.timeBonus,
    });
  }

  private completeTechnique(length: number, now: Timestamp): void {
    if (this.techniqueErrors === 0) {
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
    }

    const seconds = Math.max(0.001, (now - this.techniqueStartedAt) / 1000);
    const speedFactor = Math.min(
      MAX_SPEED_FACTOR,
      Math.max(MIN_SPEED_FACTOR, length / seconds / REFERENCE_SPEED),
    );
    const accuracy = length / (length + this.techniqueErrors);
    this.score += Math.round(length * POINTS_PER_CHAR * speedFactor * accuracy * multiplierFor(this.combo));

    this.completed++;
    this.typed = 0;
    this.techniqueErrors = 0;
    this.techniqueStartedAt = now;
    this.step++;
    if (this.step === this.currentSequence.steps.length) this.completeSequence(now);
  }

  private completeSequence(now: Timestamp): void {
    const { length } = this.currentSequence.steps;
    if (length > 1 && this.sequenceErrors === 0) {
      this.score += length * SEQUENCE_BONUS_PER_STEP;
    }
    this.completedSequences++;
    this.step = 0;
    this.sequenceErrors = 0;
    if (this.clock.format === "fullRun" && this.completedSequences === this.sequences.length) {
      this.clock.finish(now);
      this.timeBonus = timeBonusFor(this.clock.elapsedMs(now));
      this.score += this.timeBonus;
      return;
    }
    this.currentSequence = this.draw(this.currentSequence);
  }

  /** Pioche sans remise ; au hasard, le nouveau paquet ne recommence pas par `previous`. */
  private draw(previous?: Sequence): Sequence {
    if (this.deck.length === 0 && this.clock.format === "fullRun") {
      this.deck = this.sequences.toReversed(); // on pioche par la fin
    } else if (this.deck.length === 0) {
      this.deck = shuffle(this.sequences, this.random);
      if (this.deck.length > 1 && this.deck.at(-1) === previous) this.deck.reverse();
    }
    const next = this.deck.pop();
    if (next === undefined) throw new Error("La liste d'enchaînements est vide.");
    return next;
  }
}
