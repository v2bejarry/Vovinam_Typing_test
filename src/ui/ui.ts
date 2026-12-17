import type {
  ClickResultDto,
  ClickStateDto,
  ClickStatsDto,
  HudDto,
  SequenceDto,
  StatsDto,
  TypeResultDto,
  TypingStateDto,
  TypingStatsDto,
} from "../dto/dto.ts";
import type {
  Action,
  BestScore,
  ChienLuocRange,
  CharHandler,
  GameKind,
  Mode,
  Points,
  RangeForm,
  SaveOutcome,
  TechniqueName,
} from "../types.ts";
import { button, dateFormat, el, formatDuration, numberFormat, percentFormat, secondsFormat, stat } from "./dom.ts";
import { xpBar } from "./account.ts";

/** Durée de l'animation de mélange des cartes. */
const SHUFFLE_MS = 400;

/** Délai pendant lequel les clics de souris sont ignorés après un mélange. */
const CLICK_GUARD_MS = 250;

/** Évite qu'une frappe de fin de partie (espace, entrée) ne relance aussitôt le jeu. */
const REPLAY_DELAY_MS = 800;

/**
 * Fonction appelée quand le joueur bouge le slider.
 *
 * @param form - Valeurs brutes des deux poignées.
 * @returns Le choix validé, ou `undefined` s'il est refusé.
 */
export type RangeHandler = (form: RangeForm) => ChienLuocRange | undefined;

/** Fonction appelée quand le joueur lance une partie. */
export type StartHandler = (kind: GameKind, mode: Mode) => void;

/** Fonction appelée quand le joueur clique une carte ; elle renvoie la réponse du jeu. */
export type PickHandler = (name: TechniqueName) => ClickResultDto;

/** Position d'un élément dans son parent, en pixels. */
type Point = { readonly left: number; readonly top: number };

interface MenuContent {
  readonly label: string;
  readonly lead: string;
  readonly rules: readonly string[];
}

const MENUS: Record<GameKind, MenuContent> = {
  typing: {
    label: "Frappe",
    lead: "Tape le plus de techniques possible en 60 secondes, ou le Nhập môn quyền le plus vite possible.",
    rules: [
      "Les accents sont facultatifs : « dam thang » vaut « Đấm thẳng ».",
      "Les espaces comptent, les majuscules non.",
      "Trois techniques sans faute d’affilée augmentent le multiplicateur.",
      "Nhập môn quyền : pas de limite de temps, mais plus tu finis vite, plus tu gagnes de points.",
      "Un Chiến lược ou une série du quyền sans faute rapporte un bonus.",
    ],
  },
  clicks: {
    label: "Clics",
    lead: "Trouve le plus de bonnes cartes possible en 60 secondes, ou le Nhập môn quyền le plus vite possible.",
    rules: [
      "Chiến lược et Nhập môn quyền : clique les étapes dans l’ordre.",
      "Nhập môn quyền : pas de limite de temps, mais plus tu finis vite, plus tu gagnes de points.",
      "Techniques isolées : trouve la technique à partir de sa traduction.",
      "Les cartes se remélangent après chaque clic.",
      "Si une technique se répète, clique plusieurs fois sur sa carte.",
    ],
  },
};

function rangeLabel({ first, last }: ChienLuocRange): string {
  return first === last ? `Chiến lược ${first}` : `Chiến lược ${first} à ${last}`;
}

interface RangeSlider {
  readonly element: HTMLElement;
  update(range: ChienLuocRange): void;
}

/**
 * Slider à deux poignées : deux `<input type="range">` superposés sur la même piste.
 *
 * @param count - Nombre de Chiến lược.
 * @param onChange - Reçoit les valeurs brutes à chaque mouvement.
 * @returns L'élément du slider, et de quoi le placer sur un choix.
 */
