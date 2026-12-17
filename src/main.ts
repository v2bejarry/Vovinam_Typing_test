import "reflect-metadata"; // en premier : class-transformer en a besoin dès la déclaration des classes
import "./style.css";
import { ClickGame } from "./game/click-game.ts";
import type { GameFormat } from "./game/clock.ts";
import type { GameStatus } from "./game/game-common.ts";
import type { GameResult } from "./game/result-check.ts";
import { InvalidInputError, RangeInput, parseInput, tryParseInput } from "./input/inputs.ts";
import { toClickStateDto, toTypingStateDto } from "./dto/mappers.ts";
import { load, save } from "./input/storage.ts";
import {
  ALL_TECHNIQUES,
  CHIEN_LUOC,
  NHAP_MON_QUYEN,
  SINGLE_TECHNIQUES,
  TRANSLATION_QUESTIONS,
  type Sequence,
} from "./data/techniques.ts";
import { DEFAULT_SKIN, levelOfSkin, type SkinId } from "./data/levels.ts";
import { LoginInput, RegisterInput, SkinInput, type GameFinishDto, type ProfileDto } from "./api/contract.ts";
import { ApiError, api, type Credentials } from "./api/client.ts";
import type { Action, BestScore, ChienLuocRange, GameKind, Mode, SaveOutcome, TickHandler } from "./types.ts";
import { TypingGame } from "./game/typing-game.ts";
import { showClickEnd, showClickGame, showMenu, showTypingEnd, showTypingGame } from "./ui/ui.ts";
import {
  showAccountBar,
  showAuth,
  showError,
  showHistory,
  showLeaderboard,
  showProfile,
  showSkins,
  toast,
} from "./ui/account.ts";
import { applySkin } from "./ui/skin.ts";

// Point d'entrée : relie la logique des jeux (typing-game, click-game) à l'affichage (ui).

const TICK_MS = 100;

/** Chiến lược choisis dans le menu ; relus au chargement, sauvegardés à chaque choix. */
let range: ChienLuocRange = load("range", RangeInput) ?? { first: 1, last: CHIEN_LUOC.length };

/**
 * @param kind - Jeu choisi.
 * @param mode - Mode choisi.
 * @returns Les enchaînements à jouer.
 */
function sequencesFor(kind: GameKind, mode: Mode): readonly Sequence[] {
  if (mode === "chienLuoc") return CHIEN_LUOC.slice(range.first - 1, range.last);
  if (mode === "nhapMon") return NHAP_MON_QUYEN;
  return kind === "typing" ? SINGLE_TECHNIQUES : TRANSLATION_QUESTIONS;
}

/** Un quyền se fait en entier, sans limite de temps ; le reste se joue en 60 s. */
function formatFor(mode: Mode): GameFormat {
  return mode === "nhapMon" ? "fullRun" : "timed";
}

/**
 * @param selector - Sélecteur CSS.
 * @returns L'élément trouvé.
 * @throws Error si la page ne contient pas l'élément.
 */
function required(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (element === null) throw new Error(`Élément ${selector} introuvable.`);
  return element;
}

const root = required("#app");
const accountBar = required("#account");

/** Joueur connecté, ou `null` pour un invité. */
let profile: ProfileDto | null = null;
/** Dernier jeu affiché au menu, pour y revenir. */
let lastKind: GameKind = "typing";

/**
 * Change de joueur (ou passe en invité) : met à jour la barre du haut et les couleurs.
 *
 * @param next - Joueur connecté, ou `null` pour un invité.
 * @param skin - Skin à afficher ; par défaut celui du joueur, ou le skin des invités.
 * @remarks Le skin est gardé dans le navigateur : au prochain chargement, la page s'ouvre
 * directement à ses couleurs, sans fondu en attendant la réponse du serveur.
 */
function setProfile(next: ProfileDto | null, skin: SkinId = next?.skin ?? DEFAULT_SKIN): void {
  profile = next;
  applySkin(document.documentElement, skin);
  save("skin", { skin });
  showAccountBar(accountBar, next, {
    onHome: () => menu(lastKind),
    onLogin: () => openAuth("login"),
    onRegister: () => openAuth("register"),
    onProfile: openProfile,
    onLeaderboard: () => void openLeaderboard(),
    onLogout: () => void logout(),
  });
}

