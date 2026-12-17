import { GAME_LABELS, MODE_LABELS, type HistoryPageDto, type LeaderboardDto, type ProfileDto } from "../api/contract.ts";
import { LEVELS, levelOfSkin, type SkinId } from "../data/levels.ts";
import type { Credentials } from "../api/client.ts";
import type { Action } from "../types.ts";
import { applySkin } from "./skin.ts";
import { button, dateTimeFormat, el, formatDuration, numberFormat, stat } from "./dom.ts";

// Écrans du compte : barre du haut, connexion, profil, skins, historique, classement.

/** Durée d'affichage d'une notification. */
const TOAST_MS = 6000;

/** Ce que la barre d'XP lit dans un profil. */
export type XpSource = Pick<ProfileDto, "level" | "xp" | "levelXp" | "nextLevelXp">;

/**
 * Barre de progression d'XP vers le niveau suivant.
 *
 * @param source - Niveau et XP du joueur.
 * @param compact - Version courte, pour la barre du haut.
 * @returns La barre et son libellé.
 */
export function xpBar({ level, xp, levelXp, nextLevelXp }: XpSource, compact = false): HTMLElement {
  const ratio = nextLevelXp === null ? 1 : (xp - levelXp) / (nextLevelXp - levelXp);
  const fill = el("div", "bar-fill");
  fill.style.transform = `scaleX(${Math.min(1, Math.max(0, ratio))})`;
  const bar = el("div", "bar", fill);
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-valuemin", String(levelXp));
  bar.setAttribute("aria-valuemax", String(nextLevelXp ?? xp));
  bar.setAttribute("aria-valuenow", String(xp));
  const label =
    nextLevelXp === null
      ? `Niveau ${level} · ${numberFormat.format(xp)} XP · niveau maximum`
      : `Niveau ${level} · ${numberFormat.format(xp)} / ${numberFormat.format(nextLevelXp)} XP`;
  bar.setAttribute("aria-label", label);
  return el("div", compact ? "xp compact" : "xp", el("span", "xp-label", compact ? `Niv. ${level}` : label), bar);
}

/**
 * Affiche une notification en bas de l'écran, qui disparaît seule.
 *
 * @param message - Texte de la notification.
 */
export function toast(message: string): void {
  let container = document.querySelector<HTMLElement>(".toasts");
  if (container === null) {
    container = el("div", "toasts");
    container.setAttribute("role", "status");
    document.body.append(container);
  }
  const item = el("p", "toast", message);
  container.append(item);
  window.setTimeout(() => item.remove(), TOAST_MS);
}

/** Actions de la barre du haut. */
export interface AccountBarHandlers {
  /** Retour au menu. */
  readonly onHome: Action;
  /** Ouvre le formulaire de connexion. */
  readonly onLogin: Action;
  /** Ouvre le formulaire d'inscription. */
  readonly onRegister: Action;
  /** Ouvre le profil. */
  readonly onProfile: Action;
  /** Ouvre le classement. */
  readonly onLeaderboard: Action;
  /** Déconnecte le joueur. */
  readonly onLogout: Action;
}

/**
 * Affiche la barre du haut : invité, ou pseudo, niveau et XP du joueur connecté.
 *
 * @param bar - Élément de la barre ; son contenu est remplacé.
 * @param profile - Joueur connecté, ou `null` pour un invité.
 * @param handlers - Actions des boutons.
 */
export function showAccountBar(bar: HTMLElement, profile: ProfileDto | null, handlers: AccountBarHandlers): void {
  const link = (label: string, onClick: Action): HTMLButtonElement => {
    const element = button(label, onClick);
    element.className = "link";
    return element;
  };
  const home = link("Vovinam", handlers.onHome);
  home.classList.add("home");
  const ranking = link("Classement", handlers.onLeaderboard);
  if (profile === null) {
    bar.replaceChildren(
      home,
      el("span", "who", "Invité"),
      ranking,
      link("Connexion", handlers.onLogin),
      link("Inscription", handlers.onRegister),
    );
  } else {
    bar.replaceChildren(
      home,
      el("span", "who", profile.username),
      xpBar(profile, true),
      link("Profil", handlers.onProfile),
      ranking,
      link("Déconnexion", handlers.onLogout),
    );
  }
}