function createRangeSlider(count: number, onChange: (form: RangeForm) => void): RangeSlider {
  const handle = (label: string): HTMLInputElement => {
    const input = el("input");
    input.type = "range";
    input.min = "1";
    input.max = String(count);
    input.setAttribute("aria-label", label);
    return input;
  };
  const first = handle("Premier Chiến lược");
  const last = handle("Dernier Chiến lược");
  // Une poignée qui dépasse l'autre la pousse : elles ne peuvent ni se croiser ni se bloquer.
  // Les valeurs sont envoyées telles quelles, en texte : c'est à l'appelant de les valider.
  const send = (): void => onChange({ first: first.value, last: last.value });
  first.addEventListener("input", () => {
    if (first.valueAsNumber > last.valueAsNumber) last.value = first.value;
    send();
  });
  last.addEventListener("input", () => {
    if (last.valueAsNumber < first.valueAsNumber) first.value = last.value;
    send();
  });

  const value = el("strong");
  const track = el("div", "range-track", first, last);
  return {
    element: el(
      "div",
      "range",
      el("p", "range-label", "Enchaînements : ", value),
      track,
      el("div", "range-bounds", el("span", "", "1"), el("span", "", String(count))),
    ),
    update(range) {
      first.value = String(range.first);
      last.value = String(range.last);
      value.textContent = rangeLabel(range);
      const steps = Math.max(1, count - 1);
      track.style.setProperty("--from", String((range.first - 1) / steps));
      track.style.setProperty("--to", String((range.last - 1) / steps));
    },
  };
}

/** Ce que le menu reçoit de l'appelant. */
export interface MenuOptions {
  /** Nombre de Chiến lược disponibles : valeur maximale du slider. */
  readonly chienLuocCount: number;
  /** Choix affiché à l'ouverture du menu. */
  readonly range: ChienLuocRange;
  /** Appelée quand le joueur bouge le slider. */
  onRangeChange: RangeHandler;
  /** Appelée quand le joueur lance une partie. */
  onStart: StartHandler;
}

/**
 * Affiche le menu : une fenêtre par jeu, superposées ; le bouton de chacune fait passer l'autre devant.
 *
 * @param root - Élément où afficher le menu ; son contenu est remplacé.
 * @param initialKind - Jeu dont la fenêtre est devant au départ.
 * @param options - Choix actuel des Chiến lược et fonctions à appeler.
 */
export function showMenu(
  root: HTMLElement,
  initialKind: GameKind,
  { chienLuocCount, range, onRangeChange, onStart }: MenuOptions,
): void {
  const kinds: readonly GameKind[] = ["typing", "clicks"];
  let front = initialKind;
  let current = range;

  const items = kinds.map((kind) => {
    const { label, lead, rules } = MENUS[kind];
    const other: GameKind = kind === "typing" ? "clicks" : "typing";
    const swap = button(MENUS[other].label, () => {
      front = other;
      windows.classList.add("swapping");
      update();
    });
    swap.className = "window-swap";
    swap.setAttribute("aria-label", `${MENUS[other].label} : changer de jeu`);

    const slider = createRangeSlider(chienLuocCount, (form) => {
      // Un choix refusé remet le slider sur le dernier choix valide.
      current = onRangeChange(form) ?? current;
      updateRange(current);
    });
    const start = button("", () => onStart(kind, "chienLuoc"));
    const quyen = button("Nhập môn quyền", () => onStart(kind, "nhapMon"));
    quyen.classList.add("secondary");
    const single = button("Techniques isolées", () => onStart(kind, "single"));
    single.classList.add("secondary");
    const panel = el(
      "section",
      "window",
      el("header", "window-bar", el("h2", "", label), swap),
      el(
        "div",
        "window-body",
        el("p", "lead", lead),
        el("ul", "rules", ...rules.map((rule) => el("li", "", rule))),
        slider.element,
        el("div", "actions", start, quyen, single),
      ),
    );
    return { kind, start, slider, panel };
  });

  const windows = el("div", "windows", ...items.map(({ panel }) => panel));

  // Les deux fenêtres partagent le même choix.
  const updateRange = (chosen: ChienLuocRange): void => {
    for (const { start, slider } of items) {
      slider.update(chosen);
      start.textContent = rangeLabel(chosen);
    }
  };

  const update = (): void => {
    for (const { kind, start, panel } of items) {
      const isFront = kind === front;
      panel.classList.toggle("back", !isFront);
      panel.inert = !isFront; // la fenêtre de derrière n'est ni cliquable ni focalisable
      if (isFront) start.focus();
    }
  };

  root.replaceChildren(el("section", "screen", el("h1", "", "Vovinam Việt Võ Đạo"), windows));
  updateRange(range);
  update(); // après l'insertion, pour que le focus fonctionne
}

