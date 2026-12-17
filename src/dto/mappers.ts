import type { ClickGame } from "../game/click-game.ts";
import { GAME_DURATION_MS } from "../game/clock.ts";
import { ClickStateDto, TypingStateDto, toDto, type HudDto, type Plain, type SequenceDto, type StatsDto } from "./dto.ts";
import type { GameStatus } from "../game/game-common.ts";
import type { Sequence } from "../data/techniques.ts";
import type { Timestamp } from "../types.ts";
import type { TypingGame } from "../game/typing-game.ts";

// Conversion de l'état des jeux en DTO pour l'affichage.

/** Ce que le bandeau lit dans un jeu : son état, plus ses statistiques (intersection). */
type HudSource = GameStatus & { stats(now: Timestamp): StatsDto };

function hud(game: HudSource, now: Timestamp): Plain<HudDto> {
  const { score, combo, multiplier, elapsedMs } = game.stats(now);
  const remainingMs = game.clock.format === "timed" ? GAME_DURATION_MS - elapsedMs : null;
  const gauge = remainingMs === null ? game.progress : remainingMs / GAME_DURATION_MS;
  return { score, combo, multiplier, elapsedMs, remainingMs, gauge };
}

function sequence({ title, steps }: Sequence, stepIndex: number): Plain<SequenceDto> {
  return { title, steps: steps.map(({ name }) => name), stepIndex };
}

/**
 * @param game - Partie de frappe en cours.
 * @param now - Instant présent.
 * @returns Ce que l'écran de frappe doit afficher.
 */
export function toTypingStateDto(game: TypingGame, now: Timestamp): TypingStateDto {
  return toDto(TypingStateDto, {
    hud: hud(game, now),
    sequence: sequence(game.sequence, game.stepIndex),
    current: game.current, // une Technique : toDto ne garde que le nom et la traduction
    position: game.position,
  });
}

/**
 * @param game - Partie de clics en cours.
 * @param now - Instant présent.
 * @returns Ce que l'écran de clics doit afficher.
 */
export function toClickStateDto(game: ClickGame, now: Timestamp): ClickStateDto {
  return toDto(ClickStateDto, {
    hud: hud(game, now),
    sequence: sequence(game.sequence, game.stepIndex),
    cards: game.cards.map(({ name }) => name),
    roundNumber: game.roundNumber,
    shuffleNumber: game.shuffleNumber,
  });
}
