import type { ClassConstructor } from "class-transformer";
import {
  ErrorDto,
  GameFinishDto,
  GameStartDto,
  HistoryPageDto,
  LeaderboardDto,
  ProfileDto,
  SessionDto,
  type LoginInput,
  type RegisterInput,
} from "./contract.ts";
import { InvalidInputError, parseInput, tryParseInput } from "../input/inputs.ts";
import type { GameKind, Mode } from "../types.ts";
import type { GameResult } from "../game/result-check.ts";
import type { SkinId } from "../data/levels.ts";

// Appels au serveur. Ce qu'il renvoie est une donnée venue de l'extérieur : chaque réponse
// passe par parseInput avec sa classe DTO avant d'être utilisée.

/** Adresse d'une route de l'API (type littéral gabarit). */
type ApiPath = `/api/${string}`;

/** Méthodes HTTP utilisées. */
type Method = "GET" | "POST" | "PUT";

/** Identifiants envoyés à l'inscription et à la connexion. */
export type Credentials = Pick<RegisterInput & LoginInput, "username" | "password">;

/** Erreur d'un appel au serveur, avec un message à afficher au joueur. */
export class ApiError extends Error {
  /** Code HTTP, ou 0 si le serveur n'a pas répondu. */
  readonly status: number;
  /** Détail, une ligne par problème. */
  readonly details: readonly string[];

  /**
   * @param status - Code HTTP, ou 0.
   * @param message - Message principal.
   * @param details - Détail.
   */
  constructor(status: number, message: string, details: readonly string[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

/**
 * Envoie une requête et lit la réponse JSON, sans la valider.
 *
 * @param method - Méthode HTTP.
 * @param path - Route de l'API.
 * @param body - Corps envoyé en JSON, ou rien.
 * @returns La réponse lue, de type inconnu ; `null` si elle est vide ou illisible.
 * @throws {@link ApiError} si le serveur ne répond pas ou renvoie une erreur.
 */
async function send(method: Method, path: ApiPath, body?: object): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Le serveur ne répond pas. Vérifie ta connexion, puis réessaie.");
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text === "" ? null : JSON.parse(text);
  } catch {
    // réponse illisible : traitée plus bas
  }
  if (!response.ok) {
    const error = tryParseInput(ErrorDto, data);
    throw new ApiError(response.status, error?.error ?? `Erreur du serveur (${response.status}).`, error?.details ?? []);
  }
  return data;
}

/**
 * Envoie une requête et valide la réponse.
 *
 * @typeParam T - Classe DTO attendue.
 * @param cls - Classe DTO de la réponse.
 * @param method - Méthode HTTP.
 * @param path - Route de l'API.
 * @param body - Corps envoyé en JSON, ou rien.
 * @returns La réponse, validée.
 * @throws {@link ApiError} si le serveur ne répond pas, renvoie une erreur ou une réponse invalide.
 */
async function request<T extends object>(cls: ClassConstructor<T>, method: Method, path: ApiPath, body?: object): Promise<T> {
  const data = await send(method, path, body);
  try {
    return parseInput(cls, data);
  } catch (error) {
    if (error instanceof InvalidInputError) throw new ApiError(500, "Réponse du serveur invalide.", error.messages);
    throw error;
  }
}

/** Appels au serveur, un par route. */
export interface ApiClient {
  /** @returns La session en cours : le profil, ou `null` pour un invité. */
  session(): Promise<SessionDto>;
  /**
   * @param credentials - Pseudo et mot de passe.
   * @returns La session du compte créé.
   */
  register(credentials: Credentials): Promise<SessionDto>;
  /**
   * @param credentials - Pseudo et mot de passe.
   * @returns La session ouverte.
   */
  login(credentials: Credentials): Promise<SessionDto>;
  /** Ferme la session. */
  logout(): Promise<void>;
  /**
   * @param kind - Jeu lancé.
   * @param mode - Mode lancé.
   * @returns L'identifiant de la partie, à rappeler avec son résultat.
   */
  startGame(kind: GameKind, mode: Mode): Promise<GameStartDto>;
  /**
   * @param gameId - Identifiant donné par `startGame`.
   * @param result - Résultat de la partie.
   * @returns La partie enregistrée, le profil mis à jour et les skins débloqués.
   */
  finishGame(gameId: string, result: GameResult): Promise<GameFinishDto>;
  /**
   * @param page - Numéro de page, à partir de 1.
   * @returns Une page de l'historique.
   */
  history(page: number): Promise<HistoryPageDto>;
  /** @returns Le top 10, et la ligne du joueur connecté. */
  leaderboard(): Promise<LeaderboardDto>;
  /**
   * @param skin - Skin à équiper.
   * @returns Le profil mis à jour.
   */
  equipSkin(skin: SkinId): Promise<ProfileDto>;
}

/** Client de l'API, utilisé par main.ts. */
export const api: ApiClient = {
  session: () => request(SessionDto, "GET", "/api/session"),
  register: (credentials) => request(SessionDto, "POST", "/api/auth/register", credentials),
  login: (credentials) => request(SessionDto, "POST", "/api/auth/login", credentials),
  logout: async () => {
    await send("POST", "/api/auth/logout", {});
  },
  startGame: (kind, mode) => request(GameStartDto, "POST", "/api/games", { kind, mode }),
  finishGame: (gameId, result) =>
    request(GameFinishDto, "POST", `/api/games/${encodeURIComponent(gameId)}/result`, result),
  history: (page) => request(HistoryPageDto, "GET", `/api/games?page=${page}&pageSize=10`),
  leaderboard: () => request(LeaderboardDto, "GET", "/api/leaderboard"),
  equipSkin: (skin) => request(ProfileDto, "PUT", "/api/profile/skin", { skin }),
};
