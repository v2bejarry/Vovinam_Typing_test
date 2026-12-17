import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { DEFAULT_SKIN, isSkinId, type SkinId } from "../src/data/levels.ts";
import type { GameKind, Mode } from "../src/types.ts";
import type { GameResult } from "../src/game/result-check.ts";

// Base de données SQLite (module node:sqlite, sans dépendance). Chaque fonction renvoie
// des objets typés : les lignes lues sont vérifiées colonne par colonne (narrowing).

/** Une ligne telle que SQLite la renvoie : des colonnes de type inconnu. */
type Row = Record<string, SQLOutputValue>;

/** Compte enregistré. */
export interface UserRow {
  /** Identifiant. */
  readonly id: number;
  /** Pseudo, avec les majuscules choisies à l'inscription. */
  readonly username: string;
  /** Hachage argon2 du mot de passe. */
  readonly passwordHash: string;
  /** XP totale. */
  readonly xp: number;
  /** Skin équipé. */
  readonly skin: SkinId;
}

/** Partie commencée, en attente de son résultat. */
export interface PendingGameRow {
  /** Identifiant aléatoire, donné au client. */
  readonly id: string;
  /** Joueur. */
  readonly userId: number;
  /** Jeu. */
  readonly kind: GameKind;
  /** Mode. */
  readonly mode: Mode;
  /** Heure de début selon le serveur, en ms depuis 1970. */
  readonly startedAt: number;
}

/** Partie terminée et enregistrée. */
export interface GameRow extends GameResult {
  /** Identifiant. */
  readonly id: number;
  /** Jeu. */
  readonly kind: GameKind;
  /** Mode. */
  readonly mode: Mode;
  /** XP gagnée. */
  readonly xp: number;
  /** Date de la partie. */
  readonly playedAt: Date;
}

/** Ligne du classement, avant le calcul du niveau. */
export interface RankRow {
  /** Rang. */
  readonly rank: number;
  /** Pseudo. */
  readonly username: string;
  /** XP totale. */
  readonly xp: number;
  /** Meilleur score. */
  readonly bestScore: number;
}

function num(row: Row, column: string): number {
  const value = row[column];
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  throw new Error(`Colonne ${column} : nombre attendu.`);
}

function str(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new Error(`Colonne ${column} : texte attendu.`);
  return value;
}

function kindOf(row: Row): GameKind {
  const value = str(row, "kind");
  if (value === "typing" || value === "clicks") return value;
  throw new Error(`Jeu inconnu en base : ${value}`);
}

function modeOf(row: Row): Mode {
  const value = str(row, "mode");
  if (value === "chienLuoc" || value === "nhapMon" || value === "single") return value;
  throw new Error(`Mode inconnu en base : ${value}`);
}

function toUser(row: Row): UserRow {
  const skin = str(row, "skin");
  return {
    id: num(row, "id"),
    username: str(row, "username"),
    passwordHash: str(row, "password_hash"),
    xp: num(row, "xp"),
    skin: isSkinId(skin) ? skin : DEFAULT_SKIN,
  };
}

function toGame(row: Row): GameRow {
  return {
    id: num(row, "id"),
    kind: kindOf(row),
    mode: modeOf(row),
    score: num(row, "score"),
    accuracy: num(row, "accuracy"),
    speed: num(row, "speed"),
    durationMs: num(row, "duration_ms"),
    xp: num(row, "xp"),
    playedAt: new Date(num(row, "played_at")),
  };
}

const SCHEMA = `
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT    NOT NULL,
    xp            INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
    skin          TEXT    NOT NULL,
    created_at    INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pending_games (
    id         TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       TEXT    NOT NULL,
    mode       TEXT    NOT NULL,
    started_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS games (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind        TEXT    NOT NULL,
    mode        TEXT    NOT NULL,
    score       INTEGER NOT NULL CHECK (score >= 0),
    accuracy    REAL    NOT NULL CHECK (accuracy BETWEEN 0 AND 100),
    speed       REAL    NOT NULL CHECK (speed >= 0),
    duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
    xp          INTEGER NOT NULL CHECK (xp >= 0),
    played_at   INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS games_by_user_date  ON games (user_id, played_at DESC);
  CREATE INDEX IF NOT EXISTS games_by_user_score ON games (user_id, score DESC);
`;