function screen(title: string, ...children: HTMLElement[]): HTMLElement {
  return el("section", "screen", el("h1", "", title), ...children);
}

function backButton(onBack: Action, label = "Retour"): HTMLButtonElement {
  const back = button(label, onBack);
  back.classList.add("secondary");
  return back;
}

/**
 * Ligne d'en-tête d'un tableau.
 *
 * @param titles - Titre de chaque colonne, et `true` pour une colonne de nombres (alignée à droite).
 */
function tableHead(titles: readonly (readonly [string, boolean])[]): HTMLElement {
  return el("thead", "", el("tr", "", ...titles.map(([title, numeric]) => el("th", numeric ? "num" : "", title))));
}

function errorList(messages: readonly string[]): HTMLElement[] {
  return messages.map((message) => el("li", "", message));
}

/**
 * Fonction appelée à l'envoi du formulaire de connexion ou d'inscription.
 *
 * @param credentials - Pseudo et mot de passe saisis.
 * @returns Les messages d'erreur à afficher ; une liste vide si tout s'est bien passé.
 */
export type CredentialsHandler = (credentials: Credentials) => Promise<readonly string[]>;

/**
 * Affiche le formulaire de connexion ou d'inscription.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param mode - Connexion ou inscription.
 * @param onSubmit - Appelée à l'envoi.
 * @param onSwitch - Passe à l'autre formulaire.
 * @param onBack - Retour au menu.
 */
export function showAuth(
  root: HTMLElement,
  mode: "login" | "register",
  onSubmit: CredentialsHandler,
  onSwitch: Action,
  onBack: Action,
): void {
  const isLogin = mode === "login";
  const field = (label: string, input: HTMLInputElement, hint?: string): HTMLElement =>
    el("label", "field", el("span", "", label), input, ...(hint === undefined ? [] : [el("small", "hint", hint)]));

  const username = el("input", "input");
  username.name = "username";
  username.autocomplete = "username";
  username.required = true;
  username.maxLength = 20;
  const password = el("input", "input");
  password.type = "password";
  password.name = "password";
  password.autocomplete = isLogin ? "current-password" : "new-password";
  password.required = true;
  password.maxLength = 128;

  const errors = el("ul", "errors");
  errors.setAttribute("role", "alert");
  const submit = el("button", "button", isLogin ? "Se connecter" : "Créer mon compte");
  submit.type = "submit";
  const other = button(isLogin ? "Pas encore de compte ? Inscription" : "Déjà un compte ? Connexion", onSwitch);
  other.classList.add("secondary");

  const form = el(
    "form",
    "form",
    field("Pseudo", username, isLogin ? undefined : "3 à 20 caractères : lettres sans accent, chiffres, « _ » et « - »."),
    field("Mot de passe", password, isLogin ? undefined : "8 caractères au moins."),
    errors,
    el("div", "actions", submit, other, backButton(onBack, "Jouer en invité")),
  );
  form.noValidate = true; // les règles sont vérifiées par class-validator, avec des messages clairs
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit.disabled = true;
    errors.replaceChildren();
    void onSubmit({ username: username.value, password: password.value }).then((messages) => {
      submit.disabled = false;
      errors.replaceChildren(...errorList(messages));
    });
  });

  root.replaceChildren(screen(isLogin ? "Connexion" : "Inscription", form));
  username.focus();
}

/** Actions de l'écran de profil. */
export interface ProfileHandlers {
  /** Ouvre la sélection des skins. */
  readonly onSkins: Action;
  /** Ouvre l'historique. */
  readonly onHistory: Action;
  /** Retour au menu. */
  readonly onBack: Action;
}

/**
 * Affiche le profil : pseudo, niveau, XP, meilleur score, skin équipé.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param profile - Joueur connecté.
 * @param handlers - Actions des boutons.
 */