/** Pendant une partie, la barre du haut est cachée : elle ne peut pas l'interrompre. */
function setPlaying(playing: boolean): void {
  accountBar.hidden = playing;
}

/**
 * @param error - Erreur levée par un appel au serveur.
 * @returns Les messages à afficher.
 */
function messagesOf(error: unknown): string[] {
  if (error instanceof ApiError) return [error.message, ...error.details];
  if (error instanceof InvalidInputError) return [...error.messages];
  return ["Erreur inattendue. Réessaie plus tard."];
}

function openAuth(mode: "login" | "register"): void {
  showAuth(
    root,
    mode,
    async (credentials: Credentials) => {
      try {
        // Même règles que le serveur, vérifiées avant l'envoi pour répondre tout de suite.
        const input = parseInput(mode === "login" ? LoginInput : RegisterInput, credentials);
        const session = await (mode === "login" ? api.login(input) : api.register(input));
        setProfile(session.profile);
        toast(mode === "login" ? `Content de te revoir, ${input.username} !` : `Bienvenue, ${input.username} !`);
        menu(lastKind);
        return [];
      } catch (error) {
        return messagesOf(error);
      }
    },
    () => openAuth(mode === "login" ? "register" : "login"),
    () => menu(lastKind),
  );
}

async function logout(): Promise<void> {
  try {
    await api.logout();
  } catch (error) {
    toast(messagesOf(error).join(" "));
    return;
  }
  setProfile(null);
  toast("Tu es déconnecté. Tu joues maintenant en invité.");
  menu(lastKind);
}

function openProfile(): void {
  if (profile === null) return openAuth("login");
  showProfile(root, profile, {
    onSkins: openSkins,
    onHistory: () => void openHistory(1),
    onBack: () => menu(lastKind),
  });
}

function openSkins(): void {
  if (profile === null) return openAuth("login");
  showSkins(
    root,
    profile,
    async (skin: SkinId) => {
      try {
        setProfile(await api.equipSkin(skin));
        openSkins();
        return undefined;
      } catch (error) {
        return messagesOf(error).join(" ");
      }
    },
    openProfile,
  );
}

async function openHistory(page: number): Promise<void> {
  try {
    showHistory(root, await api.history(page), (next) => void openHistory(next), openProfile);
  } catch (error) {
    showError(root, messagesOf(error).join(" "), () => menu(lastKind));
  }
}

async function openLeaderboard(): Promise<void> {
  try {
    showLeaderboard(root, await api.leaderboard(), profile?.username ?? null, () => menu(lastKind));
  } catch (error) {
    showError(root, messagesOf(error).join(" "), () => menu(lastKind));
  }
}

/**
 * Prévient le serveur qu'une partie commence, sans attendre sa réponse.
 *
 * @returns L'identifiant de la partie à venir (`undefined` si le serveur ne répond pas),
 * ou `undefined` pour un invité, dont rien n'est enregistré.
 */
function startOnServer(kind: GameKind, mode: Mode): Promise<string | undefined> | undefined {
  if (profile === null) return undefined;
  return api.startGame(kind, mode).then(
    ({ gameId }) => gameId,
    () => undefined,
  );
}

/** Record affiché en fin de partie, à partir de la réponse du serveur. */
function bestOf({ game, previousBest }: GameFinishDto): BestScore {
  if (previousBest === null) return { score: game.score, playedAt: game.playedAt, isNew: false }; // la première partie n'a rien battu
  if (previousBest.score >= game.score) return { ...previousBest, isNew: false };
  return { score: game.score, playedAt: game.playedAt, isNew: true };
}

/**
 * Envoie le résultat d'une partie au serveur.
 *
 * @param started - Ce qu'a renvoyé {@link startOnServer}.
 * @param result - Résultat de la partie.
 * @returns Le sort de la partie, à afficher sur l'écran de fin.
 */
async function saveResult(started: Promise<string | undefined> | undefined, result: GameResult): Promise<SaveOutcome> {
  if (started === undefined) return { status: "guest" };
  const gameId = await started;
  if (gameId === undefined) return { status: "failed", message: "le serveur n'a pas répondu au début de la partie." };
  try {
    const finish = await api.finishGame(gameId, result);
    setProfile(finish.profile);
    for (const skin of finish.newSkins) {
      const { label, level } = levelOfSkin(skin);
      toast(`Niveau ${level} atteint : skin « ${label} » débloqué ! Équipe-le depuis ton profil.`);
    }
    return { status: "saved", best: bestOf(finish), xpGained: finish.game.xp, profile: finish.profile };
  } catch (error) {
    return { status: "failed", message: messagesOf(error).join(" ") };
  }
}

