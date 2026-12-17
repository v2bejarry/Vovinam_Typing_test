import type { BestScoreDto, ProfileDto } from "./api/contract.ts";

// Alias de types communs : ils donnent un nom à ce que représente un nombre ou une chaîne.
// Un alias n'est qu'un autre nom pour le même type : TypeScript accepte des `Seconds`
// là où il attend des `Milliseconds`. Le nom sert à la lecture, pas au contrôle.

/** Instant donné par `performance.now()`, en millisecondes. */
export type Timestamp = number;

/** Durée en millisecondes. */
export type Milliseconds = number;

/** Durée en secondes. */
export type Seconds = number;

/** Points de score. */
export type Points = number;

/** Proportion entre 0 et 1 (précision, avancée, remplissage d'une barre). */
export type Ratio = number;

/** Nom vietnamien d'une technique, avec ses accents. */
export type TechniqueName = string;

/** Fonction appelée sans argument : bouton, fin de partie, arrêt d'un minuteur… */
export type Action = () => void;

/** Fonction appelée à chaque rafraîchissement, avec l'instant présent. */
export type TickHandler = (now: Timestamp) => void;

/** Fonction appelée pour chaque caractère tapé. */
export type CharHandler = (char: string) => void;

/** Jeu choisi dans le menu. */
export type GameKind = "typing" | "clicks";

/** Contenu d'une partie : des Chiến lược, le Nhập môn quyền ou des techniques isolées. */
export type Mode = "chienLuoc" | "nhapMon" | "single";

/** Numéros du premier et du dernier Chiến lược choisis, inclus. */
export interface ChienLuocRange {
  /** Numéro du premier Chiến lược, à partir de 1. */
  readonly first: number;
  /** Numéro du dernier Chiến lược, au moins égal à `first`. */
  readonly last: number;
}

/**
 * Valeurs brutes du slider, telles que les donnent les `<input>` : du texte.
 *
 * @remarks Elles doivent passer par `RangeInput` (voir input/inputs.ts) avant d'être utilisées.
 */
export type RangeForm = Readonly<Record<keyof ChienLuocRange, string>>;

/**
 * Record affiché en fin de partie : le score et la date d'un `BestScoreDto` (voir api/contract.ts),
 * plus de quoi savoir s'il vient d'être battu.
 */
export type BestScore = Pick<BestScoreDto, "score" | "playedAt"> & {
  /** `true` si la partie qui vient de finir a battu l'ancien record. */
  readonly isNew: boolean;
};

/**
 * Sort d'une partie terminée (union discriminée par `status`) :
 * - `guest` : joueur non connecté, rien n'est enregistré ;
 * - `saved` : partie enregistrée par le serveur ;
 * - `failed` : le serveur a refusé la partie ou n'a pas répondu.
 */
export type SaveOutcome =
  | {
      /** Joueur non connecté. */
      readonly status: "guest";
    }
  | {
      /** Partie enregistrée. */
      readonly status: "saved";
      /** Record de ce jeu dans ce mode. */
      readonly best: BestScore;
      /** XP gagnée par la partie. */
      readonly xpGained: number;
      /** Profil mis à jour. */
      readonly profile: ProfileDto;
    }
  | {
      /** Partie refusée, ou serveur muet. */
      readonly status: "failed";
      /** Explication à afficher. */
      readonly message: string;
    };