export function showProfile(root: HTMLElement, profile: ProfileDto, { onSkins, onHistory, onBack }: ProfileHandlers): void {
  const skin = levelOfSkin(profile.skin);
  const skins = button("Changer de skin", onSkins);
  const history = button("Mes parties", onHistory);
  history.classList.add("secondary");
  root.replaceChildren(
    screen(
      profile.username,
      el(
        "dl",
        "stats",
        stat("Niveau", String(profile.level)),
        stat("XP", numberFormat.format(profile.xp)),
        stat("Meilleur score", profile.bestScore === null ? "–" : numberFormat.format(profile.bestScore)),
        stat("Skin équipé", el("span", "skin-name", swatch(profile.skin), skin.label)),
      ),
      xpBar(profile),
      el("div", "actions", skins, history, backButton(onBack, "Menu")),
    ),
  );
  skins.focus();
}

/** Pastille aux deux couleurs principales d'un skin. */
function swatch(skin: SkinId): HTMLElement {
  const element = el("span", "swatch");
  applySkin(element, skin);
  element.setAttribute("aria-hidden", "true");
  return element;
}

/** Mini écran de jeu, aux couleurs du skin. */
function preview(skin: SkinId): HTMLElement {
  const element = el(
    "div",
    "preview",
    el("p", "preview-title", "Chiến lược 1"),
    el("p", "preview-name", el("span", "done", "Đấm "), "thẳng"),
    el("p", "preview-muted", "Coup de poing direct"),
    el("span", "preview-button", "Jouer"),
  );
  applySkin(element, skin);
  element.setAttribute("aria-hidden", "true");
  return element;
}

/**
 * Fonction appelée quand le joueur équipe un skin.
 *
 * @param skin - Skin choisi.
 * @returns Un message d'erreur, ou `undefined` si le skin est équipé.
 */
export type EquipHandler = (skin: SkinId) => Promise<string | undefined>;

/**
 * Affiche la sélection des skins : tous, avec un aperçu, les verrouillés grisés avec leur niveau.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param profile - Joueur connecté.
 * @param onEquip - Appelée quand le joueur équipe un skin débloqué.
 * @param onBack - Retour au profil.
 */
export function showSkins(root: HTMLElement, profile: ProfileDto, onEquip: EquipHandler, onBack: Action): void {
  const error = el("p", "errors");
  error.setAttribute("role", "alert");
  const cards = LEVELS.map(({ skin, label, level, xpRequired }) => {
    const unlocked = profile.unlockedSkins.includes(skin);
    const equipped = profile.skin === skin;
    let action: HTMLElement;
    if (equipped) {
      action = el("p", "skin-status", "Équipé");
    } else if (unlocked) {
      const equip = button("Équiper", () => {
        equip.disabled = true;
        void onEquip(skin).then((message) => {
          equip.disabled = false;
          error.textContent = message ?? "";
        });
      });
      action = equip;
    } else {
      action = el("p", "skin-status", `Niveau ${level} requis (${numberFormat.format(xpRequired)} XP)`);
    }
    const card = el("article", "skin-card", preview(skin), el("h2", "", label), action);
    card.classList.toggle("locked", !unlocked);
    card.classList.toggle("equipped", equipped);
    if (!unlocked) card.setAttribute("aria-label", `${label} : verrouillé, niveau ${level} requis`);
    return card;
  });
  root.replaceChildren(
    screen("Skins de ceinture", xpBar(profile), el("div", "skins", ...cards), error, el("div", "actions", backButton(onBack))),
  );
}

/**
 * Fonction appelée pour changer de page.
 *
 * @param page - Numéro de la page voulue.
 */
export type PageHandler = (page: number) => void;

/**
 * Affiche une page de l'historique, de la partie la plus récente à la plus ancienne.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param history - Page à afficher.
 * @param onPage - Appelée par les boutons de pagination.
 * @param onBack - Retour au profil.
 */
