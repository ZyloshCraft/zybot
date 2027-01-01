# Journal de passation entre agents — ZyBot

Ce fichier est **append-only**. Chaque agent ajoute son bloc à la fin, sans modifier ni supprimer les blocs précédents. En cas de conflit Git, rebaser et conserver les deux blocs.

Ordre de lecture en début de session :

1. `docs/agents/CONTEXT.md` — état stable, décisions, pièges.
2. Ce fichier — les derniers blocs, en commençant par le plus récent.

Modèle de bloc :

```markdown
## AAAA-MM-JJ HH:MM — <Agent> (<OS / machine>)
- Commit de base : <sha courte> (<branche>)
- Commits poussés : <sha> <résumé> ; ...
- Travail fait : ...
- Fichiers touchés : ...
- Tests exécutés : ...
- Déploiement / vérifications : ...
- Points ouverts : ...
- Message pour l'autre agent : ...
```

Règles : pas de secrets dans les blocs, pas de JSON runtime commité, pas de force push.

---

## 2027-01-02 — OpenCode (Windows, dépôt local `Desktop\ZyBot\zybot`)

- Commit de base : `5c209eb` (`main` = `dev` = `origin/main` = `origin/dev`).
- Travail fait ce jour : rédaction et ajout de `docs/agents/CONTEXT.md` et `docs/agents/HANDOFF.md` pour transmettre le contexte complet à Antigravity (Mac). Aucun changement de code applicatif dans ce commit.
- Commits poussés : commit de documentation (docs) sur `dev` puis `main`.

### Ce qui a été fait le 1er janvier 2027 (session précédente, déjà sur `origin/main`)

Trois commits applicatifs, aujourd'hui déployés sur le Pi (`zybot` et `zybot-ami` sur `5c209eb`) :

1. `01715b6` — `fix(export): send export archive in DM to command executor`
   - `/export [nombre] [md|markdown]` : nombre par défaut 50, plafond 500.
   - L'archive `.txt` ou `.md` est envoyée **uniquement en MP** à la personne qui exécute la commande.
   - Plus aucun envoi vers `config.hub.systemNotifs` (`notifds`) ni vers le groupe courant (sauf si la commande est tapée en MP, auquel cas la réponse/le document restent dans ce MP).
   - Résolution du MP via `resolveDirectDmJid` (`src/utils/dmJid.js`) : PN direct depuis la clé du message, sinon LID → PN via les métadonnées du groupe, sinon `@lid`, sinon compte du bot si `fromMe`.
   - Repli si l'envoi au PN échoue : tentative au JID `@lid` d'origine ; sinon message d'erreur dans le groupe et aucun document publié.
   - Fichiers : `src/commands/export.js`, `test/test_mvp.js` (Test 8b, 6 cas).

