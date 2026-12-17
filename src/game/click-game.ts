import { GameClock, timeBonusFor } from "./clock.ts";
import { ClickStatsDto, toDto, type ClickResultDto } from "../dto/dto.ts";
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
import type { Ratio, TechniqueName, Timestamp } from "../types.ts";

// Même principe que typing-game.ts : logique pure, l'instant présent est passé en paramètre.

const MIN_CARDS = 6;
/** Cartes pièges toujours présentes, même pour un long enchaînement. */
const MIN_DECOYS = 2;
const POINTS_PER_CARD = 100;
/** Temps de réponse (s) qui donne un bonus de vitesse de ×1. */
const REFERENCE_SECONDS = 2;
const MIN_SPEED_FACTOR = 0.5;
const MAX_SPEED_FACTOR = 2;

/** Points maximaux pour une carte : réponse rapide, sans faute, multiplicateur ×5. */
export const MAX_POINTS_PER_CARD = POINTS_PER_CARD * MAX_SPEED_FACTOR * MAX_MULTIPLIER;

interface Round {
  readonly sequence: Sequence;
  readonly cards: readonly Technique[];
}

/**
 * Jeu de clics : trouver les bonnes cartes, étape par étape, parmi des pièges.
 *
 * @remarks Logique pure, sans DOM : chaque méthode reçoit l'instant présent.
 */
export class ClickGame implements GameStatus {
  private readonly sequences: readonly Sequence[];
  private readonly random: () => number;
  private readonly pool: readonly Technique[];
  /** Chronomètre de la partie. */
  readonly clock: GameClock;
  private round: Round;
  private shuffles = 0;
  private step = 0;
  private stepStartedAt: Timestamp;
  private stepErrors = 0;
  private roundErrors = 0;

  private score = 0;
  private combo = 0;
  private bestCombo = 0;
  private found = 0;
  private completedSequences = 0;
  private timeBonus = 0;
  private errors = 0;

  /**
   * @param sequences - Enchaînements à trouver ; dans l'ordre pour un parcours complet.
   * @param pool - Techniques où piocher les cartes pièges.
   * @param now - Instant du début de la partie.
   * @param options - Réglages ; par défaut, partie de 60 s au hasard.
   * @throws Error si `sequences` est vide.
   */
  constructor(
    sequences: readonly Sequence[],
    pool: readonly Technique[],
    now: Timestamp,
    options: Partial<GameOptions> = {},
  ) {
    const { format, random } = withDefaults(options);
    this.sequences = sequences;
    this.random = random;
    this.pool = pool;
    this.clock = new GameClock(format, now);
    this.stepStartedAt = now;
    this.round = this.deal();
  }

  /** Change à chaque nouvel enchaînement, même si c'est le même qui revient. */
  get roundNumber(): number {
    return this.completedSequences;
  }

  /** Change à chaque fois que les cartes sont mélangées. */
  get shuffleNumber(): number {
    return this.shuffles;
  }

  /** Enchaînement en cours. */
  get sequence(): Sequence {
    return this.round.sequence;
  }

  /** Indice de l'étape à trouver dans l'enchaînement courant. */
  get stepIndex(): number {
    return this.step;
  }

  /** Technique à trouver. */
  get target(): Technique {
    const technique = this.round.sequence.steps[this.step];
    if (technique === undefined) throw new Error("Enchaînement sans étape.");
    return technique;
  }

  /** Remélangées après chaque clic. */
  get cards(): readonly Technique[] {
    return this.round.cards;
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
    return this.found / this.sequences.reduce((total, { steps }) => total + steps.length, 0);
  }