function endTitle(mode: Mode): string {
  return mode === "nhapMon" ? "Nhập môn quyền terminé" : "Temps écoulé";
}

function fullRunStats({ elapsedMs, timeBonus }: Pick<StatsDto, "elapsedMs" | "timeBonus">): HTMLElement[] {
  return [
    stat("Temps", formatDuration(elapsedMs)),
    stat("Bonus de temps", `+${numberFormat.format(timeBonus)}`),
  ];
}

function recordStat({ score, playedAt, isNew }: BestScore): HTMLElement {
  return stat("Record", isNew ? "Nouveau record !" : `${numberFormat.format(score)} (${dateFormat.format(playedAt)})`);
}

/**
 * @param outcome - Sort de la partie.
 * @returns Les statistiques à ajouter (record, XP), et ce qu'il faut afficher sous les statistiques.
 */
function outcomeParts(outcome: SaveOutcome): { stats: HTMLElement[]; extra: HTMLElement[] } {
  // Narrowing sur `status` : chaque branche ne voit que les champs de son cas.
  switch (outcome.status) {
    case "saved":
      return {
        stats: [recordStat(outcome.best), stat("XP gagnée", `+${numberFormat.format(outcome.xpGained)}`)],
        extra: [xpBar(outcome.profile)],
      };
    case "guest":
      return {
        stats: [],
        extra: [el("p", "rules", "Mode invité : cette partie n’est pas enregistrée. Connecte-toi pour garder tes scores et gagner de l’XP.")],
      };
    case "failed":
      return { stats: [], extra: [el("p", "errors", `Partie non enregistrée : ${outcome.message}`)] };
  }
}

function showEnd(
  root: HTMLElement,
  title: string,
  score: Points,
  stats: readonly HTMLElement[],
  outcome: SaveOutcome,
  onReplay: Action,
  onMenu: Action,
): void {
  const parts = outcomeParts(outcome);
  const replay = button("Rejouer", onReplay);
  replay.disabled = true;
  const menu = button("Menu", onMenu);
  menu.classList.add("secondary");
  root.replaceChildren(
    el(
      "section",
      "screen",
      el("h1", "", title),
      el("p", "final-score", numberFormat.format(score), el("span", "", " points")),
      el("dl", "stats", ...stats, ...parts.stats),
      ...parts.extra,
      el("div", "actions", replay, menu),
    ),
  );
  window.setTimeout(() => {
    replay.disabled = false;
    replay.focus();
  }, REPLAY_DELAY_MS);
}

/**
 * Affiche l'écran de fin du jeu de frappe.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param stats - Statistiques de la partie.
 * @param outcome - Sort de la partie : enregistrée (avec record et XP), invité, ou refusée.
 * @param mode - Mode joué.
 * @param onReplay - Appelée par « Rejouer », actif après un court délai.
 * @param onMenu - Appelée par « Menu ».
 */
