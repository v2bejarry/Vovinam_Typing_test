import { levelOfSkin, type CssVariable, type SkinColors, type SkinId } from "../data/levels.ts";

// Applique un skin : ses couleurs deviennent des variables CSS (--bg, --accent…),
// que style.css utilise partout. Les couleurs ne sont écrites que dans data/levels.ts.

const COLOR_KEYS: readonly (keyof SkinColors)[] = ["bg", "surface", "text", "muted", "border", "accent", "onAccent", "error"];

/**
 * @param key - Couleur du skin.
 * @returns Le nom de sa variable CSS.
 * @example
 * ```ts
 * cssVariable("onAccent"); // "--onAccent"
 * ```
 */
export function cssVariable(key: keyof SkinColors): CssVariable {
  return `--${key}`;
}

/**
 * Donne à un élément, et à tout ce qu'il contient, les couleurs d'un skin.
 * Pour un skin `rgb`, la classe `rgb` lance aussi l'animation de la teinte (voir style.css).
 *
 * @param target - `document.documentElement` pour toute la page, ou un aperçu.
 * @param skin - Skin à appliquer.
 */
export function applySkin(target: HTMLElement, skin: SkinId): void {
  const { colors, colorScheme, rgb = false } = levelOfSkin(skin);
  for (const key of COLOR_KEYS) target.style.setProperty(cssVariable(key), colors[key]);
  target.style.colorScheme = colorScheme;
  target.classList.toggle("rgb", rgb);
}
