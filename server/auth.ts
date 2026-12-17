import { createHash, randomBytes } from "node:crypto";
import argon2 from "argon2";
import type { Request, Response } from "express";
import type { Database, UserRow } from "./db.ts";

// Mots de passe (argon2id) et sessions (jeton aléatoire dans un cookie httpOnly).
// La base ne garde que le hachage SHA-256 du jeton : une fuite de la base ne permet
// pas de se connecter à la place d'un joueur.

/** Nom du cookie de session. */
const COOKIE = "vovinam_session";

/** Durée d'une session. */
const SESSION_MS = 30 * 24 * 3_600_000;

/** Hachage d'un mot de passe jamais utilisé, pour que la réponse prenne le même temps quand le pseudo n'existe pas. */
const DUMMY_HASH = await argon2.hash(randomBytes(16).toString("hex"));

/**
 * @param password - Mot de passe en clair.
 * @returns Son hachage argon2id, sel compris.
 */
export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

/**
 * Vérifie un mot de passe.
 *
 * @param user - Compte trouvé, ou `undefined` si le pseudo n'existe pas.
 * @param password - Mot de passe en clair.
 * @returns `true` si le compte existe et que le mot de passe est le bon.
 * @remarks Sans compte, on vérifie quand même un hachage factice : le temps de réponse ne
 * révèle pas si un pseudo existe.
 */
export async function checkPassword(user: UserRow | undefined, password: string): Promise<boolean> {
  const valid = await argon2.verify(user?.passwordHash ?? DUMMY_HASH, password);
  return user !== undefined && valid;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Lit le jeton de session dans les cookies de la requête.
 *
 * @param req - Requête reçue.
 * @returns Le jeton, ou `undefined`.
 */
function sessionToken(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === COOKIE) return decodeURIComponent(value.join("="));
  }
  return undefined;
}

/** Options du cookie : inaccessible au JavaScript de la page, envoyé seulement par ce site. */
function cookieOptions(): { httpOnly: true; sameSite: "strict"; secure: boolean; path: string } {
  return { httpOnly: true, sameSite: "strict", secure: process.env["NODE_ENV"] === "production", path: "/" };
}

/**
 * Ouvre une session et envoie son cookie.
 *
 * @param db - Base de données.
 * @param res - Réponse en cours.
 * @param user - Compte connecté.
 */
export function openSession(db: Database, res: Response, user: UserRow): void {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + SESSION_MS;
  db.createSession(hashToken(token), user.id, expiresAt);
  res.cookie(COOKIE, token, { ...cookieOptions(), expires: new Date(expiresAt) });
}

/**
 * Ferme la session de la requête, s'il y en a une, et efface le cookie.
 *
 * @param db - Base de données.
 * @param req - Requête reçue.
 * @param res - Réponse en cours.
 */
export function closeSession(db: Database, req: Request, res: Response): void {
  const token = sessionToken(req);
  if (token !== undefined) db.deleteSession(hashToken(token));
  res.clearCookie(COOKIE, cookieOptions());
}

/**
 * @param db - Base de données.
 * @param req - Requête reçue.
 * @returns Le compte connecté, ou `undefined` pour un invité.
 */
export function sessionUser(db: Database, req: Request): UserRow | undefined {
  const token = sessionToken(req);
  return token === undefined ? undefined : db.findSessionUser(hashToken(token));
}
