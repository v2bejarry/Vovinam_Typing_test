import { defineConfig, type Plugin } from "vite";
import { DEFAULT_SKIN, LEVELS, levelOfSkin, type SkinColors } from "./src/data/levels.ts";

/** Clé du dernier skin dans le stockage du navigateur : préfixe et clé `skin` de src/input/storage.ts. */
const SKIN_STORAGE_KEY = "vovinam.skin";

/**
 * @param colors - Couleurs d'un skin.
 * @returns Les déclarations CSS de ses variables : `--bg: #0b1f47; …`.
 */
function cssVariables(colors: SkinColors): string {
  return Object.entries(colors)
    .map(([key, value]) => `--${key}: ${value};`)
    .join(" ");
}

/**
 * Écrit les couleurs dans le <head> de index.html, pour que la page ait les bonnes dès le
 * premier affichage, sans écran blanc ni fondu en attendant le JavaScript :
 * - une feuille de style avec les couleurs du skin par défaut ;
 * - un petit script, exécuté avant l'affichage, qui pose à la place celles du dernier skin
 *   gardé dans le navigateur. main.ts relit ensuite ce skin et le valide avec SkinInput.
 */
function skinColors(): Plugin {
  const { colors, colorScheme } = levelOfSkin(DEFAULT_SKIN);
  // Seuls les skins de cette table sont acceptés : une valeur modifiée à la main est ignorée.
  const skins = Object.fromEntries(LEVELS.map(({ skin, colors, colorScheme, rgb = false }) => [skin, { colors, colorScheme, rgb }]));
  const script = `try {
  const skin = JSON.parse(localStorage.getItem(${JSON.stringify(SKIN_STORAGE_KEY)}) ?? "null")?.skin;
  const skins = ${JSON.stringify(skins)};
  if (typeof skin === "string" && Object.hasOwn(skins, skin)) {
    const { colors, colorScheme, rgb } = skins[skin];
    const root = document.documentElement;
    for (const [key, value] of Object.entries(colors)) root.style.setProperty("--" + key, value);
    root.style.colorScheme = colorScheme;
    if (rgb) root.classList.add("rgb");
  }
} catch {}`;
  return {
    name: "skin-colors",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { name: "color-scheme", content: colorScheme }, injectTo: "head" },
      {
        tag: "style",
        children: `:root { ${cssVariables(colors)} color-scheme: ${colorScheme}; background: var(--bg); color: var(--text); }`,
        injectTo: "head",
      },
      { tag: "script", children: script, injectTo: "head" },
    ],
  };
}

// En développement, les appels à /api partent vers le serveur (npm run dev lance les deux).
export default defineConfig({
  plugins: [skinColors()],
  server: {
    proxy: { "/api": "http://localhost:3000" },
  },
});
