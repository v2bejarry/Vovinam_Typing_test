# Vovinam Việt Võ Đạo – jeux de techniques

Deux petits jeux dans le navigateur pour apprendre le nom des techniques de Vovinam :

- **Frappe** : taper le nom vietnamien des techniques, le plus vite possible.
- **Clics** : cliquer sur les bonnes cartes parmi des pièges.

Le contenu est basé sur ce que j'ai appris dans mon club : il peut être différent de ce
que vous avez appris dans le vôtre. Les traductions françaises ne sont pas officielles.

## Installation et lancement

Il faut [Node.js](https://nodejs.org) 22.13 ou plus récent : le serveur utilise le module `node:sqlite`.

```bash
npm install       # installe les dépendances
npm run dev       # lance le serveur (port 3000) et le jeu sur http://localhost:5173
npm run build     # vérifie les types du client et du serveur (tsc), puis crée le jeu dans dist/
npm start         # après npm run build : serveur et jeu ensemble sur http://localhost:3000
```

Le serveur garde les comptes et les parties dans une base SQLite, `data/vovinam.db`, créée
au premier lancement. Variables d'environnement facultatives : `PORT` (3000 par défaut) et
`DB_PATH` (chemin de la base). En développement, Vite transmet les appels `/api` au serveur
(voir `vite.config.ts`). Sans serveur, le jeu marche quand même, en mode invité.

## Comment jouer

Le menu a deux fenêtres, une par jeu. Le bouton en haut à droite passe de l'une à l'autre.
Chaque jeu a trois modes :

| Mode | Contenu | Durée |
|---|---|---|
| Chiến lược | Les Chiến lược choisis avec le slider, au hasard | 60 s |
| Nhập môn quyền | Les 44 mouvements du quyền, dans l'ordre | Sans limite : plus tu finis vite, plus le bonus de temps est grand |
| Techniques isolées | En frappe : une technique à la fois. En clics : retrouver la technique à partir de sa traduction | 60 s |

- **Frappe** : les accents sont facultatifs (« dam thang » vaut « Đấm thẳng »). Les espaces
  comptent, les majuscules non. Une faute ne fait pas avancer : il faut taper le bon caractère.
- **Clics** : les cartes sont remélangées après chaque clic. Si une technique se répète dans
  un enchaînement, il faut cliquer plusieurs fois sur sa carte.
- **Score** : chaque technique rapporte plus si elle est faite vite et sans faute. Trois
  techniques sans faute d'affilée augmentent le multiplicateur, jusqu'à ×5. Un enchaînement
  sans faute rapporte un bonus.
- **Sauvegarde** : le choix des Chiến lược est gardé dans le navigateur. Les scores ne sont
  enregistrés que pour les joueurs connectés, par le serveur.

## Compte, historique et classement

- **Compte** : inscription (pseudo unique, sans tenir compte des majuscules, et mot de passe
  d'au moins 8 caractères), connexion, déconnexion. Les mots de passe sont hachés avec
  argon2id ; la session est un jeton aléatoire dans un cookie `httpOnly` et `SameSite=Strict`
  (la base ne garde que son hachage).
- **Mode invité** : on peut jouer sans compte, mais rien n'est enregistré.
- **Profil** : pseudo, niveau, XP, meilleur score et skin équipé.
- **Historique** : mes parties, de la plus récente à la plus ancienne, 10 par page.
- **Classement** : les 10 meilleurs joueurs selon leur meilleur score (une ligne par joueur),
  puis ma ligne si je ne suis pas dans le top 10.
- **Contrôle des résultats** : au début d'une partie, le serveur note l'heure. À la fin, il
  refuse un résultat impossible (`src/game/result-check.ts`) : partie chronométrée qui ne dure
  pas 60 s, vitesse surhumaine, Nhập môn quyền incomplet, score plus grand que le maximum
  possible avec le nombre de caractères ou de cartes réussis, durée plus longue que le temps
  écoulé depuis le début de la partie. Un résultat ne peut être envoyé qu'une fois.

## Niveaux et skins de ceinture

Chaque partie rapporte `10 + √score` XP (arrondi ; 0 pour un score nul). Les scores vont
d'environ 500 points pour un débutant à plus de 50 000 pour un expert : avec 1 point = 1 XP,
une seule partie aurait débloqué tous les niveaux. La racine carrée donne 30 à 300 XP par
partie, ce qui garde les seuils prévus cohérents.

| Niveau | Skin | XP totale requise | Parties environ (bon joueur, ~100 XP) |
|---|---|---|---|
| 1 | Bleu et jaune | 0 (skin par défaut) | – |
| 2 | Noir | 500 | 5 |
| 3 | Jaune et rouge | 1 500 | 15 |
| 4 | Rouge et blanc | 4 000 | 40 |
| 5 | Blanc et noir | 6 000 | 60 |
| 6 | Blanc RGB | 10 000 | 100 |

- Niveaux, seuils, formule d'XP et couleurs sont réunis dans `src/data/levels.ts`, partagé
  par le client et le serveur. Les contrastes de chaque skin atteignent au moins 4,5:1 (WCAG AA).
- Le skin change les couleurs par des variables CSS (`--bg`, `--accent`…), posées par
  `src/ui/skin.ts`. Le dernier skin affiché est gardé dans le navigateur. Au build,
  `vite.config.ts` écrit dans `index.html` les couleurs du skin par défaut et un petit script
  qui pose celles du dernier skin avant le premier affichage : pas d'écran blanc ni de fondu.
- Le skin Blanc RGB est animé : l'accent et les contours font le tour de l'arc-en-ciel en boucle
  (teinte `--hue` animée en CSS). Leur luminosité reste fixe (OKLCH), donc le contraste ne
  dépend pas de la teinte. Avec « Réduire les animations » activé dans le système, la teinte ne bouge pas.
- Écran « Changer de skin » (depuis le profil) : les 6 skins avec un aperçu ; ceux qui sont
  verrouillés sont grisés, avec le niveau requis.
- Le serveur calcule l'XP et le niveau, et refuse d'équiper un skin verrouillé. Une barre
  d'XP est affichée en haut, sur le profil et en fin de partie ; une notification annonce
  chaque skin débloqué. Un invité a le skin de niveau 1.

### API du serveur

| Route | Rôle |
|---|---|
| `GET /api/session` | Profil du joueur connecté, ou `null` |
| `POST /api/auth/register`, `/login`, `/logout` | Compte et session |
| `POST /api/games` | Début d'une partie : le serveur note l'heure |
| `POST /api/games/:id/result` | Résultat : vérifié, enregistré, XP ajoutée |
| `GET /api/games?page=1&pageSize=10` | Historique |
| `GET /api/leaderboard` | Top 10 et ma position |
| `PUT /api/profile/skin` | Équiper un skin débloqué |

Les erreurs ont toujours la forme `{ "error": "message", "details": ["…"] }`, en français.

## Organisation du code

Les données, la logique et l'affichage sont dans des dossiers séparés :

| Fichier | Rôle |
|---|---|
| `src/main.ts` | Point d'entrée : relie la logique, l'affichage et le serveur |
| `src/types.ts` | Alias de types communs, utilisés partout |
| **`src/data/`** | **Données du jeu** |
| `src/data/techniques.ts` | Techniques, Chiến lược, Nhập môn quyền |
| `src/data/levels.ts` | Niveaux, seuils d'XP, skins et leurs couleurs (partagé avec le serveur) |
| **`src/game/`** | **Logique des jeux, sans DOM** |
| `src/game/typing-game.ts` | Jeu de frappe |
| `src/game/click-game.ts` | Jeu de clics |
| `src/game/game-common.ts` | Règles communes aux deux jeux : multiplicateur, mélange, réglages |
| `src/game/clock.ts` | Temps d'une partie et bonus de temps |
| `src/game/result-check.ts` | Vérification qu'un résultat est possible (utilisée par le serveur) |
| **`src/api/`** | **Échanges avec le serveur** |
| `src/api/contract.ts` | Classes des requêtes (Input) et des réponses (DTO), partagées avec le serveur |
| `src/api/client.ts` | Appels au serveur, avec validation des réponses |
| **`src/dto/`** | **Données envoyées à l'affichage** |
| `src/dto/dto.ts` | DTO : les données que l'affichage reçoit |
| `src/dto/mappers.ts` | Conversion de l'état d'un jeu en DTO |
| **`src/input/`** | **Données reçues de l'extérieur** |
| `src/input/inputs.ts` | Classes Input et validation des données en entrée |
| `src/input/storage.ts` | Sauvegarde dans le navigateur, avec validation à la relecture |
| **`src/ui/`** | **Affichage** |
| `src/ui/ui.ts` | Affichage des jeux (DOM) |
| `src/ui/account.ts` | Barre du compte, connexion, profil, skins, historique, classement |
| `src/ui/skin.ts` | Applique un skin par des variables CSS |
| `src/ui/dom.ts` | Petits outils d'affichage communs |
| **`server/`** | **Serveur (Node, Express, SQLite)** |
| `server/main.ts` | Lance le serveur |
| `server/app.ts` | Routes de l'API |
| `server/auth.ts` | Mots de passe (argon2) et sessions (cookie httpOnly) |
| `server/db.ts` | Base de données SQLite (`node:sqlite`) |

La logique des jeux ne touche ni au DOM ni à l'horloge : l'instant présent est toujours
passé en paramètre. On peut donc tester une partie de 60 s sans attendre.

### Trajet des données

```text
Entrées (slider, localStorage)          Sorties (vers l'écran)
          │ unknown                       TypingGame / ClickGame
          ▼                                       │
plainToInstance(RangeInput, …)          mappers.ts │ toDto() = plainToInstance
          │                                       ▼
validateSync() ── invalide → ignoré     TypingStateDto, ClickStateDto, …
          │ valide                                │
          ▼                                       ▼
      main.ts ───────────────────────────────▶  ui.ts
```

- **En entrée**, le slider envoie ses valeurs en texte (`"3"`), comme un formulaire.
  `plainToInstance` crée une `RangeInput`, et `@Type(() => Number)` convertit le texte en
  nombre. `validateSync` vérifie ensuite les règles (`@IsInt`, `@Min`, `@Max`, et une règle
  maison : le dernier Chiến lược ne vient pas avant le premier). Ce qui est relu dans le
  navigateur passe par le même chemin : une sauvegarde abîmée est ignorée au lieu de faire
  planter le jeu.
- **Avec le serveur**, les mêmes classes servent des deux côtés (`src/api/contract.ts`) : le
  client vérifie le formulaire d'inscription avec `RegisterInput` avant de l'envoyer, le
  serveur le vérifie à nouveau, et le client valide chaque réponse avec sa classe DTO.
- **En sortie**, `toDto` utilise aussi `plainToInstance`, avec `excludeExtraneousValues` :
  seuls les champs marqués `@Expose` arrivent à l'affichage. Par exemple, la catégorie
  d'une technique n'est pas transmise.

## Ajouter des Chiến lược

Les ajouter à la suite dans `CHIEN_LUOC` (`src/data/techniques.ts`). Le slider et la validation
s'adaptent tout seuls au nombre de Chiến lược. Les noms de techniques ne doivent contenir
que des lettres et des espaces.

## Notions TypeScript utilisées

| Notion | Où la trouver |
|---|---|
| Types littéraux et unions | `Mode`, `GameKind` (`types.ts`), `Category` (`techniques.ts`), `TypeResultDto` (`dto.ts`), `SkinId` (`levels.ts`) |
| Union discriminée | `SaveOutcome` (`types.ts`), traitée par un `switch` dans `outcomeParts` (`ui.ts`) |
| Type littéral gabarit | `CssVariable` (`levels.ts`) : `` `--${keyof SkinColors}` ``, `ApiPath` (`client.ts`) |
| Interfaces | `Technique`, `Sequence`, `GameStatus`, `GameOptions`, `LevelConfig`, `ApiClient` |
| Intersections | `BestScore` (`types.ts`), `HudSource` (`mappers.ts`), `Credentials` (`client.ts`) |
| Alias de types | `types.ts` : `Timestamp`, `Milliseconds`, `Points`, `Ratio`, `Action`… |
| `unknown`, narrowing, type guard | `isPlainObject` et `parseInput` (`inputs.ts`), `load` (`storage.ts`), `isSkinId` (`levels.ts`), `hasClientStatus` (`server/app.ts`), lecture des lignes SQLite (`server/db.ts`) |
| Génériques | `shuffle<T>`, `parseInput<T>`, `load<T>`, `toDto<T>`, `Plain<T>`, `request<T>` (`client.ts`), `transaction<T>` (`server/db.ts`) |
| Types utilitaires | `Partial<GameOptions>`, `Pick<StatsDto, …>`, `Omit<Technique, "category">`, `Omit<GameRow, "id">`, `Pick<ProfileDto, …>`, `Record`, `Readonly` |
| Classes, héritage, `implements` | DTO (`TypingStatsDto extends StatsDto`), jeux (`implements GameStatus`) |
| Décorateurs | class-validator et class-transformer (`inputs.ts`, `dto.ts`, `contract.ts`) |

Le projet est compilé en mode `strict`, avec `noUncheckedIndexedAccess`, et n'utilise
jamais `any`.
# Vovinam_Typing_test
