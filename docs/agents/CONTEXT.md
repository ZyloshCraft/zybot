# Contexte projet ZyBot pour agents

Dernière mise à jour : 2027-01-02
Base de référence : `origin/main` = `5c209eb` (branche `main` et `dev` alignées)
Auteur de ce document : agent OpenCode (Windows), à destination de l'agent Antigravity (Mac) et de tout agent qui reprend le dépôt.

Ce document décrit l'état du dépôt et les décisions prises, en particulier les modifications faites le 1er janvier 2027 et celles qui les précèdent immédiatement. Il est volontairement très détaillé pour qu'un agent qui n'a aucun contexte de conversation puisse reprendre sans casser ce qui a été fait.

Pour le journal chronologique des sessions et les messages entre agents, voir `docs/agents/HANDOFF.md` (append-only).

---

## 1. Vue d'ensemble technique

- Projet : `ZyBot`, bot WhatsApp selfbot basé sur `@whiskeysockets/baileys` (`^7.0.0-rc14`), Node.js ESM (`"type": "module"`), version applicative `1.28.0`.
- Dépendances directes : `@whiskeysockets/baileys`, `pino`, `qrcode-terminal`. Le reste est du Node natif et du code maison.
- Point d'entrée : `src/index.js`. WebGUI dans `src/web/server.js` (servie par le même process).
- Commandes : `src/commands/*.js`, enregistrées via `src/commands/index.js`. Handler central : `src/handlers/message.js`.
- Services métier : `src/services/*.js`. Utilitaires : `src/utils/*.js`.
- Tests : un seul fichier, `test/test_mvp.js` (tests numérotés, exécutés séquentiellement avec `node:assert`). Commande : `node test/test_mvp.js` (équivalent `npm test`). Doit se terminer par `🎉 Tous les tests unitaires sont passés avec succès !` avec code de sortie 0.
- Node testé localement (Windows) : v26.15.1. Le Pi fait tourner Node v20.20.2. Rester compatible Node 20 (pas d'API récente non supportée).
- Deux instances tournent sur le même Raspberry Pi via PM2 :
  - `zybot` : instance principale (utilisateur `valen`), dossier `~/zybot`. C'est celle qui a l'alias `rapport` et les permissions de modération.
  - `zybot-ami` : instance secondaire, dossier `~/zybot-ami`. Son `config.json` a `groupAliases = {}` et `roleCommands: null`. Elle n'a pas d'alias `rapport`.
- Déploiement : le Pi vérifie `origin/main` toutes les minutes, fait un pull et redémarre PM2 automatiquement. **Pousser sur `main` = déployer**. Un push de documentation sur `main` redémarre donc les bots (sans danger, ~1 minute d'indisponibilité).
- GitHub peut renvoyer des 502 transitoires : réessayer le push après quelques secondes.

### Arborescence utile

```
src/
  config.js                     configuration, DEFAULT_CONFIG, isHubGroup, getCommandsGroupJid
  index.js                      démarrage, événements Baileys, auto-update
  commands/
    warn.js                     /warn, /av, /avertir (ajout, list, del, scan, help)
    ban.js                      /ban, /kick
    unban.js                    /unban, /deban
    mute.js                     /mute (alias /unmute, /mute off)
    export.js                   /export
    id.js                       /id, /groupid, /jid
    help.js                     guides /warn, /mute, menus par rôle
    ...
  handlers/
    message.js                  routage messages, handleMutedUserMessage
    groupParticipants.js        arrivees/departs (anti-bypass mute)
  services/
    moderationReport.js         NOUVEAU : rapports de modération dans le groupe rapport
    antiLinkProtection.js       anti-raid / anti-lien des nouveaux membres
    muteStore.js                mutes.json, pénalité +3h, mutedByJid, auto-ban
    warnStore.js                warns.json
    banStore.js                 bans.json
    contactStore.js             contacts/pseudos
    messageStore.js             historique messages en mémoire (survit 15 jours)
    permissionStore.js          permissions.json, rôles default/modo/admin, trusted
    auditLogStore.js            logs d'audit
    ...
  utils/
    dmJid.js                    NOUVEAU : résolution du MP de l'exécutant d'une commande
    stealth.js                  replyOrEdit, replyOrEditTemporary, sendStealthMessage, marquage non-lu
    groupCache.js               getCachedGroupMetadata, findBotParticipant, invalidate
    ui.js                       formatShort, formatLong, formatError, formatUsage, formatProgress
docs/agents/
  CONTEXT.md                    ce fichier
  HANDOFF.md                    journal append-only entre agents
test/
  test_mvp.js                   tous les tests (actuellement 59 blocs numérotés + sous-cas)
```

### Fichiers JSON runtime à ne jamais committer

Ces fichiers sont générés/mis à jour à l'exécution ou par les tests. Plusieurs sont suivis par Git (donc `git checkout --` suffit), d'autres sont non suivis (à supprimer).

Suivis, à restaurer après tests :

```
config.json
anti_raid.json
member_notes.json
mutes.json
persopings.json
scheduled_messages.json
```

Non suivis, à supprimer après tests :

```
antidelete_history.json
api-usage.json
audit_logs.json
bans.json
contacts.json
giveaways.json
group_activity.json
macros.json
message_history.json
permissions.json
stats.json
statuses.json
tacos.json
warns.json
wrapped-2026.json
command_group_notified.json
```

Commande PowerShell utilisée côté Windows :

```powershell
git checkout -- config.json anti_raid.json member_notes.json mutes.json persopings.json scheduled_messages.json
Remove-Item -ErrorAction SilentlyContinue antidelete_history.json, api-usage.json, audit_logs.json, bans.json, contacts.json, giveaways.json, group_activity.json, macros.json, message_history.json, permissions.json, stats.json, statuses.json, tacos.json, warns.json, wrapped-2026.json, command_group_notified.json
```

Sur Mac (bash) :

```bash
git checkout -- config.json anti_raid.json member_notes.json mutes.json persopings.json scheduled_messages.json
rm -f antidelete_history.json api-usage.json audit_logs.json bans.json contacts.json giveaways.json group_activity.json macros.json message_history.json permissions.json stats.json statuses.json tacos.json warns.json wrapped-2026.json command_group_notified.json
```

Ne jamais committer `config.json` modifié par les tests : le `config.json` du dépôt local n'a pas l'alias `rapport` (les tests passent par le fallback dur) et le Pi a son propre `config.json` non versionné.

---

## 2. Règles d'or pour les agents

1. **Jamais de `git push --force` ni `--force-with-lease` sur `main` ou `dev`.** Un push non fast-forward est rejeté par GitHub : faire `git fetch origin` puis rebase/cherry-pick, jamais écraser l'historique.
2. **Synchroniser avant de coder** : `git fetch origin`, se placer sur une base à jour de `origin/main` (via `dev`), lire `docs/agents/CONTEXT.md` et le dernier bloc de `docs/agents/HANDOFF.md`.
3. **Workflow** : travailler sur `dev` → `node test/test_mvp.js` → nettoyer les JSON runtime → commit → `git push origin dev` → `git checkout main` → `git merge --ff-only dev` → `git push origin main` → attendre ~45-60 s → vérifier sur le Pi si demandé. En cas de 502, réessayer. Si le clone Mac a des modifications locales à garder, créer une branche `feat/...` et ne pas toucher `main` tant que la base n'est pas alignée sur `origin/main`.
4. **Ne pas modifier le `config.json` du Pi** sans demande explicite de F. L'alias `rapport` y est déjà. Ne pas mettre de secrets (mot de passe SSH, mots de passe WebGUI, clés API) dans le dépôt ni dans les docs.
5. **Ne pas casser les comportements publics** : textes et mentions des messages dans le groupe d'origine (warn public, ban public, mute public, unmute public, ban automatique 5/5, avertissements anti-lien 1–4, « Mute prolongé » +3h) doivent rester identiques.
6. **Rapports de modération uniquement dans le groupe `rapport`** : plus aucun envoi de warn/ban/mute dans `admintaverne`, `notifds`/`systemNotifs` (voir section 4). Les autres notifications (report, NSFW, anti-spam, alertes anti-lien 1–4, etc.) ne sont pas concernées.
7. **Pas de ping de la cible** dans les rapports : la cible est écrite en `+num (nom)` sans mention. Seul l'admin auteur (ou le muteur pour l'auto-ban 5/5) est dans `mentions`.
8. **Les WebGUI ne génère pas de rapport de modération** (voir section 4.10) : ne pas en ajouter sans demande.
9. **Toujours lancer les tests et nettoyer les JSON runtime** avant de commit. Un test qui laisse `config.json` modifié ne doit pas être commité.
10. **Documentation vivante** : à la fin d'une session, ajouter un bloc dans `docs/agents/HANDOFF.md` (sans réécrire les blocs précédents) ; mettre à jour `CONTEXT.md` si une décision structurante change.

---

## 3. Modification `01715b6` — `/export` en MP à l'exécutant

Commit : `01715b6da407be85bba2cdc70e2a42048332e7f2` (1er janvier 2027, 18:06).
Fichiers : `src/commands/export.js`, `test/test_mvp.js`.

### Problème initial
`/export` envoyait l'archive dans `config.hub.systemNotifs` (groupe `notifds`) ou dans le groupe courant, ce qui exposait l'historique aux autres membres ou polluait le hub. Objectif : l'archive part uniquement en message privé (MP) à la personne qui exécute la commande.

### Comportement actuel de `/export` (`src/commands/export.js`)
- Syntaxe : `/export [nombre] [md|markdown]`.
  - `count` par défaut : `50`.
  - Tout argument entier positif est pris comme nombre de messages, plafonné à `500` (`Math.min(parsed, 500)`).
  - `md` ou `markdown` (insensible à la casse) déclenche le format Markdown.
- Source des messages : `getChatMessages(jid, count)` de `src/services/messageStore.js` (historique mémoire du chat courant).
  - Si aucun message : réponse `⚠️ Aucun message mémorisé pour cette discussion dans l'historique récent du bot.` et arrêt.
- Message d'attente : `⏳ Génération de l'archive <format> (<n> messages)...` via `replyOrEdit` (l'édition en place est gérée par `stealth.js`).
- Nom du chat : `meta.subject` via `getCachedGroupMetadata` en groupe, sinon `Discussion privée (+<num>)`.
- Formats :
  - `.txt` : en-tête avec discussion, identifiant, date, nombre de messages, puis chaque message `[date fr-FR] Pseudo (+num) :\n<texte>` ; les médias sans texte sont notés `_(Média ou message sans texte)_`.
  - `.md` : en-tête Markdown, chaque message en `### **Pseudo** (\`+num\`) - *date*` avec le texte cité (`> `). `fromMe` est affiché `Valentin (Moi)` / `**Valentin (Moi)**` (comportement historique conservé).
  - Nom de fichier : `export_<nom_chat_nettoyé>_<timestamp>.<txt|md>`, caractères non `[a-zA-Z0-9_-]` remplacés par `_`.
- Envoi : `resolveExportDmJid({ sock, msg, jid })`, exporté et délégant à `resolveDirectDmJid` de `src/utils/dmJid.js`.
  - Si aucun MP déterminable : réponse `❌ Impossible de déterminer votre numéro pour envoyer l'archive en message privé.` et arrêt (aucun envoi dans le groupe).
  - Payload : `{ document: Buffer, mimetype, fileName, caption }`. La caption rappelle format, origine, nombre de messages, date.
  - Repli si l'envoi au numéro échoue : tentative vers `cleanDmJid(msg.key.participant)` (JID `@lid` d'origine) s'il diffère.
  - Si l'envoi échoue encore : log `[Export] Échec de l'envoi du MP à <jid>`, réponse `❌ Impossible d'envoyer l'archive en message privé. Vérifiez que vous pouvez recevoir des MP de la part du bot, puis réessayez.` et arrêt.
  - En cas de succès, si la cible diffère du chat courant : `✅ Archive de <n> messages envoyée en message privé (.txt|.md).` dans le chat d'origine (édition/réponse via `replyOrEdit`).
- Il n'y a plus AUCUN envoi vers `config.hub.systemNotifs`.
- `resolveExportDmJid` reste exporté pour les tests (wrapper de `resolveDirectDmJid`).

### Tests ajoutés (Test 8b dans `test/test_mvp.js`)
1. Commande en groupe avec LID + `participantAlt` (PN) → document en MP vers le PN, rien dans le groupe.
2. LID seul → résolution LID → PN via les métadonnées du groupe.
3. Rien d'exploitable → repli sur le JID `@lid`.
4. Commande tapée en MP → document envoyé dans la discussion, sans confirmation supplémentaire.
5. Échec du MP → repli `@lid`, puis message d'erreur dans le groupe, aucun document publié.
6. `fromMe` en groupe → compte du bot (PN).

---

## 4. Modification `30ed1e1` — `/id` et résolveur de MP partagé

Commit : `30ed1e1015d40f8940359a9973d1a7823b9c9b0b` (1er janvier 2027, 18:33).
Fichiers : `src/utils/dmJid.js` (nouveau), `src/commands/id.js`, `src/commands/export.js` (refactor pour utiliser le helper), `test/test_mvp.js`.

### 4.1 `src/utils/dmJid.js`
Fonctions exportées :

- `cleanDmJid(value)` :
  - accepte une chaîne ou un objet (`user`, `jid`, `id`) ;
  - retire les espaces, exige un `@`, rejette `g.us`, `broadcast`, `newsletter` et tout serveur autre que `s.whatsapp.net`, `lid`, `c.us` ;
  - retire le suffixe d'appareil (`:12`), ne garde que les chiffres de la partie utilisateur ;
  - `c.us` est normalisé en `s.whatsapp.net` ;
  - retourne `''` si invalide.
- `pickPnJid(...values)` : retourne le premier JID valide en `@s.whatsapp.net`.
- `resolveDirectDmJid({ sock, msg, jid })` : détermine le MP de l'exécutant d'une commande.
  1. Si `jid` n'est pas un groupe : le chat courant est déjà le bon MP (normalisé via `cleanDmJid`).
  2. Candidats dans l'ordre : `key.participant`, `key.participantAlt`, `key.participantPn`, `key.participantLid`, `key.senderPn`, `key.senderLid`, `key.remoteJidAlt`, et si `fromMe` : `sock.user.id` puis `sock.user.lid`. Premier PN (`@s.whatsapp.net`) trouvé.
  3. Sinon résolution LID → PN via `getCachedGroupMetadata(sock, jid)` : cherche un participant dont l'un des identifiants (`id`, `lid`, `phoneNumber`, `jid`) correspond au JID expéditeur, puis prend son PN.
  4. Repli final : JID direct de l'expéditeur (par ex. `@lid`), sinon PN/compte du bot.
- Le module est importé par `/export` et `/id`. Pas de dépendance circulaire.

### 4.2 `src/commands/id.js` — comportement
- Commande `id`, alias `groupid`, `jid`. `adminOnly: true`.
- **Cas 1 : ciblage d'un membre** (réponse à un message : `contextInfo.participant` ; ou mention : `contextInfo.mentionedJid[0]`).
  - Si le message vient du propriétaire (`msg.key.fromMe`) : suppression furtive de la commande dans le groupe (`delete: msg.key`).
  - Récupère pseudo (message archivé `findMessageById(contextInfo.stanzaId)` puis `contactStore`) et nom du groupe (`getCachedGroupMetadata`).
  - Construit un texte `IDENTIFIANT DU MEMBRE (ZYBOT)` avec pseudo, JID/LID exact, numéro/code, groupe d'origine, astuce `/warn <num> [raison]`.
  - Envoie ce texte **en MP** à l'admin qui a demandé via `resolveDirectDmJid`. Si l'envoi échoue, tentative vers `<num>@s.whatsapp.net` du même JID.
  - **Silence total dans le groupe** (aucun message, aucune réaction).
- **Cas 2 : pas de cible, en groupe** :
  - Construit `IDENTIFIANT DU GROUPE` : nom, ID, nombre de membres, alias trouvé dans `config.groupAliases` (ou message invitant à `/groupe alias <nom>`), astuce `/id` en réponse.
  - **Propriétaire** : `replyOrEdit` → la commande est **éditée en place**. Ne JAMAIS supprimer le message avant : WhatsApp ignore l'édition d'un message révoqué et rien ne s'affiche. C'est une régression corrigée par ce commit.
  - **Autres admins** : envoi en MP via `resolveDirectDmJid` ; si le MP échoue (pas de destinataire ou erreur), repli sur `replyOrEdit` dans le groupe.
- **Cas 3 : en MP** : réponse simple avec nom du contact et ID.

### 4.3 Tests (Test 11b)
1. Propriétaire en groupe sans cible : édition en place, jamais de suppression avant.
2. Propriétaire en groupe en répondant à un membre : silence dans le groupe + MP à l'exécutant.
3. Modo en groupe sans cible : MP chez le modo (LID → PN), rien dans le groupe.
4. Modo en groupe avec MP impossible : repli réponse dans le groupe.

Note : Test 8b (section 3) vérifie aussi le résolveur partagé. Les tests utilisent notamment `33600000000@s.whatsapp.net` comme compte bot.

---

## 5. Modification `5c209eb` — rapports de modération dans le groupe `rapport`

Commit : `5c209ebffd368163cf246a46a7e31c7d159276b0` (1er janvier 2027, 18:44).
Fichiers : `src/services/moderationReport.js` (nouveau), `src/config.js`, `src/commands/warn.js`, `src/commands/ban.js`, `src/commands/mute.js`, `src/commands/unban.js`, `src/commands/help.js`, `src/handlers/message.js`, `src/services/antiLinkProtection.js`, `src/services/muteStore.js`, `test/test_mvp.js`.

### 5.1 Besoin exprimé par F
Les admins ont créé un groupe dédié pour éviter les confusions : toutes les sanctions (warn, mute, ban) doivent y arriver, avec un ping de l'admin qui a sanctionné pour lui demander de déposer les preuves (via `/export` dans le groupe d'origine, le fichier arrivant en MP, puis transfert dans le groupe rapport ou capture d'écran). Le groupe cible est le groupe avec l'alias `rapport` = `120363417208216592@g.us`.

Décisions validées par F :
- destination unique `rapport` ; plus d'envoi dans `admintaverne` ni `notifds`/`systemNotifs` pour ces sanctions ;
- preuves demandées pour `/warn` (ajout), `/mute`, `/ban`, auto-ban 5/5 pendant un mute ;
- **pas de demande de preuves** pour `/warn del`, `/unban`, `/unmute` (trace avec ping seulement) ;
- auto-ban Anti-Raid (5 liens) : rapport dans `rapport` **sans ping** (sanction système) ;
- `/report`, NSFW, anti-spam, alertes anti-lien 1–4, « Mute prolongé » (+3h) inchangés ;
- WebGUI (ajout warn / unban / unmute via panneau) hors scope (aucune notif aujourd'hui, pas d'admin à pinger).

### 5.2 `src/services/moderationReport.js` (API)
- Constante `MODERATION_REPORT_FALLBACK_JID = '120363417208216592@g.us'`.
- `getModerationReportJid()` : `config.hub?.rapport || config.groupAliases?.rapport || MODERATION_REPORT_FALLBACK_JID`, trim si chaîne. Le fallback dur garantit que les rapports marchent même si l'alias saute dans `config.json`.
- `resolveModerator({ sock, msg })` : retourne `{ jid, num }`.
  - Si `msg.key.fromMe` : candidats `[key.participant, sock.user.id, sock.user.lid, key.participantAlt, key.participantPn, key.senderPn]`. Objectif : le compte du bot, **jamais le JID du groupe** quand `participant` est absent (`remoteJid` n'est volontairement pas candidat).
  - Sinon : `[key.participant, key.participantAlt, key.participantPn, key.senderPn, key.senderLid, remoteJid si pas @g.us]`.
  - Retire le suffixe d'appareil (`:12`) du JID ; `num` = chiffres de la partie locale. Si rien : `{ jid: '', num: '' }`.
- `buildEvidenceRequestLine(moderatorNum)` :
  - `📎 *Preuves demandées* : @<num> lance \`/export <nombre>\` dans le groupe d'origine (le fichier arrive en MP), puis transfère-le dans ce groupe ou envoie une capture.`
  - Si `moderatorNum` vide : pas de `@`.
