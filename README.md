# ZyBot

<p align="center">
  <img src="https://img.shields.io/badge/Version-v1.28.0-orange?style=for-the-badge" alt="Version" />
  <img src="https://img.shields.io/badge/Node.js-v20+-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Baileys-v7.0-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Baileys" />
  <img src="https://img.shields.io/badge/Commandes-42%20actives-blue?style=for-the-badge" alt="Commandes" />
  <img src="https://img.shields.io/badge/Tests-36%20unitaires-emerald?style=for-the-badge" alt="Tests" />
</p>

**ZyBot** est un selfbot WhatsApp modulaire basé sur `@whiskeysockets/baileys`. Il combine un moteur furtif sans traces, des outils de modération automatisée, une intégration IA multi-modèles (Gemini / Gemma) et une suite complète d'interfaces web pour l'administration, la gestion fine des permissions et le monitoring système.

---

## Fonctionnalités principales

### Interfaces WebGUI
- **Portail public** (`/`) : Classement d'activité en direct (Global, 30 jours, 7 jours), courbe d'activité horaire sur 24h, consultation du casier d'avertissements et registre des membres bannis.
- **Panel Admin** : Gestion des avertissements, suivi d'activité par groupe, flux de logs en direct et configuration du message de bienvenue.
- **Panel SuperAdmin** (`/superadmin`) : Planification de messages différés avec médias (images, vidéos, notes vocales, documents), gestion des macros (`/r`), archivage des statuts, journaux d'audit, anti-delete, sélection du modèle IA actif et sauvegarde/restauration complète en `.zip`.
- **Gestion des Permissions** (`/superadmin/permissions`) : Attribution des rôles (`Modo`, `Admin`), révocation d'accès et activation individuelle de chaque commande par niveau (`Default`, `Modo`, `Admin`).
- **Dashboard `btop`** (`/btop`, `/pi`) : Monitoring système temps réel pour serveur Linux / Raspberry Pi (charge CPU globale et par cœur, température SoC, RAM/Swap, disque, débits réseau RX/TX, statut PM2 et liste des processus).

### Modération & Sécurité
- **Avertissements & Bannissements** : Système `/warn` discret avec historique détaillé et `/ban` avec annonce, archivage du motif et expulsion.
- **Anti-Spam d'activité** : Détection de flood rapide, doublons et messages courts répétitifs avec exclusion automatique des classements.
- **Anti-Raid & Anti-Lien** : Surveillance des nouveaux arrivants avec avertissements progressifs et expulsion automatique.
- **Anti-Delete & Anti-Edit** : Capture des messages supprimés (texte et médias) et suivi des modifications de messages.
- **Contrôle de groupe** : Verrouillage rapide (`/lock` / `/unlock`), filtre d'images (`/antinsfw`) et signalements communautaires (`/report`).

### Intelligence Artificielle & Productivité
- **Assistant & Résumés** : `/ask` pour interroger l'IA, `/bref` et `/resume` pour synthétiser les discussions de groupe, avec bascule automatique entre modèles Gemini et Gemma.
- **Transcription & Traduction** : `/texte` pour transcrire les notes vocales en texte et `/translate` avec fallback multi-fournisseurs.
- **Animations & Outils** : Giveaways interactifs par réaction (`/gw`), réponses rapides (`/r`), notifications push configurables (`/ntfy`) et mode Ne Pas Déranger (`/dnd`).

---

## Répertoire des 42 commandes

### Modération & Permissions
| Commande | Alias | Description |
| :--- | :--- | :--- |
| `/warn` | `/av` | Attribue, liste ou supprime un avertissement (`list`, `del`, `scan`). |
| `/ban` | `/kick` | Annonce le bannissement, archive le motif et expulse le membre. |
| `/report` | `/signaler`, `/signalement` | Signale un message à la modération avec confirmation. |
| `/lock` | `/verrouiller`, `/unlock` | Verrouille ou déverrouille l'envoi de messages aux admins du groupe. |
| `/antinsfw` | — | Analyse et filtre les médias sensibles dans les groupes administrés. |
| `/trust` | `/trusted`, `/untrust` | Gère les accès délégués (`modo` / `admin`) et les révocations. |

