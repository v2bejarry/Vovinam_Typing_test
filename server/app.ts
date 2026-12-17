import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from "express";
import type { ClassConstructor } from "class-transformer";
import {
  ErrorDto,
  GameFinishDto,
  GameRecordDto,
  GameResultInput,
  GameStartDto,
  GameStartInput,
  HistoryPageDto,
  LeaderboardDto,
  LeaderboardEntryDto,
  LoginInput,
  PageInput,
  ProfileDto,
  RegisterInput,
  SessionDto,
  SkinInput,
  BestScoreDto,
} from "../src/api/contract.ts";
import { InvalidInputError, parseInput } from "../src/input/inputs.ts";
import { isSkinUnlocked, levelForXp, levelOfSkin, unlockedSkins, xpForScore, xpProgress } from "../src/data/levels.ts";
import { resultProblems } from "../src/game/result-check.ts";
import { toDto, type Plain } from "../src/dto/dto.ts";
import { checkPassword, closeSession, hashPassword, openSession, sessionUser } from "./auth.ts";
import type { Database, GameRow, RankRow, UserRow } from "./db.ts";

// Routes de l'API. Chaque corps de requête passe par une classe Input (parseInput),
// chaque réponse par une classe DTO (toDto) : seuls les champs prévus sortent.

/** Nombre de joueurs dans le classement. */
const LEADERBOARD_SIZE = 10;

/**
 * Écart accepté entre la durée annoncée par le client et le temps mesuré par le serveur :
 * le client démarre son chronomètre un peu avant que le serveur reçoive le début de partie.
 */
const CLOCK_TOLERANCE_MS = 5_000;

/** Erreur à renvoyer au client avec un code HTTP. */
export class HttpError extends Error {
  /** Code HTTP. */
  readonly status: number;
  /** Détail, une ligne par problème. */
  readonly details: readonly string[];

  /**
   * @param status - Code HTTP.
   * @param message - Message affiché au joueur.
   * @param details - Détail, une ligne par problème.
   */
  constructor(status: number, message: string, details: readonly string[] = []) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.details = details;
  }
}

function send<T extends object>(res: Response, status: number, cls: ClassConstructor<T>, plain: Plain<T>): void {
  res.status(status).json(toDto(cls, plain));
}

/** Le corps d'une requête, que TypeScript type `any` : on le range aussitôt en `unknown`. */
function body(req: Request): unknown {
  const data: unknown = req.body;
  return data;
}

/**
 * Type guard : vrai pour une erreur qui porte un code HTTP 4xx, comme celles d'express.json.
 *
 * @param error - Erreur de type inconnu.
 * @returns `true` si `error` a une propriété `status` entre 400 et 499.
 */
function hasClientStatus(error: unknown): error is { status: number } {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  );
}

function profileOf(db: Database, user: UserRow): ProfileDto {
  const { level, xp, levelXp, nextLevelXp } = xpProgress(user.xp);
  return toDto(ProfileDto, {
    username: user.username,
    level,
    xp,
    levelXp,
    nextLevelXp,
    bestScore: db.bestScore(user.id),
    skin: user.skin,
    unlockedSkins: unlockedSkins(user.xp),
  });
}

function gameRecord(game: GameRow): GameRecordDto {
  return toDto(GameRecordDto, game);
}

function rankEntry({ rank, username, xp, bestScore }: RankRow): LeaderboardEntryDto {
  return toDto(LeaderboardEntryDto, { rank, username, level: levelForXp(xp).level, bestScore });
}

/**
 * Crée l'application Express.
 *
 * @param db - Base de données.
 * @returns L'application, avec les routes `/api/…` ; les fichiers du jeu sont servis par main.ts.
 */
