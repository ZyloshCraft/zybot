# Installer ZyBot sur son propre compte WhatsApp

Ce guide explique pas à pas comment installer et lancer **ZyBot** sur ton ordinateur (Windows, Mac, Linux) ou sur un Raspberry Pi, sans avoir besoin de connaissances techniques avancées.

---

## 1. Installer les outils nécessaires (une seule fois)

1. **Node.js (version 18 ou plus)**  
   Télécharge et installe la version **LTS** depuis [nodejs.org](https://nodejs.org/).  
   *(Sous Windows/Mac, clique simplement sur Suivant → Installer).*

2. **Git**  
   Télécharge et installe Git depuis [git-scm.com](https://git-scm.com/) (souvent déjà installé sur Mac/Linux).

3. **FFmpeg (optionnel)**  
   Sert uniquement pour les stickers animés (`/s` sur une vidéo) et la vidéo récap (`/wrapped global`). Le bot fonctionne très bien sans.

---

## 2. Télécharger ZyBot

Ouvre ton terminal (ou **PowerShell** / **Invite de commandes** sous Windows) et tape ces 3 commandes l'une après l'autre :

```bash
git clone https://github.com/ZyloshCraft/zybot.git
cd zybot
npm install
```

---

## 3. Lancer l'assistant de configuration guidé

Lance le setup interactif :

```bash
npm run setup
```

L'assistant va te poser quelques questions simples :
1. **Mots de passe du Panel Web** : appuie sur `Entrée` pour qu'il génère des mots de passe sécurisés automatiquement, ou tape les tiens.
2. **Clés API gratuites (optionnel)** :
   - **Groq** (`GROQ_API_KEY`) pour transcrire les messages vocaux en texte (`/texte`, `/bref`) → crée une clé gratuite sur [console.groq.com/keys](https://console.groq.com/keys).
   - **Gemini** (`GEMINI_API_KEY`) pour l'IA (`/ask`, `/translate`, `/resume`) → crée une clé gratuite sur [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
   *(Tu peux appuyer sur `Entrée` pour passer et les ajouter plus tard).*
3. **Groupes WhatsApp (optionnel)** : laisse vide au premier démarrage, tu pourras configurer tes groupes ensuite.

À la fin, tape `O` (ou `Entrée`) pour démarrer le bot !

---

## 4. Connecter ton compte WhatsApp (QR Code)

Quand le bot démarre :
1. Ouvre **WhatsApp** sur ton téléphone.
2. Va dans **Réglages** (iPhone) ou **⋮** (Android) → **Appareils connectés** → **Connecter un appareil**.
3. Scanne le QR code affiché dans le terminal.
   - *Astuce : si le QR code du terminal est coupé ou illisible, ouvre `http://localhost:3050/qr` dans ton navigateur pour le scanner en image nette.*

Une fois connecté, envoie `/help` dans une discussion WhatsApp (par exemple dans ton propre chat *"Vous"*) pour vérifier que le bot répond !

---

## 5. Configurer tes propres groupes (optionnel)

Si tu veux activer la modération, les alertes Anti-Delete, ou les stats sur un groupe précis :
1. Envoie `/id` dans ton groupe WhatsApp pour obtenir son identifiant (ex: `120363xxxxxxx@g.us`).
2. Ouvre le Panel SuperAdmin dans ton navigateur : `http://localhost:3050/superadmin` (avec ton mot de passe SuperAdmin).
3. Renseigne tes groupes et active uniquement les alertes que tu souhaites.

---

## 6. Garder le bot allumé 24h/24 (optionnel, ex: Raspberry Pi / VPS)

Si tu veux que le bot reste allumé même quand tu fermes le terminal :

```bash
npm install -g pm2
pm2 start src/index.js --name zybot
pm2 save
```

Commandes utiles :
- Voir les logs : `pm2 logs zybot`
- Redémarrer : `pm2 restart zybot`
- Mettre à jour : envoie `/update` directement sur WhatsApp (ou `git pull && pm2 restart zybot`).