function menu(kind: GameKind): void {
  lastKind = kind;
  setPlaying(false);
  showMenu(root, kind, {
    chienLuocCount: CHIEN_LUOC.length,
    range,
    onRangeChange(form) {
      const chosen = tryParseInput(RangeInput, form);
      if (chosen === undefined) return undefined;
      range = chosen;
      save("range", chosen);
      return chosen;
    },
    onStart(chosen, mode) {
      if (chosen === "typing") playTyping(mode);
      else playClicks(mode);
    },
  });
}

/**
 * Rafraîchit l'affichage jusqu'à la fin de la partie.
 *
 * @param game - Partie en cours.
 * @param onTick - Appelée tous les {@link TICK_MS} ms tant que la partie dure.
 * @param onEnd - Appelée une fois, à la fin de la partie.
 * @returns De quoi arrêter le minuteur avant la fin (bouton « Quitter »).
 */
function runTimer(game: GameStatus, onTick: TickHandler, onEnd: TickHandler): Action {
  onTick(performance.now());
  const timer = window.setInterval(() => {
    const now = performance.now();
    if (game.isOver(now)) {
      window.clearInterval(timer);
      onEnd(now);
    } else {
      onTick(now);
    }
  }, TICK_MS);
  return () => window.clearInterval(timer);
}

function playTyping(mode: Mode): void {
  setPlaying(true);
  const started = startOnServer("typing", mode);
  const game = new TypingGame(sequencesFor("typing", mode), performance.now(), { format: formatFor(mode) });
  const quit: Action = () => {
    stop();
    menu("typing");
  };
  const view = showTypingGame(root, mode, quit, (char) => {
    const now = performance.now();
    const result = game.type(char, now);
    if (result !== "ignored" && !game.isOver(now)) view.render(toTypingStateDto(game, now), result);
  });
  const stop = runTimer(
    game,
    (now) => view.render(toTypingStateDto(game, now)),
    (now) => {
      const stats = game.stats(now);
      const result: GameResult = {
        score: stats.score,
        accuracy: stats.accuracy * 100,
        speed: stats.wpm,
        durationMs: Math.round(stats.elapsedMs),
      };
      void saveResult(started, result).then((outcome) => {
        setPlaying(false);
        showTypingEnd(root, stats, outcome, mode, () => playTyping(mode), () => menu("typing"));
      });
    },
  );
}

function playClicks(mode: Mode): void {
  setPlaying(true);
  const started = startOnServer("clicks", mode);
  const game = new ClickGame(sequencesFor("clicks", mode), ALL_TECHNIQUES, performance.now(), {
    format: formatFor(mode),
  });
  const quit: Action = () => {
    stop();
    menu("clicks");
  };
  const view = showClickGame(root, mode, quit, (name) => {
    const now = performance.now();
    const result = game.pick(name, now);
    if (result !== "ignored" && !game.isOver(now)) view.render(toClickStateDto(game, now), result);
    return result;
  });
  const stop = runTimer(
    game,
    (now) => view.render(toClickStateDto(game, now)),
    (now) => {
      const stats = game.stats(now);
      const minutes = stats.elapsedMs / 60_000;
      const result: GameResult = {
        score: stats.score,
        accuracy: stats.accuracy * 100,
        speed: minutes === 0 ? 0 : stats.found / minutes, // une bonne carte = un mot
        durationMs: Math.round(stats.elapsedMs),
      };
      void saveResult(started, result).then((outcome) => {
        setPlaying(false);
        showClickEnd(root, stats, outcome, mode, () => playClicks(mode), () => menu("clicks"));
      });
    },
  );
}

// Au démarrage : dernier skin et menu tout de suite, puis la session si le serveur répond.
setProfile(null, load("skin", SkinInput)?.skin ?? DEFAULT_SKIN);
menu("typing");
api.session().then(
  (session) => setProfile(session.profile),
  () => toast("Le serveur ne répond pas : tu joues en invité, rien n'est enregistré."),
);
