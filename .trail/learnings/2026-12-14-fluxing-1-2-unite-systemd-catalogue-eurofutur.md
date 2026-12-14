---
title: "Fluxing 1.2 : unité systemd, catalogue verrouillé, mondes isolés (4 PR ouvertes)"
author: Eurofutur
date: 2026-12-14
branch: security-levels
cost: { minutes: 53, tokens: 456861 }
touches:
  - README.md
  - docs/extensions.md
  - docs/internals.md
  - loader/catalog.json
  - loader/common/check.cjs
  - loader/common/digest.cjs
  - loader/common/manifest.cjs
  - loader/main.cjs
  - loader/manifest.json
  - loader/page/api.js
---

## Decided
- Lot A (PR #6) : unité systemd `.path` seulement sans pacman ; `apply.sh --settle` ; `system/units.sh`.
- Lots B+C (branche `security-levels`, empilée sur `systemd-path`) : le catalogue fixe version + sha256 + permissions ; règle de blocage dans `loader/common/check.cjs` ; `world` obligatoire dans le manifeste (absent = bloquée, voulu par l'utilisateur) ; API par extension dans `loader/page/api.js` ; clé par extension dans chaque requête ; `FLUXING_DEV=<id>`.
- Ordre de sortie : fusionner + taguer Multiguild 1.4.1 et MessageClickAction 1.0.6 (branches `world-main`), revérifier leurs empreintes, puis Fluxing 1.2.0.

## Tried and ruled out
- Monde isolé comme vrai mur : non. Un script avec le `nonce` de la page passe dans le monde principal (prototype).
- `--user-data-dir` pour un profil vierge : la copie de test se connecte quand même avec le compte réel.

## Watch out
- `pkill -f <chemin>` tue aussi le shell qui le lance si la même ligne de commande contient le chemin : lancer pkill seul.
- Test e2e : copie de `/opt/fluxer-canary-bin`, `XDG_DATA_HOME`/`XDG_STATE_HOME` vers le scratchpad, `--remote-debugging-port` + pilote CDP. Fermer le port ensuite.
- Le clic Update réel n'a pas été testé (tags pas encore publiés).
- `git push` en https : `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push`.
