import "reflect-metadata";
import { Expose, Type, plainToInstance, type ClassConstructor } from "class-transformer";
import type { Technique } from "../data/techniques.ts";
import type { Milliseconds, Points, Ratio, Seconds, TechniqueName } from "../types.ts";

// Objets de transfert (DTO) : les seules données de jeu que l'affichage reçoit.
// Ils sont créés par plainToInstance (voir toDto) : seuls les champs marqués
// @Expose sont recopiés, et @Type transforme les objets imbriqués en instances.

/** Réponse du jeu à un caractère tapé. */
export type TypeResultDto = "correct" | "error" | "completed" | "ignored";

/** Réponse du jeu à une carte cliquée. */
export type ClickResultDto = "correct" | "error" | "ignored";

/**
 * Forme simple d'un DTO : les mêmes champs, en lecture seule, avec des objets simples à la
 * place des DTO imbriqués. Les tableaux et les dates sont gardés tels quels.
 *
 * @typeParam T - Classe DTO.
 */
export type Plain<T> = {
  readonly [K in keyof T]: T[K] extends readonly unknown[] | Date ? T[K] : T[K] extends object ? Plain<T[K]> : T[K];
};

/**
 * Crée un DTO à partir d'un objet simple.
 *
 * @typeParam T - Classe DTO.
 * @param cls - Classe DTO à créer.
 * @param plain - Valeurs des champs. TypeScript vérifie qu'il n'en manque aucun.
 * @returns Une instance de `cls`. Les propriétés de `plain` sans `@Expose` sont écartées.
 * @example
 * ```ts
 * toDto(TechniqueDto, { name: "Đấm thẳng", translation: "Coup de poing direct", category: "Poing et main" });
 * // TechniqueDto { name: "Đấm thẳng", translation: "Coup de poing direct" }
 * ```
 */
export function toDto<T extends object>(cls: ClassConstructor<T>, plain: Plain<T>): T {
  return plainToInstance(cls, plain, { excludeExtraneousValues: true });
}

/** Technique affichée. La catégorie ne sert pas à l'affichage : elle n'est pas transmise. */
export class TechniqueDto implements Omit<Technique, "category"> {
  /** Nom vietnamien, à taper ou à reconnaître. */
  @Expose() readonly name!: TechniqueName;
  /** Traduction française. */
  @Expose() readonly translation!: string;
}

/** Enchaînement en cours. */
export class SequenceDto {
  /** Titre affiché au-dessus de l'enchaînement. */
  @Expose() readonly title!: string;
  /** Noms des techniques, dans l'ordre. */
  @Expose() readonly steps!: readonly TechniqueName[];
  /** Indice de l'étape en cours. */
  @Expose() readonly stepIndex!: number;
}

/** Statistiques communes aux deux jeux. */
export class StatsDto {
  /** Score total, bonus de temps compris. */
  @Expose() readonly score!: Points;
  /** Techniques réussies d'affilée sans faute. */
  @Expose() readonly combo!: number;
  /** Plus long combo de la partie. */
  @Expose() readonly bestCombo!: number;
  /** Multiplicateur de score actuel, de ×1 à ×5. */
  @Expose() readonly multiplier!: number;
  /** Enchaînements terminés. */
  @Expose() readonly completedSequences!: number;
  /** Vaut 1 tant que rien n'a été joué. */
  @Expose() readonly accuracy!: Ratio;
  /** Durée de la partie jusqu'ici. */
  @Expose() readonly elapsedMs!: Milliseconds;
  /** Bonus de temps inclus dans le score, accordé à la fin d'un parcours complet. */
  @Expose() readonly timeBonus!: Points;
}

/** Statistiques du jeu de frappe. */
export class TypingStatsDto extends StatsDto {
  /** Techniques terminées. */
  @Expose() readonly completed!: number;
  /** Mots par minute, avec la convention 1 mot = 5 caractères. */
  @Expose() readonly wpm!: number;
}

/** Statistiques du jeu de clics. */
export class ClickStatsDto extends StatsDto {
  /** Bonnes cartes cliquées. */
  @Expose() readonly found!: number;
  /** Temps moyen par carte trouvée, ou `null` si aucune ne l'a été. */
  @Expose() readonly averageSeconds!: Seconds | null;
}

/** Bandeau commun aux deux jeux : une partie des statistiques, plus le temps et la barre. */
export class HudDto implements Pick<StatsDto, "score" | "combo" | "multiplier" | "elapsedMs"> {
  /** Score total. */
  @Expose() readonly score!: Points;
  /** Techniques réussies d'affilée sans faute. */
  @Expose() readonly combo!: number;
  /** Multiplicateur de score actuel, de ×1 à ×5. */
  @Expose() readonly multiplier!: number;
  /** Durée de la partie jusqu'ici. */
  @Expose() readonly elapsedMs!: Milliseconds;
  /** Temps restant, ou `null` si la partie n'a pas de limite de temps. */
  @Expose() readonly remainingMs!: Milliseconds | null;
  /** Remplissage de la barre : temps restant, ou avancée s'il n'y a pas de limite. */
  @Expose() readonly gauge!: Ratio;
}

/** État du jeu de frappe à un instant donné. */
export class TypingStateDto {
  /** Bandeau du haut de l'écran. */
  @Expose() @Type(() => HudDto) readonly hud!: HudDto;
  /** Enchaînement en cours. */
  @Expose() @Type(() => SequenceDto) readonly sequence!: SequenceDto;
  /** Technique à taper. */
  @Expose() @Type(() => TechniqueDto) readonly current!: TechniqueDto;
  /** Nombre de caractères déjà validés dans la technique courante. */
  @Expose() readonly position!: number;
}

/** État du jeu de clics à un instant donné. */
export class ClickStateDto {
  /** Bandeau du haut de l'écran. */
  @Expose() @Type(() => HudDto) readonly hud!: HudDto;
  /** Enchaînement en cours. */
  @Expose() @Type(() => SequenceDto) readonly sequence!: SequenceDto;
  /** Noms des techniques, dans l'ordre des cartes. Un nom n'apparaît qu'une fois. */
  @Expose() readonly cards!: readonly TechniqueName[];
  /** Change à chaque nouvel enchaînement, même si c'est le même qui revient. */
  @Expose() readonly roundNumber!: number;
  /** Change à chaque fois que les cartes sont mélangées. */
  @Expose() readonly shuffleNumber!: number;
}
