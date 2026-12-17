import "reflect-metadata";
import { Expose, Transform, Type } from "class-transformer";
import {
  IsArray,
  IsDate,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";
import { SKIN_IDS, type SkinId } from "../data/levels.ts";
import type { GameKind, Milliseconds, Mode, Points } from "../types.ts";
import type { GameResult } from "../game/result-check.ts";

// Contrat de l'API, partagé par le client et le serveur.
// - Les classes `…Input` décrivent ce que le client envoie : le serveur les valide.
// - Les classes `…Dto` décrivent ce que le serveur renvoie : il les crée avec toDto
//   (seuls les champs @Expose partent, jamais le hachage du mot de passe), et le client
//   les valide à leur arrivée, comme toute donnée venue de l'extérieur.

/** Nom affiché de chaque jeu ; ses clés servent aussi à valider le jeu reçu. */
export const GAME_LABELS: Readonly<Record<GameKind, string>> = { typing: "Frappe", clicks: "Clics" };

/** Nom affiché de chaque mode ; ses clés servent aussi à valider le mode reçu. */
export const MODE_LABELS: Readonly<Record<Mode, string>> = {
  chienLuoc: "Chiến lược",
  nhapMon: "Nhập môn quyền",
  single: "Techniques isolées",
};

/** Plus grand nombre de lignes par page d'historique. */
export const MAX_PAGE_SIZE = 50;

const trim = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim() : value);

// --- Requêtes ---------------------------------------------------------------

/** Inscription : pseudo et mot de passe. */
export class RegisterInput {
  /** Pseudo unique, sans tenir compte des majuscules. Les espaces autour sont retirés. */
  @Expose()
  @Transform(trim)
  @IsString({ message: "le pseudo doit être un texte" })
  @Length(3, 20, { message: "le pseudo doit faire entre 3 et 20 caractères" })
  @Matches(/^[A-Za-z0-9_-]*$/, {
    message: "le pseudo ne peut contenir que des lettres sans accent, des chiffres, « _ » et « - »",
  })
  readonly username!: string;

  /** Mot de passe, gardé seulement sous forme hachée. */
  @Expose()
  @IsString({ message: "le mot de passe doit être un texte" })
  @Length(8, 128, { message: "le mot de passe doit faire entre 8 et 128 caractères" })
  readonly password!: string;
}

/** Connexion : pseudo et mot de passe. Les règles de forme ne sont vérifiées qu'à l'inscription. */
export class LoginInput {
  /** Pseudo. Les espaces autour sont retirés. */
  @Expose()
  @Transform(trim)
  @IsString({ message: "le pseudo doit être un texte" })
  @IsNotEmpty({ message: "indique ton pseudo" })
  readonly username!: string;

  /** Mot de passe. */
  @Expose()
  @IsString({ message: "le mot de passe doit être un texte" })
  @IsNotEmpty({ message: "indique ton mot de passe" })
  readonly password!: string;
}

/** Début d'une partie : le serveur note l'heure, pour vérifier la durée annoncée à la fin. */
export class GameStartInput {
  /** Jeu lancé. */
  @Expose()
  @IsIn(Object.keys(GAME_LABELS), { message: "jeu inconnu" })
  readonly kind!: GameKind;

  /** Mode lancé. */
  @Expose()
  @IsIn(Object.keys(MODE_LABELS), { message: "mode inconnu" })
  readonly mode!: Mode;
}

/** Résultat d'une partie, envoyé à la fin. */
export class GameResultInput implements GameResult {
  /** Score final, bonus compris. */
  @Expose()
  @IsInt({ message: "le score doit être un nombre entier" })
  @Min(0, { message: "le score ne peut pas être négatif" })
  readonly score!: Points;

  /** Précision, en pourcentage. */
  @Expose()
  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: "la précision doit être un nombre" })
  @Min(0, { message: "la précision est au moins 0 %" })
  @Max(100, { message: "la précision est au plus 100 %" })
  readonly accuracy!: number;

  /** Vitesse, en mots par minute. */
  @Expose()
  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: "la vitesse doit être un nombre" })
  @Min(0, { message: "la vitesse ne peut pas être négative" })
  readonly speed!: number;

  /** Durée de la partie, en millisecondes. */
  @Expose()
  @IsInt({ message: "la durée doit être un nombre entier de millisecondes" })
  @Min(1, { message: "la durée doit être positive" })
  @Max(24 * 3_600_000, { message: "la durée est au plus 24 h" })
  readonly durationMs!: Milliseconds;
}

/** Skin à équiper. */
export class SkinInput {
  /** Identifiant du skin. */
  @Expose()
  @IsIn(SKIN_IDS, { message: "skin inconnu" })
  readonly skin!: SkinId;
}

/**
 * Page d'historique demandée, lue dans l'adresse (`?page=2&pageSize=10`).
 *
 * @remarks Les paramètres d'une adresse sont du texte : `@Type(() => Number)` les convertit.
 */
export class PageInput {
  /** Numéro de page, à partir de 1. */
  @Expose()
  @Type(() => Number)
  @IsInt({ message: "le numéro de page doit être un nombre entier" })
  @Min(1, { message: "le numéro de page est au moins 1" })
  readonly page: number = 1;

  /** Nombre de parties par page. */
  @Expose()
  @Type(() => Number)
  @IsInt({ message: "la taille de page doit être un nombre entier" })
  @Min(1, { message: "la taille de page est au moins 1" })
  @Max(MAX_PAGE_SIZE, { message: `la taille de page est au plus ${MAX_PAGE_SIZE}` })
  readonly pageSize: number = 10;
}

// --- Réponses ---------------------------------------------------------------