export function showHistory(root: HTMLElement, history: HistoryPageDto, onPage: PageHandler, onBack: Action): void {
  const { items, page, pageSize, total } = history;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const content: HTMLElement[] = [];
  if (items.length === 0) {
    content.push(el("p", "lead", total === 0 ? "Aucune partie enregistrée pour l'instant." : "Cette page est vide."));
  } else {
    const head = tableHead([
      ["Date", false],
      ["Jeu", false],
      ["Mode", false],
      ["Score", true],
      ["Précision", true],
      ["Mots/min", true],
      ["Durée", true],
      ["XP", true],
    ]);
    const rows = items.map((game) =>
      el(
        "tr",
        "",
        el("td", "", dateTimeFormat.format(game.playedAt)),
        el("td", "", GAME_LABELS[game.kind]),
        el("td", "", MODE_LABELS[game.mode]),
        el("td", "num", numberFormat.format(game.score)),
        el("td", "num", `${numberFormat.format(game.accuracy)} %`),
        el("td", "num", numberFormat.format(game.speed)),
        el("td", "num", formatDuration(game.durationMs)),
        el("td", "num", `+${game.xp}`),
      ),
    );
    content.push(
      el(
        "div",
        "table-wrap",
        el("table", "table", head, el("tbody", "", ...rows)),
      ),
    );
  }
  const newer = button("‹ Plus récentes", () => onPage(page - 1));
  newer.classList.add("secondary");
  newer.disabled = page <= 1;
  const older = button("Plus anciennes ›", () => onPage(page + 1));
  older.classList.add("secondary");
  older.disabled = page >= pages;
  root.replaceChildren(
    screen(
      "Mes parties",
      el("p", "", `${numberFormat.format(total)} partie${total > 1 ? "s" : ""} · page ${page} sur ${pages}`),
      ...content,
      el("nav", "actions pagination", newer, older),
      el("div", "actions", backButton(onBack)),
    ),
  );
}

/**
 * Affiche le classement : le top 10, puis la ligne du joueur s'il n'y est pas.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param leaderboard - Classement reçu.
 * @param username - Pseudo du joueur connecté, ou `null` pour un invité.
 * @param onBack - Retour au menu.
 */
export function showLeaderboard(
  root: HTMLElement,
  { top, me }: LeaderboardDto,
  username: string | null,
  onBack: Action,
): void {
  const row = (entry: LeaderboardDto["top"][number]): HTMLElement => {
    const tr = el(
      "tr",
      "",
      el("td", "num", `${entry.rank}`),
      el("td", "", entry.username),
      el("td", "num", String(entry.level)),
      el("td", "num", numberFormat.format(entry.bestScore)),
    );
    if (me !== null && entry.username === me.username) {
      tr.className = "me";
      tr.setAttribute("aria-current", "true");
    }
    return tr;
  };
  const rows = top.map(row);
  const meInTop = me !== null && top.some((entry) => entry.username === me.username);
  if (me !== null && !meInTop) {
    const gap = el("tr", "gap", el("td", "", "…"));
    gap.firstElementChild?.setAttribute("colspan", "4");
    rows.push(gap, row(me));
  }

  let note = "";
  if (username === null) note = "Connecte-toi pour apparaître dans le classement.";
  else if (me === null) note = "Termine une partie pour apparaître dans le classement.";

  const head = tableHead([
    ["Rang", true],
    ["Joueur", false],
    ["Niveau", true],
    ["Meilleur score", true],
  ]);
  root.replaceChildren(
    screen(
      "Classement",
      top.length === 0
        ? el("p", "lead", "Personne n'a encore joué : à toi de commencer !")
        : el("div", "table-wrap", el("table", "table", head, el("tbody", "", ...rows))),
      ...(note === "" ? [] : [el("p", "rules", note)]),
      el("div", "actions", backButton(onBack, "Menu")),
    ),
  );
}

/**
 * Affiche un message d'erreur à la place d'un écran qui n'a pas pu se charger.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param message - Explication.
 * @param onBack - Retour au menu.
 */
export function showError(root: HTMLElement, message: string, onBack: Action): void {
  root.replaceChildren(screen("Oups", el("p", "lead", message), el("div", "actions", backButton(onBack, "Menu"))));
}