  /**
   * Traite un clic sur une carte.
   *
   * @param name - Nom de la technique de la carte cliquée.
   * @param now - Instant du clic.
   * @returns `"correct"`, `"error"`, ou `"ignored"` si la partie est finie ou si aucune carte ne porte ce nom.
   * @remarks Après chaque clic, les cartes sont remélangées : celle qui vient d'être cliquée change
   * toujours de place. Une erreur remet le combo à 0.
   */
  pick(name: TechniqueName, now: Timestamp): ClickResultDto {
    const card = this.cards.find((technique) => technique.name === name);
    if (card === undefined || this.isOver(now)) return "ignored";

    if (name !== this.target.name) {
      this.errors++;
      this.stepErrors++;
      this.roundErrors++;
      this.combo = 0;
      this.reshuffle(card);
      return "error";
    }

    this.found++;
    if (this.stepErrors === 0) {
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
    }
    const seconds = Math.max(0.001, (now - this.stepStartedAt) / 1000);
    const speedFactor = Math.min(MAX_SPEED_FACTOR, Math.max(MIN_SPEED_FACTOR, REFERENCE_SECONDS / seconds));
    const accuracy = 1 / (1 + this.stepErrors);
    this.score += Math.round(POINTS_PER_CARD * speedFactor * accuracy * multiplierFor(this.combo));

    this.stepErrors = 0;
    this.stepStartedAt = now;
    this.step++;
    if (this.step === this.round.sequence.steps.length) this.completeSequence(now);
    else this.reshuffle(card);
    return "correct";
  }

  /**
   * @param now - Instant présent.
   * @returns Les statistiques de la partie à cet instant.
   */
  stats(now: Timestamp): ClickStatsDto {
    const clicks = this.found + this.errors;
    const elapsedSeconds = this.clock.elapsedMs(now) / 1000;
    return toDto(ClickStatsDto, {
      score: this.score,
      combo: this.combo,
      bestCombo: this.bestCombo,
      multiplier: multiplierFor(this.combo),
      found: this.found,
      completedSequences: this.completedSequences,
      accuracy: clicks === 0 ? 1 : this.found / clicks,
      averageSeconds: this.found === 0 ? null : elapsedSeconds / this.found,
      elapsedMs: this.clock.elapsedMs(now),
      timeBonus: this.timeBonus,
    });
  }

  /** Mélange les mêmes cartes ; celle qui vient d'être cliquée change toujours de place. */
  private reshuffle(clicked: Technique): void {
    const { sequence, cards } = this.round;
    const index = cards.indexOf(clicked);
    let shuffled = shuffle(cards, this.random);
    if (shuffled[index] === clicked) shuffled = [...shuffled.slice(1), ...shuffled.slice(0, 1)];
    this.round = { sequence, cards: shuffled };
    this.shuffles++;
  }

  private completeSequence(now: Timestamp): void {
    const { sequence } = this.round;
    const { length } = sequence.steps;
    if (length > 1 && this.roundErrors === 0) this.score += length * SEQUENCE_BONUS_PER_STEP;
    this.completedSequences++;
    this.step = 0;
    this.roundErrors = 0;
    if (this.clock.format === "fullRun" && this.completedSequences === this.sequences.length) {
      this.clock.finish(now);
      this.timeBonus = timeBonusFor(this.clock.elapsedMs(now));
      this.score += this.timeBonus;
      return;
    }
    this.round = this.deal(sequence);
    this.shuffles++;
  }

  /** Enchaînement suivant ; au hasard, différent du précédent s'il y a le choix. */
  private nextSequence(previous?: Sequence): Sequence {
    const [random = previous] = shuffle(
      this.sequences.filter((candidate) => candidate !== previous),
      this.random,
    );
    const next =
      this.clock.format === "fullRun" ? this.sequences[this.completedSequences] : random;
    if (next === undefined) throw new Error("La liste d'enchaînements est vide.");
    return next;
  }

  /** Prépare l'enchaînement suivant, avec ses cartes et des pièges. */
  private deal(previous?: Sequence): Round {
    const sequence = this.nextSequence(previous);
    // Une technique répétée dans l'enchaînement n'a qu'une carte, à cliquer plusieurs fois.
    const needed = new Map(sequence.steps.map((technique) => [technique.name, technique]));
    const decoyCount = Math.max(MIN_DECOYS, MIN_CARDS - needed.size);
    const decoys = shuffle(
      this.pool.filter(({ name }) => !needed.has(name)),
      this.random,
    ).slice(0, decoyCount);
    return { sequence, cards: shuffle([...needed.values(), ...decoys], this.random) };
  }
}