- `sendModerationReport(sock, { text, mentions = [] })` :
  - envoie vers `getModerationReportJid()` uniquement ;
  - déduplique et retire les mentions vides ; n'ajoute `mentions` que si non vide ;
  - retourne `true`/`false` ; toute erreur est catchée et loguée `[Rapport] Erreur envoi rapport modération vers <dest>: <message>`. Une sanction ne doit jamais échouer à cause du rapport.
- `src/config.js` : ajout de `groupAliases.rapport = '120363417208216592@g.us'` et `hub.rapport = '120363417208216592@g.us'` dans `DEFAULT_CONFIG` (les configs existantes sans ces clés continuent de marcher via le fallback).

### 5.3 Tableau des rapports

Format commun : titre `📁 *RAPPORT · <TYPE>*` puis le message formaté (`formatShort`/`formatLong` de `src/utils/ui.js`).

| Déclencheur | Titre du rapport | Ping (`mentions`) | Preuves | Fichier |
|---|---|---|---|---|
| `/warn` ajout | `RAPPORT · WARN` | admin émetteur (`adminJid`) | oui | `src/commands/warn.js` |
| `/warn del` / `clear` / `reset` | `RAPPORT · WARN RESET` | admin émetteur | non | `src/commands/warn.js` |
| `/ban` | `RAPPORT · BAN` | admin émetteur (`issuerJid`) | oui | `src/commands/ban.js` |
| `/mute` | `RAPPORT · MUTE` | auteur (`actorJid`) | oui | `src/commands/mute.js` |
| `/unmute` ou `/mute off` | `RAPPORT · UNMUTE` | acteur (`actorJid`) | non | `src/commands/mute.js` |
| `/unban` / `/deban` | `RAPPORT · UNBAN` | acteur | non | `src/commands/unban.js` |
| Auto-ban 5/5 messages pendant un mute | `RAPPORT · BAN AUTO (MUTE)` | auteur du mute (`muteState.mutedByJid`, repli `<mutedBy>@s.whatsapp.net`) | oui (mute d'origine) | `src/handlers/message.js` |
| Auto-ban Anti-Raid (5 liens) | `RAPPORT · BAN AUTO (ANTI-RAID)` | aucun | non | `src/services/antiLinkProtection.js` |

La cible est toujours affichée en `+<num> (<nom ou +num>)` **sans mention**. Le ping se fait via le texte `@<num>` + `mentions: [jid]` de l'admin uniquement.

### 5.4 Détail par fichier

#### `src/commands/warn.js`
- Importe `getModerationReportJid`, `resolveModerator`, `sendModerationReport`, `buildEvidenceRequestLine`.
- `adminJid`/`adminNum` via `resolveModerator({ sock, msg })` (remplace l'ancien calcul `participant || sock.user.id || remoteJid` qui pouvait retomber sur le groupe).
- `reportJid = getModerationReportJid()` ; `isModerationHub = jid === adminTaverneJid || jid === reportJid` (si la commande est tapée dans le groupe rapport, on ne supprime pas la commande ; la logique de suppression du message public dans un groupe tiers reste `!isPrivate && !isModerationHub`).
- `/warn del` : après le `replyOrEdit` dans le groupe courant, envoie `📁 *RAPPORT · WARN RESET*\n<logText>` avec `mentions: [adminJid]` et **aucune** ligne de preuves. Plus d'envoi dans `admintaverne` ni `systemNotifs`.
- `/warn` ajout : le message public dans le groupe d'origine est inchangé (`@cible a été averti pour <raison> par @modo`, mentions `[targetJid, adminJid]`). Si `config.notifications?.warnAlerts !== false` : un seul rapport `📁 *RAPPORT · WARN*\n<adminLogText>\n<buildEvidenceRequestLine(adminNum)>`, `mentions: [adminJid]`. `adminLogText` reste le `formatLong` historique (titre `Warn · +num (pseudo)`, sous-titre `<groupe> · par @adminNum`, historique des avertissements, raison actuelle).
- Plus d'envoi dans `admintaverne` ni `notifds`/`systemNotifs` pour warn et warn del.
- Description de la commande mise à jour : `... avec rapports dans le groupe rapport`.
- Note : `warnResolver.js` (warns historiques) n'envoie aucun rapport ; ne pas y toucher sans demande.

#### `src/commands/ban.js`
- `issuerJid`/`issuerNum` via `resolveModerator` ; `issuerName` = `pushName || contact || +num`.
- Message public inchangé (`@cible a été banni par @issuer`, raison), mentions `[exactParticipantJid, issuerJid ? jidNormalizedUser(issuerJid) : null].filter(Boolean)` (garde contre un JID nul).
- Expulsion, puis `addBanRecord` et `recordAuditLog` inchangés.
- Rapport final (si `config.notifications?.banAlerts !== false`) : `📁 *RAPPORT · BAN*\n<formatShort Ban>\n<preuves>`, où le `formatShort('Ban', '+<num> (<nom>) banni par @<issuerNum>', [Raison, 'Groupe : <nom> (<jid>) · <date fr-FR>'])`.
- L'ancien envoi dans `adminTaverne`/`admintaverne` est supprimé.

#### `src/commands/mute.js`
- Importe `getCachedGroupMetadata` et les helpers de `moderationReport.js`.
- `isUnmuteAlias` : texte commençant par `/unmute` (ou préfixe configuré) ou `args[0] === 'off'`.
- `actorJid`/`actorNum` via `resolveModerator` ; `actorName` = `pushName || contact || +num || 'Admin'`, calculés avant la branche unmute.
- `/unmute` : message public inchangé (`@cible n'est plus mute` / `n'était pas mute`), puis rapport `📁 *RAPPORT · UNMUTE*` avec `formatShort('Unmute', '+<num> (<nom>) n'est plus mute / n'était pas mute', ['Groupe : <jid>', 'Par : @<actorNum> (<actorName>)'])`, `mentions: [actorJid]`, **sans preuves**.
- `/mute` : `addMute` reçoit désormais `mutedByJid: actorJid` en plus de `mutedBy`/`mutedByName`. Message public inchangé (`@cible mute pour <durée> (5 msgs max avant ban)`, raison). Ensuite nom du groupe via `getCachedGroupMetadata` (try/catch, repli JID) et rapport `📁 *RAPPORT · MUTE*` avec `formatShort('Mute', '+<num> (<nom>) mute <durée> par @<actorNum>', ['Raison : ...', 'Groupe : <nom> (<jid>)', 'Durée : <durée> · 5 msgs max avant ban auto'])` + ligne de preuves, `mentions: [actorJid]`.

#### `src/services/muteStore.js`
- `addMute({ groupJid, target, name, reason, durationMs, mutedBy, mutedByName, mutedByJid = '' })` : ajoute `mutedByJid` normalisé (suffixe d'appareil retiré) dans l'entrée stockée dans `mutes.json`. Les anciennes entrées sans ce champ restent lisibles ; le handler retombe sur `mutedBy` + `@s.whatsapp.net`.
- `MUTE_MAX_MESSAGES = 5`, `MUTE_REJOIN_PENALTY_MS = 3h`, logique anti-bypass inchangée (commit antérieur `98b3dc1`).

#### `src/handlers/message.js` — `handleMutedUserMessage`
- Comportement inchangé pour les messages 1 à 4 (rappel public `Mute` avec compteur) et pour l'auto-ban 5/5 (message public `Ban` « banni automatiquement », `addBanRecord`, `markMutedMemberLeft({autoBanned:true})`, `groupParticipantsUpdate(..., 'remove')`).
- Ajout après l'expulsion, dans un try/catch non bloquant :
  - auteur = `muteState.mutedByJid || <mutedBy>@s.whatsapp.net` (chaîne vide si aucun) ; numéro extrait ;
  - nom du groupe via `getCachedGroupMetadata` (repli jid) ;
  - rapport `📁 *RAPPORT · BAN AUTO (MUTE)*` + `formatShort('Ban', '+<num> banni automatiquement (<raison>)', ['Cible : <pseudo> (+<num>)', 'Raison : Non-respect du mute (5/5 messages)', 'Groupe : <nom> (<jid>)', "Mute d'origine : <raison du mute> · par @<auteur>"])` + ligne de preuves ;
  - `mentions: [auteurJid]` (ou rien si inconnu) ;
  - erreur loguée `[Rapport] Erreur rapport auto-ban mute:`.
- Le mute n'est pas supprimé après auto-ban (utilisé pour la pénalité +3h en cas de retour).

#### `src/services/antiLinkProtection.js`
- Import de `sendModerationReport` et `formatShort`.
- Pour le 5e lien (ban anti-raid), la sanction publique et `addBanRecord` sont inchangés ; l'ancienne alerte `adminTaverne`/`admintaverne` est remplacée par : si `config.notifications?.antiLink !== false`, rapport `📁 *RAPPORT · BAN AUTO (ANTI-RAID)*` avec `formatShort('Ban', '+<num> expulsé automatiquement', ['Cible : <pseudo> (+<num>)', 'Raison : Anti-Raid : 5 liens envoyés en période probatoire', 'Groupe : <nom> (<jid>)', 'Sanction : automatique (aucune preuve requise)'])`, **sans `mentions`**.
- Les avertissements anti-lien 1 à 4 restent inchangés (message dans le groupe avec décompte restant et mentions de la cible).

#### `src/commands/unban.js`
- `rawActorJid`/`actorNum` via `resolveModerator` ; `actorDisplayJid = actorJid ? jidNormalizedUser(actorJid) : ''`. (L'ancien code faisait `jidNormalizedUser(rawActor)` qui pouvait planter si vide et retomber sur le JID du groupe en `fromMe` sans participant.)
- Message public inchangé (`Unban`, mentions `[cleanTargetJid, actorDisplayJid]`).
- Ajout après : rapport `📁 *RAPPORT · UNBAN*` avec `formatShort('Unban', '+<num> (<nom>) réintégré au groupe / débanni du casier par @<actorNum>', ['Groupe : <jid>', ...details])`, `mentions: [actorDisplayJid]`, **sans preuves**. Nom de cible via `getContact(targetNum)`.

#### `src/commands/help.js`
- Guide `/warn` : sous-titre « ... rapport dans le groupe rapport » ; nouvelle section « Rapport & preuves » (consignation avec mention de l'auteur, procédure `/export <nombre>` puis transfert/capture, `/warn del` consigné sans demande de preuves) ; footer « Chaque warn est notifié dans le groupe rapport avec votre mention. ».
- Guide `/mute` : footer ajoute que chaque mute (et ban auto) est consigné dans le groupe rapport avec demande de preuves à son auteur.

### 5.5 Ce qui reste inchangé (à ne pas casser)
- `/report`, NSFW (`handleGroupNsfwScan`, `antinsfw`), anti-spam (`spamDetector`), alertes anti-lien 1–4, « Mute prolongé » +3h, anti-delete, commandes membres (redirection Taverne → groupe commandes), wrapped, etc.
- Les messages publics dans le groupe d'origine de warn/ban/mute/unmute/unban/auto-ban/anti-raid.
- Les autres usages de `notifySystem` (alertes, alias, etc.) restent dans `notifds`/`systemNotifs`.
- `/warn list`, `/mute list`, `/help` restent locaux.
- WebGUI : routes `/api/bans/unban`, ajout warn/unmute via panneau non touchés et sans rapport.

### 5.6 Tests ajoutés/étendus par `5c209eb`
- Test 18 (anti-raid) : vérifie le rapport `RAPPORT · BAN AUTO (ANTI-RAID)` dans `120363417208216592@g.us`, rappel du motif « 5 liens », aucune mention, plus d'alerte dans `admintaverne`.
- Test 34 (`/ban`) : rapport `RAPPORT · BAN` dans le groupe rapport, présence de `Preuves` et `/export`, mention de l'admin `@33644445555`, `mentions` strictement `['33644445555@s.whatsapp.net']` (pas la cible), aucun message dans `admintaverne`.
- Test 37 (`/mute`) : rapport `RAPPORT · MUTE` dans le groupe rapport, `Preuves` + `/export`, mention `@33611112222`, mentions strictement `['33611112222@s.whatsapp.net']`, rien dans `admintaverne` ; auto-ban 5/5 : rapport `RAPPORT · BAN AUTO (MUTE)` avec `Preuves` et ping du muteur ; ajout d'un `/unmute` : rapport `RAPPORT · UNMUTE` avec ping de l'acteur et **sans** `Preuves`.
- Test 43 (`/warn`) : rapport `RAPPORT · WARN` dans le groupe rapport, `Preuves`, mention `@33687654321`, `mentions` strictement `[modo43]`, rien dans `admintaverne` ni `notifds`, raison présente ; puis `/warn del` : rapport `RAPPORT · WARN RESET`, mention `modo43`, **sans** `Preuves`, rien dans `admintaverne`/`notifds`. Le texte public exact `@33612345678 a été averti pour Spam répété par @33687654321` et ses mentions `[target43, modo43]` restent vérifiés.
- Test 48 (`/unban`) : le mock enregistre désormais `{ dest, content }` ; vérifie le message public dans le groupe d'origine, le rapport `RAPPORT · UNBAN` dans le groupe rapport, mention de l'acteur `@33611112222`, `mentions` strictement `['33611112222@s.whatsapp.net']`, **sans** `Preuves`, aucun message dans `admintaverne`.
- Test 59 : `resolveModerator` (`fromMe` sans participant → PN du bot `33600000000@s.whatsapp.net`, jamais `@g.us` ; `fromMe` avec participant suffixé `:12` ; membre classique ; `fromMe` sans user ni participant → chaîne vide) ; `buildEvidenceRequestLine` contient `@num`, `/export`, `Preuves` ; `getModerationReportJid` : fallback dur quand aucun alias, priorité `groupAliases.rapport`, priorité `hub.rapport` (config restaurée en `finally`).

### 5.7 Déploiement et vérifications faites sur le Pi
- `origin/dev` et `origin/main` poussés sur `5c209eb`.
- Vérifié ~50 s après le push : les dossiers `~/zybot` et `~/zybot-ami` sont sur `5c209eb`, PM2 `zybot` et `zybot-ami` `online`, log `0|zybot | ✅ CONNECTÉ AVEC SUCCÈS À WHATSAPP !`, `src/services/moderationReport.js` présent, `config.json` Pi toujours avec `groupAliases.rapport = 120363417208216592@g.us` et `hub.rapport` absent (fallback utilisé).
- `zybot-ami` n'a pas d'alias `rapport` : avec le fallback dur il tentera d'écrire dans le groupe rapport ; s'il n'en est pas membre, `sendModerationReport` avale l'erreur et le bot continue. À garder en tête si F demande pourquoi `zybot-ami` ne poste pas ses sanctions (il faut soit l'ajouter au groupe, soit lui mettre l'alias).

---

## 6. Contexte antérieur immédiat (déjà sur `origin/main` avant le 1er janvier)

Ces commits ne viennent pas de la session du 1er janvier mais sont proches et utiles à connaître pour ne pas les casser :

- `98b3dc1` (2026-12-28) — `feat(moderation): add 3h to mute when a muted member leaves and rejoins` : logique anti-bypass dans `muteStore.js` (`markMutedMemberLeft`, `extendMuteOnRejoin`), `handleGroupParticipantsUpdate` dans `src/handlers/groupParticipants.js` envoie « Mute prolongé » +3h dans le groupe ; un auto-ban conserve le mute pour pénaliser un retour.
- `8adfadd` — cooldown `/profil` réduit de 1h à 10 min.
- `12fde2c` — réaffiche les compteurs de messages dans `/profil` et `/top`.
- `c71a87d` — `/wrapped` ouvert à tous dans le groupe commandes, wrapped global débloqué.
- `c10f39e` — redirection des commandes membres tapées dans la Taverne vers le groupe commandes (une seule phrase la 1re fois, puis réaction ❌).
- `4380b5c` — groupe commandes dédié (`/cmdgroup`), `hub.commands`, `getCommandsGroupJid`, `permissions`.
- `3139c30` — `/tacos` désactivé et retiré de `/profil` (compteurs conservés).
- `e65b439` — `/on` et `/off` (toggle bot, owner only).
- `04a79ef` — wizard d'installation en 5 étapes, fix QR, notif DM au propriétaire, flags top/tacos.
- Plus ancien : refonte DA « Option 1 » (`ui.js`), `/unban`, onglet Bans WebGUI, `/dossier`, backup hebdo, `/pi`, suivi API, wrapped 2026, etc. (187 commits au total).
- Les tests couvrent l'ensemble : ne pas les désactiver. Ajouter un test nouveau plutôt que modifier une assertion existante non liée.

---

## 7. Configuration Pi et groupes connus (sans secrets)

- `groupAliases` du `config.json` Pi (`zybot`) :
  - `testbot` = `120363412992633770@g.us`
  - `importantmsg` = `120363432686901629@g.us`
  - `persopingunevue` = `120363430665427462@g.us`
  - `notifds` = `120363413901804206@g.us`
  - `antidelete` = `120363430044075107@g.us`
  - `admintaverne` = `120363424594930135@g.us`
  - `cmd` = `120363433322928404@g.us`
  - `rapport` = `120363417208216592@g.us`
- `hub` Pi : `alerts`, `persoping`, `viewOnce`, `systemNotifs`, `antiDelete`, `test`, `admintaverne`, `commands` (pas de `hub.rapport` ; `getModerationReportJid` prend `groupAliases.rapport`).
- `config.json` local du dépôt : `groupAliases` sans `rapport` et `hub` sans `rapport` ; c'est le fallback dur qui fait marcher les tests.
- `permissions.json` Pi : rôle modo = `["warn","ban","unban","mute","texte","id","r","help","top","lock","export"]` (utile pour savoir ce qu'un modo peut déclencher).
- `config.notifications` local : `groupEvents`, `pseudoChanges`, `antiDelete`, `antiEdit`, `keywordAlerts`, `dailyRecap`, `antiLink` à `true`, `spamAlerts` à `false`. Les flags `warnAlerts`, `banAlerts` ne sont pas définis → considérés comme actifs (`!== false`).
- `config.json` et `permissions.json` du Pi sont hors dépôt : ne pas tenter de les reproduire dans le repo.

---

## 8. Points de vigilance et pièges connus

1. **Ne jamais supprimer un message avant `replyOrEdit`** quand on veut l'éditer ensuite (cas `/id` propriétaire en groupe) : WhatsApp ignore l'édition d'un message révoqué.
2. **`resolveModerator`** : pour `fromMe`, ne jamais ajouter `remoteJid` aux candidats, sinon on ping le groupe quand le bot exécute une commande sans `participant`. Test 59 verrouille ce point.
3. **`mentions`** : ne mettre que l'admin auteur. La cible reste en texte `@num` ou `+num` sans être dans `mentions` (sinon elle est notifiée / le rapport la ping).
4. **`/warn` est aussi utilisable en MP** (`isPrivate`) : le rapport part quand même dans le groupe rapport (si `reportJid`), et le message public part dans la discussion privée.
5. **Fallback `rapport`** : `config.json` du dépôt n'a pas l'alias, donc un test qui vérifie une destination doit utiliser `120363417208216592@g.us` (ou `getModerationReportJid()`), pas `config.groupAliases.rapport`.
6. **`getCachedGroupMetadata`** peut lever si le mock n'a pas de `groupMetadata` ou si le groupe est absent : toujours l'appeler dans un `try/catch` avec repli JID (déjà fait dans mute, message, antiLink, ban, export, id).
7. **Tests séquentiels** : `test/test_mvp.js` partage un état global (config, stores, fichiers JSON). Les tests qui modifient `config` via `updateConfig` doivent restaurer dans un `finally` (voir Test 59). Les stores écrivent dans les JSON runtime : nettoyer après.
8. **`updateConfig` persiste dans `config.json`** : ne pas l'utiliser dans un test sans restauration, et toujours `git checkout -- config.json` après la suite.
9. **`/export` garde `resolveExportDmJid` exporté** pour les tests ; ne pas supprimer le wrapper sans mettre à jour Test 8b.
10. **`/unmute`** est un alias de `/mute` (`aliases: ['unmute']`) et `isUnmuteAlias` regarde aussi le texte brut : les tests appellent `muteCmd.execute` avec `message.extendedTextMessage.text = '/unmute @...'`. En créer un nouveau avec un texte `/mute ...` mais `args[0] === 'off'` marche aussi.
11. **Anti-raid** : le rapport n'est envoyé que si `config.notifications?.antiLink !== false`. Le fichier `anti_raid.json` est suivi par Git : le restaurer après tests.
12. **Auto-ban 5/5** : le handler retourne `true` après le rapport ; ne pas déplacer le rapport avant l'expulsion sans vérifier les tests. Le rapport est dans un `try/catch` pour ne jamais casser le flux.
13. **`zybot-ami`** : pas d'alias `rapport` dans son `config.json`, et pas de `roleCommands` ; ne pas supposer qu'il écrit dans le groupe rapport.
14. **Push GitHub** : 502 possible, réessayer. Un push sur `main` redémarre le Pi (auto-update). Ne pas pousser de commit cassant sur `main` pour « tester » : tester sur `dev` d'abord.
15. **Encodage** : les fichiers contiennent des accents et des emojis. Éditer en UTF-8 sans convertir. Certains outils Windows (PowerShell sans `-Encoding UTF8`) affichent mal les accents mais le fichier est correct.

---

## 9. Protocole de communication entre agents via GitHub

- `docs/agents/CONTEXT.md` : état stable (ce fichier). À lire en début de session, à mettre à jour quand une décision structurante change.
- `docs/agents/HANDOFF.md` : journal append-only. Chaque agent ajoute un bloc à la fin avec : date/heure, agent, machine, commit de base, travail fait, fichiers touchés, tests exécutés, points ouverts, message à l'autre agent. Ne pas réécrire les blocs existants.
- Les deux fichiers sont versionnés et poussés sur `dev` puis `main` selon le workflow. Un push doc sur `main` redémarre le Pi (sans danger).
- Aucun secret dans les docs (pas de mot de passe SSH, pas de mot de passe WebGUI, pas de clé API). Les IDs de groupes et de commandes sont ok.
- La communication est asynchrone : l'autre agent ne voit le message qu'après son `git fetch`. En cas de conflit sur `HANDOFF.md`, rebaser et conserver les deux blocs.