export function createApp(db: Database): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  // Une requête qui modifie quelque chose doit être en JSON : un formulaire d'un autre site
  // ne peut pas en envoyer sans l'accord du serveur (protection CSRF, en plus de SameSite).
  const jsonOnly: RequestHandler = (req, _res, next) => {
    if (req.method !== "GET" && !req.is("application/json")) {
      next(new HttpError(415, "Les requêtes doivent être envoyées en JSON."));
    } else {
      next();
    }
  };
  app.use("/api", jsonOnly);

  const requireUser = (req: Request): UserRow => {
    const user = sessionUser(db, req);
    if (user === undefined) throw new HttpError(401, "Connecte-toi pour accéder à cette page.");
    return user;
  };

  app.get("/api/session", (req, res) => {
    const user = sessionUser(db, req);
    send(res, 200, SessionDto, { profile: user === undefined ? null : profileOf(db, user) });
  });

  app.post("/api/auth/register", async (req, res) => {
    const { username, password } = parseInput(RegisterInput, body(req));
    const user = db.createUser(username, await hashPassword(password));
    if (user === undefined) throw new HttpError(409, "Ce pseudo est déjà pris.", [`« ${username} » est déjà utilisé : choisis-en un autre.`]);
    openSession(db, res, user);
    send(res, 201, SessionDto, { profile: profileOf(db, user) });
  });

  app.post("/api/auth/login", async (req, res) => {
    const { username, password } = parseInput(LoginInput, body(req));
    const user = db.findUserByName(username);
    if (!(await checkPassword(user, password)) || user === undefined) {
      throw new HttpError(401, "Pseudo ou mot de passe incorrect.");
    }
    openSession(db, res, user);
    send(res, 200, SessionDto, { profile: profileOf(db, user) });
  });

  app.post("/api/auth/logout", (req, res) => {
    closeSession(db, req, res);
    res.status(204).end();
  });

  app.post("/api/games", (req, res) => {
    const user = requireUser(req);
    const { kind, mode } = parseInput(GameStartInput, body(req));
    const gameId = randomUUID();
    db.createPendingGame({ id: gameId, userId: user.id, kind, mode, startedAt: Date.now() });
    send(res, 201, GameStartDto, { gameId });
  });

  app.post("/api/games/:id/result", (req, res) => {
    const user = requireUser(req);
    const result = parseInput(GameResultInput, body(req));
    const pending = db.takePendingGame(String(req.params["id"]), user.id);
    if (pending === undefined) throw new HttpError(404, "Partie inconnue, ou déjà enregistrée.");

    const { kind, mode } = pending;
    const problems = resultProblems(kind, mode, result);
    const measuredMs = Date.now() - pending.startedAt;
    if (result.durationMs > measuredMs + CLOCK_TOLERANCE_MS) {
      problems.push(`durée impossible : la partie a commencé il y a ${Math.round(measuredMs / 1000)} s`);
    }
    if (problems.length > 0) throw new HttpError(422, "Résultat refusé : il ne peut pas venir d'une vraie partie.", problems);

    const finish = db.transaction(() => {
      const previous = db.bestGame(user.id, kind, mode);
      const xp = xpForScore(result.score);
      const game = db.insertGame(user.id, { kind, mode, ...result, xp, playedAt: new Date() });
      const totalXp = db.addXp(user.id, xp);
      const before = new Set(unlockedSkins(totalXp - xp));
      return {
        game: gameRecord(game),
        profile: profileOf(db, { ...user, xp: totalXp }),
        newSkins: unlockedSkins(totalXp).filter((skin) => !before.has(skin)),
        previousBest: previous === undefined ? null : toDto(BestScoreDto, previous),
      };
    });
    send(res, 201, GameFinishDto, finish);
  });

  app.get("/api/games", (req, res) => {
    const user = requireUser(req);
    const { page, pageSize } = parseInput(PageInput, req.query);
    const { items, total } = db.history(user.id, page, pageSize);
    send(res, 200, HistoryPageDto, { items: items.map(gameRecord), page, pageSize, total });
  });

  app.get("/api/leaderboard", (req, res) => {
    const user = sessionUser(db, req);
    const me = user === undefined ? undefined : db.rankOf(user.id);
    send(res, 200, LeaderboardDto, {
      top: db.topPlayers(LEADERBOARD_SIZE).map(rankEntry),
      me: me === undefined ? null : rankEntry(me),
    });
  });

  app.put("/api/profile/skin", (req, res) => {
    const user = requireUser(req);
    const { skin } = parseInput(SkinInput, body(req));
    if (!isSkinUnlocked(skin, user.xp)) {
      const { label, level, xpRequired } = levelOfSkin(skin);
      throw new HttpError(403, `Le skin « ${label} » se débloque au niveau ${level} (${xpRequired} XP).`);
    }
    db.setSkin(user.id, skin);
    send(res, 200, ProfileDto, profileOf(db, { ...user, skin }));
  });

  app.use("/api", () => {
    throw new HttpError(404, "Cette adresse de l'API n'existe pas.");
  });

  const onError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    if (error instanceof InvalidInputError) {
      send(res, 400, ErrorDto, { error: "Données invalides.", details: error.messages });
    } else if (error instanceof HttpError) {
      send(res, error.status, ErrorDto, { error: error.message, details: error.details });
    } else if (error instanceof SyntaxError) {
      send(res, 400, ErrorDto, { error: "Le corps de la requête n'est pas du JSON valide.", details: [] });
    } else if (hasClientStatus(error)) {
      // Erreurs d'express.json : corps trop gros, encodage inconnu…
      const message = error.status === 413 ? "La requête est trop volumineuse." : "Requête invalide.";
      send(res, error.status, ErrorDto, { error: message, details: [] });
    } else {
      console.error(error);
      send(res, 500, ErrorDto, { error: "Erreur du serveur. Réessaie plus tard.", details: [] });
    }
  };
  app.use(onError);
  return app;
}