export function showTypingEnd(
  root: HTMLElement,
  stats: TypingStatsDto,
  outcome: SaveOutcome,
  mode: Mode,
  onReplay: Action,
  onMenu: Action,
): void {
  const items = [
    stat("Techniques", String(stats.completed)),
    stat("Vitesse", `${numberFormat.format(stats.wpm)} mots/min`),
    stat("Précision", percentFormat.format(stats.accuracy)),
    stat("Meilleur combo", String(stats.bestCombo)),
  ];
  if (mode === "chienLuoc") items.unshift(stat("Chiến lược", String(stats.completedSequences)));
  if (mode === "nhapMon") items.unshift(...fullRunStats(stats));
  showEnd(root, endTitle(mode), stats.score, items, outcome, onReplay, onMenu);
}

/**
 * Affiche l'écran de fin du jeu de clics.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param stats - Statistiques de la partie.
 * @param outcome - Sort de la partie : enregistrée (avec record et XP), invité, ou refusée.
 * @param mode - Mode joué.
 * @param onReplay - Appelée par « Rejouer », actif après un court délai.
 * @param onMenu - Appelée par « Menu ».
 */
export function showClickEnd(
  root: HTMLElement,
  stats: ClickStatsDto,
  outcome: SaveOutcome,
  mode: Mode,
  onReplay: Action,
  onMenu: Action,
): void {
  const average = stats.averageSeconds === null ? "–" : `${secondsFormat.format(stats.averageSeconds)} s`;
  const items = [
    stat("Cartes trouvées", String(stats.found)),
    stat("Temps moyen", average),
    stat("Précision", percentFormat.format(stats.accuracy)),
    stat("Meilleur combo", String(stats.bestCombo)),
  ];
  if (mode === "chienLuoc") items.unshift(stat("Chiến lược", String(stats.completedSequences)));
  if (mode === "nhapMon") items.unshift(...fullRunStats(stats));
  showEnd(root, endTitle(mode), stats.score, items, outcome, onReplay, onMenu);
}

interface Hud {
  readonly elements: readonly HTMLElement[];
  update(hud: HudDto): void;
}

/** Temps, score, combo et barre de progression, communs aux deux jeux. */
function createHud(): Hud {
  const time = el("span");
  const score = el("span");
  const combo = el("span");
  const bar = el("div", "bar-fill");
  return {
    elements: [
      el("dl", "stats", stat("Temps", time), stat("Score", score), stat("Combo", combo)),
      el("div", "bar", bar),
    ],
    update(hud) {
      time.textContent =
        hud.remainingMs === null ? formatDuration(hud.elapsedMs) : `${Math.ceil(hud.remainingMs / 1000)} s`;
      score.textContent = numberFormat.format(hud.score);
      combo.textContent = `${hud.combo} (×${hud.multiplier})`;
      bar.style.transform = `scaleX(${hud.gauge})`;
    },
  };
}

/** Sans limite de temps, il faut pouvoir sortir avant la fin ; sinon, rien à afficher. */
function quitActions(mode: Mode, onQuit: Action): HTMLElement[] {
  if (mode !== "nhapMon") return [];
  const quit = button("Quitter", onQuit);
  quit.classList.add("secondary");
  return [el("div", "actions", quit)];
}

/** Liste des étapes d'un enchaînement ; `hideUpcoming` masque celles qui restent à trouver. */
function stepItems({ steps, stepIndex }: SequenceDto, hideUpcoming: boolean): HTMLElement[] {
  return steps.map((name, index) => {
    const state = index < stepIndex ? "done" : index === stepIndex ? "active" : "";
    const item = el("li", state, hideUpcoming && index >= stepIndex ? "?" : name);
    if (index === stepIndex) item.setAttribute("aria-current", "step");
    return item;
  });
}

function flash(element: HTMLElement, effect: "error" | "completed"): void {
  element.classList.remove("error", "completed");
  void element.offsetWidth; // force le redémarrage de l'animation CSS
  element.classList.add(effect);
}

