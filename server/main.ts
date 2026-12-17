import "reflect-metadata"; // en premier : class-transformer en a besoin dès la déclaration des classes
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import { createApp } from "./app.ts";
import { Database } from "./db.ts";

// Lance le serveur : l'API sous /api, et le jeu compilé (dist/) s'il existe.
// En développement, Vite sert le jeu et transmet les appels /api à ce serveur.

const PORT = Number(process.env["PORT"] ?? 3000);
const DB_PATH = process.env["DB_PATH"] ?? fileURLToPath(new URL("../data/vovinam.db", import.meta.url));
const DIST = fileURLToPath(new URL("../dist", import.meta.url));

const app = createApp(new Database(DB_PATH));
if (existsSync(DIST)) app.use(express.static(DIST));

app.listen(PORT, () => {
  console.log(`Serveur prêt sur http://localhost:${PORT} (base : ${DB_PATH})`);
});
