# Aplat

Mettre un sujet à plat et le trancher. Aplat pose un sujet en graphe de décision binaire sur une toile : chaque fourche est une question à deux branches, les issues sont au bout des chemins, les notes et les dangers sont posés à côté. On voit tout d'un coup, on tranche branche par branche, et ce qui est écarté se grise.

Outil perso, dépôt privé.

## Où on en est

Le prototype est validé : la variante E, une toile à la Figma en trois colonnes.

- Code du prototype : dépôt obelisk, branche `worktree-prototype-mets-a-plat-compendium`, fichier `claude/skills/mets-a-plat/prototype-toile.html`. Les variantes A à D, écartées, sont sur la même branche.
- Ce que le prototype a validé :
  - un carré pour une fourche que l'on tranche, un cercle pour une fourche que le monde tranche, d'après l'analyse de décision de Raiffa ;
  - un graphe plutôt qu'un arbre : plusieurs branches peuvent mener à la même issue, et une fourche qui ne change rien est signalée, comme dans les diagrammes de décision binaires de Bryant ;
  - au survol d'une branche, ce qui tomberait se grise ;
  - l'ordre conseillé : l'irréversible d'abord, puis ce qui fait tomber le plus d'issues ;
  - un frein sur l'irréversible : pré-mortem exigé, puis confirmation ;
  - le texte qui reste lisible quand on dézoome ;
  - la destination ancrée sur la toile, et un verdict quand tout est tranché.

## Stack retenue

- **Moteur** : TypeScript pur. Types, format du fichier décrit par un schéma `zod`, calculs (ce qui est en jeu, la projection, le classement, ce qui ne change rien, le verdict). Testé avec `vitest`.
- **Page** : Vite, React, `@xyflow/react` (React Flow), `elkjs` pour le rangement automatique. Testée avec `playwright`, à la vraie souris.
- **Commande** : un petit serveur Node sans dépendance, `aplat ouvrir sujet.json`. Il sert la page, lit et écrit le fichier, et prévient la page quand le fichier change. Le modèle est le `serve.mjs` de floorplan.
- **Contrat avec l'agent** : le fichier `sujet.json`. Le skill mets-a-plat d'obelisk l'écrit, la page l'enregistre, l'agent le relit.

## Reste à trancher avant de coder

- React ou Vue. La recommandation est React, parce que React Flow y est maintenu par ses auteurs.
- Le format du fichier, en partant de JSON Canvas, le format ouvert des toiles d'Obsidian. Il doit être attaqué par des relecteurs indépendants avant d'être figé.
- Deux auteurs sur un même fichier : un numéro de version, une écriture périmée refusée puis fusionnée, l'historique gardé.
- Qui a changé quoi, toi ou l'agent, pour que le compte rendu sache ce que tu as touché.
- Le moteur refuse les boucles, une fourche qui n'a pas deux branches, une branche qui pointe vers une boîte disparue.
- Ranger les nœuds de l'agent sans bouger ceux que tu as placés.
- Le serveur local : jeton, écoute réservée à la machine, parade contre le rebond DNS.
- L'installation sur le VPS, et un bouton « J'ai fini » qui remplace « je suis repassé ».