/** Profil du joueur connecté. Le niveau et les skins débloqués sont calculés par le serveur. */
export class ProfileDto {
  /** Pseudo. */
  @Expose() @IsString() readonly username!: string;
  /** Niveau atteint. */
  @Expose() @IsInt() @Min(1) readonly level!: number;
  /** XP totale. */
  @Expose() @IsInt() @Min(0) readonly xp!: number;
  /** XP requise pour le niveau atteint. */
  @Expose() @IsInt() @Min(0) readonly levelXp!: number;
  /** XP requise pour le niveau suivant, ou `null` au dernier niveau. */
  @Expose() @IsOptional() @IsInt() readonly nextLevelXp!: number | null;
  /** Meilleur score, tous jeux et modes confondus, ou `null` sans partie. */
  @Expose() @IsOptional() @IsInt() readonly bestScore!: Points | null;
  /** Skin équipé. */
  @Expose() @IsIn(SKIN_IDS) readonly skin!: SkinId;
  /** Skins que le joueur peut équiper. */
  @Expose() @IsArray() @IsIn(SKIN_IDS, { each: true }) readonly unlockedSkins!: readonly SkinId[];
}

/** Session en cours : le profil, ou `null` pour un invité. */
export class SessionDto {
  /** Profil du joueur connecté, ou `null`. */
  @Expose() @IsOptional() @ValidateNested() @Type(() => ProfileDto) readonly profile!: ProfileDto | null;
}

/** Partie commencée côté serveur. */
export class GameStartDto {
  /** Identifiant à rappeler pour envoyer le résultat. */
  @Expose() @IsString() @IsNotEmpty() readonly gameId!: string;
}

/** Partie enregistrée. */
export class GameRecordDto {
  /** Identifiant. */
  @Expose() @IsInt() readonly id!: number;
  /** Jeu joué. */
  @Expose() @IsIn(Object.keys(GAME_LABELS)) readonly kind!: GameKind;
  /** Mode joué. */
  @Expose() @IsIn(Object.keys(MODE_LABELS)) readonly mode!: Mode;
  /** Score. */
  @Expose() @IsInt() readonly score!: Points;
  /** Précision, en pourcentage. */
  @Expose() @IsNumber() readonly accuracy!: number;
  /** Vitesse, en mots par minute. */
  @Expose() @IsNumber() readonly speed!: number;
  /** Durée. */
  @Expose() @IsInt() readonly durationMs!: Milliseconds;
  /** XP gagnée. */
  @Expose() @IsInt() readonly xp!: number;
  /** Date de la partie. JSON ne connaît pas les dates : `@Type(() => Date)` la recrée. */
  @Expose() @Type(() => Date) @IsDate() readonly playedAt!: Date;
}

/** Une page de l'historique, de la partie la plus récente à la plus ancienne. */
export class HistoryPageDto {
  /** Parties de la page. */
  @Expose() @IsArray() @ValidateNested({ each: true }) @Type(() => GameRecordDto) readonly items!: readonly GameRecordDto[];
  /** Numéro de la page. */
  @Expose() @IsInt() readonly page!: number;
  /** Nombre de parties par page. */
  @Expose() @IsInt() readonly pageSize!: number;
  /** Nombre total de parties. */
  @Expose() @IsInt() readonly total!: number;
}

/** Ligne du classement. */
export class LeaderboardEntryDto {
  /** Rang ; deux joueurs à égalité ont le même. */
  @Expose() @IsInt() readonly rank!: number;
  /** Pseudo. */
  @Expose() @IsString() readonly username!: string;
  /** Niveau. */
  @Expose() @IsInt() readonly level!: number;
  /** Meilleur score. */
  @Expose() @IsInt() readonly bestScore!: Points;
}

/** Classement : les 10 premiers, et la ligne du joueur connecté. */
export class LeaderboardDto {
  /** Les 10 meilleurs joueurs. */
  @Expose() @IsArray() @ValidateNested({ each: true }) @Type(() => LeaderboardEntryDto) readonly top!: readonly LeaderboardEntryDto[];
  /** Ligne du joueur connecté, même hors du top 10 ; `null` pour un invité ou sans partie. */
  @Expose() @IsOptional() @ValidateNested() @Type(() => LeaderboardEntryDto) readonly me!: LeaderboardEntryDto | null;
}

/** Ancien record d'un jeu dans un mode. */
export class BestScoreDto {
  /** Score. */
  @Expose() @IsInt() readonly score!: Points;
  /** Date. */
  @Expose() @Type(() => Date) @IsDate() readonly playedAt!: Date;
}

/** Réponse à l'envoi d'un résultat. */
export class GameFinishDto {
  /** Partie enregistrée. */
  @Expose() @ValidateNested() @Type(() => GameRecordDto) readonly game!: GameRecordDto;
  /** Profil mis à jour : XP, niveau, skins. */
  @Expose() @ValidateNested() @Type(() => ProfileDto) readonly profile!: ProfileDto;
  /** Skins débloqués par cette partie. */
  @Expose() @IsArray() @IsIn(SKIN_IDS, { each: true }) readonly newSkins!: readonly SkinId[];
  /** Record de ce jeu dans ce mode avant cette partie, ou `null` pour une première partie. */
  @Expose() @IsOptional() @ValidateNested() @Type(() => BestScoreDto) readonly previousBest!: BestScoreDto | null;
}

/** Réponse d'erreur. */
export class ErrorDto {
  /** Message principal. */
  @Expose() @IsString() readonly error!: string;
  /** Détail : une ligne par règle non respectée. */
  @Expose() @IsArray() @IsString({ each: true }) readonly details!: readonly string[];
}