/** Meilleur score de chaque joueur, puis son rang (deux joueurs à égalité ont le même). */
const RANKING = `
  WITH best AS (
    SELECT user_id, MAX(score) AS best_score FROM games GROUP BY user_id
  ), ranked AS (
    SELECT u.id, u.username, u.xp, b.best_score,
           RANK() OVER (ORDER BY b.best_score DESC) AS rank
    FROM best b JOIN users u ON u.id = b.user_id
  )
`;

function toRank(row: Row): RankRow {
  return { rank: num(row, "rank"), username: str(row, "username"), xp: num(row, "xp"), bestScore: num(row, "best_score") };
}

/** Accès à la base. Toutes les requêtes sont préparées : aucune valeur n'est collée dans le SQL. */
export class Database {
  private readonly db: DatabaseSync;

  /** @param path - Fichier de la base, ou `":memory:"` pour une base temporaire. */
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
  }

  /**
   * Exécute `work` dans une transaction : tout est enregistré, ou rien.
   *
   * @typeParam T - Ce que renvoie `work`.
   * @param work - Opérations à regrouper.
   * @returns Ce que renvoie `work`.
   */
  transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * @param username - Pseudo, sans tenir compte des majuscules.
   * @returns Le compte, ou `undefined`.
   */
  findUserByName(username: string): UserRow | undefined {
    const row = this.db.prepare("SELECT * FROM users WHERE username = ?").get(username);
    return row === undefined ? undefined : toUser(row);
  }

  /**
   * @param id - Identifiant du compte.
   * @returns Le compte, ou `undefined`.
   */
  findUserById(id: number): UserRow | undefined {
    const row = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    return row === undefined ? undefined : toUser(row);
  }

  /**
   * @param username - Pseudo, déjà validé.
   * @param passwordHash - Hachage du mot de passe.
   * @returns Le compte créé, ou `undefined` si le pseudo est déjà pris.
   */
  createUser(username: string, passwordHash: string): UserRow | undefined {
    const row = this.db
      .prepare(
        `INSERT INTO users (username, password_hash, skin, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (username) DO NOTHING RETURNING *`,
      )
      .get(username, passwordHash, DEFAULT_SKIN, Date.now());
    return row === undefined ? undefined : toUser(row);
  }

  /**
   * Ajoute de l'XP en une seule requête : deux parties envoyées en même temps comptent toutes les deux.
   *
   * @param userId - Compte.
   * @param xp - XP gagnée.
   * @returns La nouvelle XP totale.
   * @throws Error si le compte n'existe pas.
   */
  addXp(userId: number, xp: number): number {
    const row = this.db.prepare("UPDATE users SET xp = xp + ? WHERE id = ? RETURNING xp").get(xp, userId);
    if (row === undefined) throw new Error("Compte introuvable.");
    return num(row, "xp");
  }

  /**
   * @param userId - Compte.
   * @param skin - Skin à équiper, déjà vérifié comme débloqué.
   */
  setSkin(userId: number, skin: SkinId): void {
    this.db.prepare("UPDATE users SET skin = ? WHERE id = ?").run(skin, userId);
  }

  /**
   * @param tokenHash - Hachage SHA-256 du jeton de session.
   * @param userId - Compte connecté.
   * @param expiresAt - Fin de validité, en ms depuis 1970.
   */
  createSession(tokenHash: string, userId: number, expiresAt: number): void {
    this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
    this.db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(tokenHash, userId, expiresAt);
  }

  /**
   * @param tokenHash - Hachage SHA-256 du jeton de session.
   * @returns Le compte connecté, ou `undefined` si la session n'existe pas ou a expiré.
   */
  findSessionUser(tokenHash: string): UserRow | undefined {
    const row = this.db
      .prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?")
      .get(tokenHash, Date.now());
    return row === undefined ? undefined : toUser(row);
  }

  /** @param tokenHash - Hachage SHA-256 du jeton de la session à fermer. */
  deleteSession(tokenHash: string): void {
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  }

  /**
   * Note le début d'une partie. Les parties commencées depuis plus d'un jour sont oubliées.
   *
   * @param game - Partie commencée.
   */
  createPendingGame({ id, userId, kind, mode, startedAt }: PendingGameRow): void {
    this.db.prepare("DELETE FROM pending_games WHERE started_at < ?").run(startedAt - 24 * 3_600_000);
    this.db
      .prepare("INSERT INTO pending_games (id, user_id, kind, mode, started_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, userId, kind, mode, startedAt);
  }

  /**
   * Retire une partie commencée : un résultat ne peut être envoyé qu'une fois.
   *
   * @param id - Identifiant de la partie.
   * @param userId - Joueur ; la partie d'un autre joueur n'est jamais trouvée.
   * @returns La partie retirée, ou `undefined`.
   */
  takePendingGame(id: string, userId: number): PendingGameRow | undefined {
    const row = this.db.prepare("DELETE FROM pending_games WHERE id = ? AND user_id = ? RETURNING *").get(id, userId);
    if (row === undefined) return undefined;
    return { id: str(row, "id"), userId: num(row, "user_id"), kind: kindOf(row), mode: modeOf(row), startedAt: num(row, "started_at") };
  }

  /**
   * @param userId - Joueur.
   * @param game - Partie terminée, sans identifiant.
   * @returns La partie enregistrée.
   * @throws Error si SQLite ne renvoie pas la ligne insérée.
   */
  insertGame(userId: number, game: Omit<GameRow, "id">): GameRow {
    const row = this.db
      .prepare(
        `INSERT INTO games (user_id, kind, mode, score, accuracy, speed, duration_ms, xp, played_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(userId, game.kind, game.mode, game.score, game.accuracy, game.speed, game.durationMs, game.xp, game.playedAt.getTime());
    if (row === undefined) throw new Error("La partie n'a pas été enregistrée.");
    return toGame(row);
  }

  /**
   * @param userId - Joueur.
   * @param kind - Jeu.
   * @param mode - Mode.
   * @returns La meilleure partie du joueur dans ce jeu et ce mode, ou `undefined`.
   */
  bestGame(userId: number, kind: GameKind, mode: Mode): GameRow | undefined {
    const row = this.db
      .prepare("SELECT * FROM games WHERE user_id = ? AND kind = ? AND mode = ? ORDER BY score DESC, played_at LIMIT 1")
      .get(userId, kind, mode);
    return row === undefined ? undefined : toGame(row);
  }

  /**
   * @param userId - Joueur.
   * @returns Son meilleur score, tous jeux confondus, ou `null` sans partie.
   */
  bestScore(userId: number): number | null {
    const row = this.db.prepare("SELECT MAX(score) AS best FROM games WHERE user_id = ?").get(userId);
    return row === undefined || row["best"] === null ? null : num(row, "best");
  }

  /**
   * @param userId - Joueur.
   * @param page - Numéro de page, à partir de 1.
   * @param pageSize - Parties par page.
   * @returns Les parties de la page, de la plus récente à la plus ancienne, et le nombre total.
   */
  history(userId: number, page: number, pageSize: number): { items: GameRow[]; total: number } {
    const items = this.db
      .prepare("SELECT * FROM games WHERE user_id = ? ORDER BY played_at DESC, id DESC LIMIT ? OFFSET ?")
      .all(userId, pageSize, (page - 1) * pageSize)
      .map(toGame);
    const count = this.db.prepare("SELECT COUNT(*) AS total FROM games WHERE user_id = ?").get(userId);
    return { items, total: count === undefined ? 0 : num(count, "total") };
  }

  /**
   * @param limit - Nombre de lignes.
   * @returns Les meilleurs joueurs, un par ligne, selon leur meilleur score.
   */
  topPlayers(limit: number): RankRow[] {
    return this.db
      .prepare(`${RANKING} SELECT * FROM ranked ORDER BY rank, username COLLATE NOCASE LIMIT ?`)
      .all(limit)
      .map(toRank);
  }

  /**
   * @param userId - Joueur.
   * @returns Sa ligne du classement, ou `undefined` s'il n'a joué aucune partie.
   */
  rankOf(userId: number): RankRow | undefined {
    const row = this.db.prepare(`${RANKING} SELECT * FROM ranked WHERE id = ?`).get(userId);
    return row === undefined ? undefined : toRank(row);
  }
}