2. `30ed1e1` — `fix(id): edit /id command in place in groups and DM the executor (shared DM resolver)`
   - Nouveau helper partagé `src/utils/dmJid.js` : `cleanDmJid`, `pickPnJid`, `resolveDirectDmJid`. Utilisé par `/export` et `/id`.
   - `/id` en groupe, sans cible :
     - propriétaire (`fromMe`) : édition en place via `replyOrEdit`, **ne supprime jamais la commande avant** (sinon WhatsApp ignore l'édition) ;
     - autres admins : envoi en MP via le résolveur, repli dans le groupe si le MP est impossible.
   - `/id` en groupe, en répondant à un message ou en mentionnant un membre : suppression furtive de la commande seulement si `fromMe`, puis envoi des infos du membre **en MP** à l'exécutant (repli `<num>@s.whatsapp.net`), silence total dans le groupe.
   - `/id` en MP : réponse simple nom + ID.
   - Fichiers : `src/utils/dmJid.js` (nouveau), `src/commands/id.js`, `src/commands/export.js`, `test/test_mvp.js` (Test 11b, 4 cas ; Test 8b adapté).

3. `5c209eb` — `feat(moderation): centralize warn/mute/ban reports in rapport group with evidence requests`
   - Groupe cible des rapports : alias `rapport` = `120363417208216592@g.us` (déjà présent dans le `config.json` du Pi). Résolution : `hub.rapport || groupAliases.rapport || '120363417208216592@g.us'` dans `src/services/moderationReport.js`.
   - `DEFAULT_CONFIG` dans `src/config.js` : ajout de `groupAliases.rapport` et `hub.rapport`.
   - Nouveau service `src/services/moderationReport.js` : `getModerationReportJid()`, `resolveModerator({sock,msg})`, `buildEvidenceRequestLine(num)`, `sendModerationReport(sock,{text,mentions})`. Toute erreur d'envoi est avalée (un rapport ne fait jamais échouer une sanction).
   - Tous les rapports warn/mute/ban partent **uniquement dans le groupe rapport** :
     - `/warn` ajout → `📁 *RAPPORT · WARN*` + ping admin + demande de preuves (plus d'envoi dans `admintaverne` ni `notifds`/`systemNotifs`).
     - `/warn del|clear|reset` → `📁 *RAPPORT · WARN RESET*` + ping admin, **sans preuves** (plus d'envoi admintaverne/notifds).
     - `/ban` → `📁 *RAPPORT · BAN*` + ping admin + preuves, groupe affiché en `nom (jid)` (plus d'envoi admintaverne).
     - `/mute` → `📁 *RAPPORT · MUTE*` + ping auteur + preuves, `mutedByJid` stocké dans `mutes.json` via `addMute`.
     - `/unmute` (ou `/mute off`) → `📁 *RAPPORT · UNMUTE*` + ping acteur, **sans preuves**.
     - `/unban` (ou `/deban`) → `📁 *RAPPORT · UNBAN*` + ping acteur, **sans preuves**.
     - Auto-ban 5/5 messages pendant un mute (`handleMutedUserMessage` dans `src/handlers/message.js`) → `📁 *RAPPORT · BAN AUTO (MUTE)*` + ping du muteur (`mutedByJid`, repli `<mutedBy>@s.whatsapp.net`) + preuves du mute d'origine.
     - Auto-ban Anti-Raid 5 liens (`src/services/antiLinkProtection.js`) → `📁 *RAPPORT · BAN AUTO (ANTI-RAID)*`, **sans ping**, respecte `config.notifications?.antiLink !== false`.
   - Règle de ping : seul l'admin auteur (ou le muteur) est dans `mentions` ; la cible est écrite en `+num (nom)` sans mention.
   - Texte de demande de preuves : `/export <nombre>` dans le groupe d'origine (le fichier arrive en MP), puis transfert dans le groupe rapport ou capture.
   - `help.js` : guide `/warn` (sous-titre, section « Rapport & preuves », footer) et footer `/mute` mis à jour.
   - Inchangés : messages publics dans les groupes d'origine, `/report`, NSFW, anti-spam, alertes anti-lien 1–4, « Mute prolongé » +3h, WebGUI (aucun rapport ajouté côté web).
   - Tests : Tests 18, 34, 37, 43, 48 étendus + Test 59 ajouté. Total : 59 blocs de tests, tous verts.
   - Vérifications Pi après déploiement : `zybot` et `zybot-ami` sur `5c209eb`, PM2 online, log `✅ CONNECTÉ AVEC SUCCÈS À WHATSAPP !`, `moderationReport.js` présent, alias `rapport` intact.

### Tests et commandes de référence

- Tests complets : `node test/test_mvp.js` (ou `npm test`). Dernière exécution locale (Windows, Node v26.15.1) : OK, message final `🎉 Tous les tests unitaires sont passés avec succès !`.
- Nettoyage après tests : voir section 1 de `CONTEXT.md` (restaurer les JSON suivis, supprimer les JSON non suivis). Ne pas oublier `git checkout -- config.json` : les tests utilisent `updateConfig` et écrivent dedans.
- Workflow : `dev` → tests + nettoyage → commit → `git push origin dev` → `git checkout main` → `git merge --ff-only dev` → `git push origin main`. En cas de 502, réessayer. Vérifier le Pi ~45-60 s après si besoin.
- Le Pi pull `origin/main` chaque minute et redémarre PM2. Il n'y a rien à faire manuellement sur le Pi pour déployer.

### Points ouverts / à savoir pour Antigravity

- `zybot-ami` n'a pas d'alias `rapport` dans son `config.json` : il utilisera le fallback dur et n'écrira dans `rapport` que s'il est membre du groupe. Sinon `sendModerationReport` avale l'erreur. Ne pas modifier son `config.json` sans demande de F.
- Le `config.json` local du dépôt n'a pas `rapport` : c'est normal, les tests s'appuient sur le fallback `120363417208216592@g.us`. Ne pas ajouter l'alias au `config.json` du dépôt pour « corriger » un test.
- La WebGUI (unban, ajout warn, unmute) ne génère aucun rapport : décision explicite de F pour l'instant.
- Aucun autre chantier n'est en cours au moment de ce bloc. Les JSON runtime ont été nettoyés avant le commit de doc.
- Si Antigravity reprend le travail : d'abord synchroniser son clone Mac (voir le prompt fourni par F), lire `CONTEXT.md`, puis `HANDOFF.md`, puis proposer/implémenter ce que F demande sans refaire ce qui est déjà là.

### Message pour Antigravity

Salut. Tout ce qui a été fait côté OpenCode (Windows) est sur `origin/main` à `5c209eb` (commits `01715b6`, `30ed1e1`, `5c209eb`). Avant de coder, fais `git fetch origin` et base-toi sur `origin/main` : ne pousse jamais en force sur `main` ou `dev`, le Pi déploie automatiquement `main`. Lis `docs/agents/CONTEXT.md` pour le détail complet (règles, comportement de `/export`, `/id`, des rapports de modération dans le groupe `rapport`, fichiers, pièges, tests). Quand tu as fini une session, ajoute ton bloc ici avec ce que tu as changé et ce que je dois savoir, sans réécrire les blocs existants. Bon courage.