/** Écran de frappe affiché. */
export interface TypingView {
  /**
   * Met à jour l'affichage.
   *
   * @param state - État du jeu à afficher.
   * @param result - Réponse à la dernière frappe, pour son retour visuel.
   */
  render(state: TypingStateDto, result?: TypeResultDto): void;
}

/**
 * Affiche l'écran du jeu de frappe.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param mode - Mode joué ; « Quitter » n'existe que pour le Nhập môn quyền.
 * @param onQuit - Appelée par « Quitter ».
 * @param onChar - Appelée pour chaque caractère tapé, accents composés compris.
 * @returns De quoi mettre l'écran à jour.
 */
export function showTypingGame(
  root: HTMLElement,
  mode: Mode,
  onQuit: Action,
  onChar: CharHandler,
): TypingView {
  const hud = createHud();
  const title = el("p", "title");
  const steps = el("ol", "steps");
  steps.lang = "vi";
  const name = el("p", "name");
  name.lang = "vi";
  const translation = el("p", "translation");

  const input = el("input", "input");
  input.type = "text";
  input.autocomplete = "off";
  input.autocapitalize = "off";
  input.spellcheck = false;
  input.placeholder = "Tape ici";
  input.setAttribute("aria-label", "Tape le nom de la technique");

  // On lit un <input> plutôt que « keydown » pour gérer les touches mortes (^ + o = ô)
  // et les claviers vietnamiens : leurs lettres n'arrivent qu'en fin de composition.
  const flush = (): void => {
    const text = input.value.normalize("NFC");
    input.value = "";
    for (const char of text) onChar(char);
  };
  input.addEventListener("input", (event) => {
    if (!(event instanceof InputEvent && event.isComposing)) flush();
  });
  input.addEventListener("compositionend", flush);

  const card = el("div", "card", title, steps, name, translation, input);
  root.replaceChildren(
    el(
      "section",
      "screen",
      ...hud.elements,
      card,
      ...quitActions(mode, onQuit),
    ),
  );
  // Un clic à côté du champ ne doit pas interrompre la partie.
  card.addEventListener("click", () => input.focus());
  input.focus();

  return {
    render({ hud: hudState, sequence, current, position }, result) {
      hud.update(hudState);

      title.textContent = sequence.title;
      steps.hidden = sequence.steps.length === 1;
      steps.replaceChildren(...stepItems(sequence, false));
      translation.textContent = current.translation;
      // En NFC, un caractère affiché correspond à un caractère à taper.
      const chars = [...current.name.normalize("NFC")];
      name.replaceChildren(
        el("span", "done", chars.slice(0, position).join("")),
        el("span", "next", chars[position] ?? ""),
        chars.slice(position + 1).join(""),
      );

      if (result === "error" || result === "completed") flash(card, result);
    },
  };
}

/** Regroupe les cartes en paquet au centre de la grille, puis les distribue à leur nouvelle place. */
function animateShuffle(
  grid: HTMLElement,
  cards: readonly HTMLElement[],
  oldPositions: ReadonlyMap<HTMLElement, Point>,
): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const centerX = grid.offsetLeft + grid.offsetWidth / 2;
  const centerY = grid.offsetTop + grid.offsetHeight / 2;
  cards.forEach((card, index) => {
    const x = centerX - card.offsetLeft - card.offsetWidth / 2;
    const y = centerY - card.offsetTop - card.offsetHeight / 2;
    // Légèrement en éventail, pour qu'on voie un paquet et non une seule carte.
    const angle = (index - (cards.length - 1) / 2) * 5;
    const pile = `perspective(900px) translate3d(${x}px, ${y}px, 80px) rotateY(25deg) rotateZ(${angle}deg)`;
    const old = oldPositions.get(card);
    // Une nouvelle carte n'a pas d'ancienne place : elle part directement du paquet.
    const start = old
      ? `perspective(900px) translate3d(${old.left - card.offsetLeft}px, ${old.top - card.offsetTop}px, 0) rotateY(0deg) rotateZ(0deg)`
      : pile;
    card.animate(
      [
        { transform: start, easing: "ease-in" },
        { transform: pile, offset: 0.4, easing: "ease-out" },
        { transform: "perspective(900px) translate3d(0, 0, 0) rotateY(0deg) rotateZ(0deg)" },
      ],
      SHUFFLE_MS,
    );
  });
}

