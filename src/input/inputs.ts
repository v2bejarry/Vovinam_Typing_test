import "reflect-metadata";
import { Type, plainToInstance, type ClassConstructor } from "class-transformer";
import {
  IsInt,
  Max,
  Min,
  Validate,
  ValidatorConstraint,
  validateSync,
  type ValidationArguments,
  type ValidationError,
  type ValidatorConstraintInterface,
} from "class-validator";
import { CHIEN_LUOC } from "../data/techniques.ts";
import type { ChienLuocRange } from "../types.ts";

// Données en entrée : tout ce qui vient de l'extérieur du code (slider, formulaires,
// stockage du navigateur, requêtes reçues par le serveur, réponses du serveur) passe par
// une classe Input ou DTO. plainToInstance la remplit, validateSync vérifie ses règles.
// Ailleurs, le code peut alors faire confiance aux données.

/**
 * Messages des règles non respectées, objets imbriqués compris.
 *
 * @param errors - Erreurs renvoyées par class-validator.
 * @returns Un message par règle non respectée.
 */
export function errorMessages(errors: readonly ValidationError[]): string[] {
  return errors.flatMap(({ constraints = {}, children = [] }) => [
    ...Object.values(constraints),
    ...errorMessages(children),
  ]);
}

/** Erreur levée quand des données en entrée ne respectent pas les règles de leur classe. */
export class InvalidInputError extends Error {
  /** Détail de chaque règle non respectée. */
  readonly errors: readonly ValidationError[];
  /** Un message lisible par règle non respectée. */
  readonly messages: readonly string[];

  /** @param errors - Erreurs renvoyées par class-validator. */
  constructor(errors: readonly ValidationError[]) {
    const messages = errors.length === 0 ? ["les données reçues ne sont pas un objet"] : errorMessages(errors);
    super(`Données invalides : ${messages.join(" ; ")}`);
    this.name = "InvalidInputError";
    this.errors = errors;
    this.messages = messages;
  }
}

/**
 * Type guard : vrai pour un objet simple, comme celui que donne `JSON.parse`.
 *
 * @param value - Valeur de type inconnu.
 * @returns `true` si `value` est un objet, ni `null` ni un tableau. TypeScript le sait alors.
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Transforme des données brutes en instance de `cls`, puis vérifie ses règles.
 *
 * @typeParam T - Classe Input attendue.
 * @param cls - Classe Input qui porte les décorateurs de validation.
 * @param data - Données brutes, de type inconnu.
 * @returns Une instance de `cls` valide. Les propriétés sans règle sont retirées.
 * @throws {@link InvalidInputError} si `data` n'est pas un objet ou ne respecte pas les règles.
 * @example
 * ```ts
 * parseInput(RangeInput, { first: "3", last: "7" }); // RangeInput { first: 3, last: 7 }
 * parseInput(RangeInput, { first: "7", last: "3" }); // InvalidInputError
 * ```
 */
export function parseInput<T extends object>(cls: ClassConstructor<T>, data: unknown): T {
  if (!isPlainObject(data)) throw new InvalidInputError([]);
  // exposeDefaultValues : un champ absent garde sa valeur par défaut (voir PageInput).
  const input = plainToInstance(cls, data, { exposeDefaultValues: true });
  const errors = validateSync(input, { whitelist: true });
  if (errors.length > 0) throw new InvalidInputError(errors);
  return input;
}

/**
 * Comme {@link parseInput}, sans lever d'erreur.
 *
 * @typeParam T - Classe Input attendue.
 * @param cls - Classe Input qui porte les décorateurs de validation.
 * @param data - Données brutes, de type inconnu.
 * @returns Une instance valide, ou `undefined` si les données sont invalides.
 */
export function tryParseInput<T extends object>(cls: ClassConstructor<T>, data: unknown): T | undefined {
  try {
    return parseInput(cls, data);
  } catch (error) {
    if (error instanceof InvalidInputError) return undefined;
    throw error; // une autre erreur est un bug : on ne la cache pas
  }
}

/** Règle : le dernier Chiến lược ne vient pas avant le premier. */
@ValidatorConstraint({ name: "notBeforeFirst" })
class NotBeforeFirst implements ValidatorConstraintInterface {
  /**
   * @param last - Valeur du champ `last`, déjà convertie en nombre si possible.
   * @param args - Contexte de class-validator, dont l'objet entier.
   * @returns `true` si `last` est un nombre supérieur ou égal à `first`.
   */
  validate(last: unknown, args?: ValidationArguments): boolean {
    // Narrowing : `object` est d'abord un simple `object`, puis une RangeInput.
    const object = args?.object;
    return object instanceof RangeInput && typeof last === "number" && last >= object.first;
  }

  /** @returns Le message d'erreur affiché si la règle n'est pas respectée. */
  defaultMessage(): string {
    return "le dernier Chiến lược ne peut pas venir avant le premier";
  }
}

const COUNT = CHIEN_LUOC.length;

/**
 * Chiến lược choisis avec le slider, ou relus dans le stockage du navigateur.
 *
 * @remarks Le slider donne du texte (`"3"`) : `@Type(() => Number)` le convertit en nombre.
 */
export class RangeInput implements ChienLuocRange {
  /** Numéro du premier Chiến lược, à partir de 1. */
  @Type(() => Number)
  @IsInt({ message: "le premier Chiến lược doit être un nombre entier" })
  @Min(1, { message: "le premier Chiến lược est au moins le n° 1" })
  @Max(COUNT, { message: `le premier Chiến lược est au plus le n° ${COUNT}` })
  readonly first!: number;

  /** Numéro du dernier Chiến lược, au moins égal à `first`. */
  @Type(() => Number)
  @IsInt({ message: "le dernier Chiến lược doit être un nombre entier" })
  @Min(1, { message: "le dernier Chiến lược est au moins le n° 1" })
  @Max(COUNT, { message: `le dernier Chiến lược est au plus le n° ${COUNT}` })
  @Validate(NotBeforeFirst)
  readonly last!: number;
}