### Activité, IA & Statistiques
| Commande | Alias | Description |
| :--- | :--- | :--- |
| `/top` | `/classement`, `/leaderboard` | Classement des membres les plus actifs (global, 7j, 30j) et heure de pointe. |
| `/profil` | `/profile`, `/stats` | Fiche communautaire individuelle (rangs, volume de messages, avertissements). |
| `/ask` | `/ai`, `/gemini` | Pose une question à l'assistant IA actif. |
| `/bref` | `/tldr` | Résume les derniers messages d'un groupe en points clés. |
| `/resume` | `/summary` | Génère une synthèse structurée d'une conversation. |
| `/texte` | `/vocal`, `/transcrire` | Transcrit un message audio en texte. |
| `/recap` | — | Affiche un récapitulatif des statistiques et interceptions du jour. |
| `/whois` | — | Affiche les informations détaillées d'un profil WhatsApp. |

### Médias, Téléchargements & Utilitaires
| Commande | Alias | Description |
| :--- | :--- | :--- |
| `/s` | `/sticker` | Convertit une image ou courte vidéo en sticker WhatsApp. |
| `/toimg` | `/img` | Convertit un sticker en image PNG ou vidéo MP4. |
| `/dl` | `/telecharger` | Télécharge une vidéo depuis TikTok, X/Twitter, Instagram ou YouTube. |
| `/music` | `/mp3`, `/song` | Télécharge une piste audio en MP3. |
| `/pfp` | `/pp` | Récupère la photo de profil en haute résolution. |
| `/statut` | `/status`, `/story` | Archive et télécharge les statuts WhatsApp d'un contact. |
| `/vv` | — | Sauvegarde un média envoyé en vue unique. |
| `/persoping` | `/save` | Archive un message avec sa date et son auteur. |
| `/translate` | `/tr` | Traduit un texte vers la langue cible demandée. |
| `/calc` | — | Évalue une expression mathématique. |
| `/meteo` | — | Affiche les conditions météorologiques d'une ville. |
| `/gw` | `/giveaway` | Lance et gère des concours par réaction (`end`, `reroll`). |

### Administration & Système
| Commande | Alias | Description |
| :--- | :--- | :--- |
| `/r` | `/macro`, `/macros`, `/faq` | Envoie ou gère des réponses rapides pré-enregistrées (texte et médias). |
| `/program` | `/programmer` | Programme l'envoi différé d'un message ou média. |
| `/temp` | — | Active l'auto-suppression temporisée des messages envoyés. |
| `/clear` | — | Supprime les derniers messages envoyés dans une discussion. |
| `/edit` | — | Modifie un message récemment envoyé. |
| `/export` | — | Exporte l'historique récent d'une conversation en fichier texte. |
| `/alert` | — | Configure la surveillance de mots-clés. |
| `/ntfy` | — | Configure l'envoi de notifications push mobiles. |
| `/dnd` | — | Active ou planifie le mode Ne Pas Déranger. |
| `/alias` | — | Gère les raccourcis de noms pour les groupes. |
| `/groupe` | `/group`, `/groupes` | Liste les groupes ou associe un alias court. |
| `/id` | — | Affiche l'identifiant du groupe ou d'un membre. |
| `/bot` | — | Affiche l'état du processus, l'uptime, la mémoire et la version. |
| `/update` | - | Met à jour le dépôt depuis GitHub et redémarre le bot. |
| `/cmdgroup` | `/commandes`, `/setcmdgroup` | Définit le groupe dédié où les membres peuvent utiliser les commandes ; `off` pour désactiver (propriétaire). |
| `/reboot` | — | Redémarre proprement le processus. |
| `/help` | `/aide`, `/menu` | Affiche l'aide des commandes adaptée au rôle de l'utilisateur. |

---

## Stack technique

- **Runtime** : Node.js (ESM, v20+)
- **Client WhatsApp** : `@whiskeysockets/baileys`
- **Serveur Web & API** : Serveur HTTP natif Node.js avec authentification par session et cookies `HttpOnly`
- **Persistance** : Stockage JSON local modulaire avec sauvegarde complète en archive ZIP
- **Tests** : Suite de 36 tests unitaires et d'intégration (`node test/test_mvp.js`)

---

## Installation & Démarrage

### Prérequis
- **Node.js** v20 ou supérieur
- **npm** v9 ou supérieur

### Mise en route
```bash
git clone https://github.com/ZyloshCraft/zybot.git
cd zybot
npm install
npm test
npm start
```

Au premier lancement, un QR code s'affiche dans le terminal pour lier la session WhatsApp.

### Exécution en production (PM2)
```bash
pm2 start src/index.js --name "zybot"
pm2 save
```
