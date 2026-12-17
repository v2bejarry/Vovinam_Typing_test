import type { Action, Milliseconds } from "../types.ts";

// Petits outils d'affichage communs à tous les écrans.

/** Nombres entiers, avec espaces entre les milliers : « 12 345 ». */
export const numberFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
/** Secondes, avec une décimale. */
export const secondsFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
/** Date courte : « 17/12/2026 ». */
export const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short" });
/** Date et heure : « 17/12/2026 14:03 ». */
export const dateTimeFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });
/** Proportion entre 0 et 1, affichée en pourcentage. */
export const percentFormat = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });

/**
 * Crée un élément.
 *
 * @typeParam K - Nom de la balise ; il donne le type exact de l'élément créé.
 * @param tag - Balise.
 * @param className - Classes CSS, séparées par des espaces.
 * @param children - Contenu : éléments ou texte.
 * @returns L'élément créé.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className !== "") element.className = className;
  element.append(...children);
  return element;
}

/**
 * @param label - Texte du bouton.
 * @param onClick - Appelée au clic.
 * @returns Un bouton de classe `button`.
 */
export function button(label: string, onClick: Action): HTMLButtonElement {
  const element = el("button", "button", label);
  element.type = "button";
  element.addEventListener("click", onClick);
  return element;
}

/**
 * @param label - Libellé, au-dessus.
 * @param value - Valeur, en grand.
 * @returns Une statistique, à placer dans un `<dl class="stats">`.
 */
export function stat(label: string, value: Node | string): HTMLElement {
  return el("div", "stat", el("dt", "", label), el("dd", "", value));
}

/**
 * @param ms - Durée.
 * @returns « 42 s » ou « 1 min 05 s ».
 */
export function formatDuration(ms: Milliseconds): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes === 0 ? `${seconds} s` : `${minutes} min ${String(seconds % 60).padStart(2, "0")} s`;
}
