import type { ClassConstructor } from "class-transformer";
import { tryParseInput } from "./inputs.ts";

// Sauvegarde dans le navigateur (localStorage). Ce qu'on y relit est traité comme une
// donnée en entrée : le joueur peut l'avoir modifié, ou une ancienne version l'a écrit.

const PREFIX = "vovinam.";

/**
 * Clés possibles : le choix des Chiến lược, et le dernier skin affiché (pour que la page
 * s'ouvre directement à ses couleurs). Les scores sont enregistrés par le serveur.
 *
 * @remarks La clé `skin` est aussi lue par le script que vite.config.ts écrit dans index.html.
 */
export type StorageKey = "range" | "skin";

/**
 * Relit une valeur sauvegardée et la valide.
 *
 * @typeParam T - Classe Input attendue.
 * @param key - Clé de la valeur.
 * @param cls - Classe Input qui porte les règles de validation.
 * @returns La valeur, ou `undefined` si elle est absente, illisible ou invalide.
 * @remarks Ne lève jamais d'erreur : une sauvegarde abîmée ne doit pas empêcher de jouer.
 */
export function load<T extends object>(key: StorageKey, cls: ClassConstructor<T>): T | undefined {
  try {
    const text = localStorage.getItem(PREFIX + key);
    if (text === null) return undefined;
    const data: unknown = JSON.parse(text); // JSON.parse renvoie `any` : on le range aussitôt en `unknown`
    return tryParseInput(cls, data);
  } catch {
    return undefined; // JSON invalide, ou stockage interdit par le navigateur
  }
}

/**
 * Sauvegarde une valeur.
 *
 * @param key - Clé de la valeur.
 * @param value - Valeur, convertie en JSON.
 * @remarks Si le navigateur refuse (stockage plein ou interdit), la partie continue sans sauvegarde.
 */
export function save(key: StorageKey, value: object): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // rien à faire : la sauvegarde est un plus, pas une nécessité
  }
}