/** Écran de clics affiché. */
export interface ClickView {
  /**
   * Met à jour l'affichage.
   *
   * @param state - État du jeu à afficher.
   * @param result - Réponse au dernier clic, pour son retour visuel.
   */
  render(state: ClickStateDto, result?: ClickResultDto): void;
}

/**
 * Affiche l'écran du jeu de clics.
 *
 * @param root - Élément où afficher l'écran ; son contenu est remplacé.
 * @param mode - Mode joué : la liste des étapes est cachée pour les techniques isolées.
 * @param onQuit - Appelée par « Quitter ».
 * @param onPick - Appelée pour chaque carte cliquée ; sa réponse grise une carte refusée.
 * @returns De quoi mettre l'écran à jour.
 */
export function showClickGame(
  root: HTMLElement,
  mode: Mode,
  onQuit: Action,
  onPick: PickHandler,
): ClickView {
  const hud = createHud();
  const prompt = el("p", "prompt");
  prompt.setAttribute("aria-live", "polite");
  const steps = el("ol", "steps");
  steps.lang = "vi";
  steps.hidden = mode === "single";
  const instruction = mode === "single" ? "Trouve la technique" : "Clique les étapes dans l’ordre";
  const question = el("div", "card", el("p", "title", instruction), prompt, steps);
  const grid = el("div", "choices");
  root.replaceChildren(el("section", "screen", ...hud.elements, question, grid, ...quitActions(mode, onQuit)));

  let shuffledAt = 0;
  const choice = (name: TechniqueName): HTMLButtonElement => {
    const card = el("button", "choice", name);
    card.type = "button";
    card.lang = "vi";
    card.addEventListener("click", (event) => {
      // Pendant le mélange, un clic tomberait sur une carte au hasard (detail vaut 0 au clavier).
      if (event.detail > 0 && event.timeStamp - shuffledAt < CLICK_GUARD_MS) return;
      if (onPick(name) === "error") card.disabled = true;
    });
    return card;
  };

  let shownRound: number | undefined;
  let shownShuffle: number | undefined;
  let buttons = new Map<TechniqueName, HTMLButtonElement>();
  return {
    render(state, result) {
      hud.update(state.hud);
      steps.replaceChildren(...stepItems(state.sequence, true));
      if (state.roundNumber !== shownRound) {
        shownRound = state.roundNumber;
        prompt.textContent = state.sequence.title;
        buttons = new Map(state.cards.map((name) => [name, choice(name)]));
      } else if (result === "correct") {
        // Une carte refusée à une étape peut être la bonne à la suivante.
        for (const card of buttons.values()) card.disabled = false;
      }
      // On ne touche à la grille qu'après un mélange, sinon un clic en cours serait perdu.
      if (state.shuffleNumber !== shownShuffle) {
        shownShuffle = state.shuffleNumber;
        shuffledAt = performance.now();
        const cards = state.cards.flatMap((name) => buttons.get(name) ?? []);
        const oldPositions = new Map(
          cards
            .filter((card) => card.isConnected)
            .map((card) => [card, { left: card.offsetLeft, top: card.offsetTop }]),
        );
        grid.replaceChildren(...cards);
        animateShuffle(grid, cards, oldPositions);
        grid.querySelector<HTMLButtonElement>("button:enabled")?.focus();
      }
      if (result === "error") flash(question, "error");
      if (result === "correct") flash(question, "completed");
    },
  };
}
