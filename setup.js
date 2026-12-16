import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync, spawn } from 'node:child_process';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.resolve(__dirname, 'config.json');
const ENV_PATH = path.resolve(__dirname, '.env');
const AUTH_DIR = path.resolve(__dirname, 'auth_info');

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  orange: '\x1b[33m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  red: '\x1b[31m'
};

function hasBinary(cmd) {
  try {
    execSync(`which ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch {
    try {
      execSync(`where ${cmd}`, { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  }
}

function randomPassword(len = 12) {
  return crypto.randomBytes(len).toString('base64url').slice(0, len);
}

function readExistingEnv() {
  const map = {};
  if (!fs.existsSync(ENV_PATH)) return map;
  const raw = fs.readFileSync(ENV_PATH, 'utf-8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (k) map[k] = v;
  }
  return map;
}

function writeEnv(envMap) {
  const lines = Object.entries(envMap)
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    .map(([k, v]) => `${k}=${v}`);
  fs.writeFileSync(ENV_PATH, lines.join('\n') + '\n', 'utf-8');
}

async function main() {
  const rl = readline.createInterface({ input, output });

  console.clear();
  console.log(`${C.orange}${C.bold}======================================================${C.reset}`);
  console.log(`${C.orange}${C.bold}   ZyBot — Assistant d'installation guidée (Setup)    ${C.reset}`);
  console.log(`${C.orange}${C.bold}======================================================${C.reset}\n`);
  console.log('Bienvenue ! Cet assistant va configurer ZyBot sur ton compte WhatsApp');
  console.log('en quelques questions simples (aucune compétence technique requise).\n');

  // 1. Vérification des prérequis
  console.log(`${C.cyan}${C.bold}[1/5] Vérification de ton ordinateur / serveur${C.reset}`);
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 18) {
    console.log(`${C.red}✖ Node.js v${process.versions.node} détecté. Il faut Node.js 18 ou plus récent.${C.reset}`);
    console.log('  Télécharge la dernière version LTS sur https://nodejs.org puis relance npm run setup.');
    rl.close();
    process.exit(1);
  }
  console.log(`${C.green}✔ Node.js v${process.versions.node}${C.reset}`);

  const hasFfmpeg = hasBinary('ffmpeg');
  console.log(
    hasFfmpeg
      ? `${C.green}✔ FFmpeg détecté (stickers animés /s et vidéo Wrapped activés)${C.reset}`
      : `${C.orange}! FFmpeg non détecté (optionnel : le bot marche sans, seuls les stickers vidéo seront désactivés)${C.reset}`
  );
  console.log('');

  // 2. Compte WhatsApp existant ou nouveau
  const hasAuth = fs.existsSync(AUTH_DIR) && fs.readdirSync(AUTH_DIR).length > 0;
  if (hasAuth) {
    console.log(`${C.orange}Une session WhatsApp est déjà enregistrée dans auth_info/.${C.reset}`);
    const resetAuth = (await rl.question('Veux-tu la supprimer pour connecter un NOUVEAU compte WhatsApp ? (o/N) : ')).trim().toLowerCase();
    if (resetAuth === 'o' || resetAuth === 'oui' || resetAuth === 'y') {
      fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      console.log(`${C.green}✔ Ancienne session supprimée. Un nouveau QR code s'affichera au démarrage.${C.reset}`);
    }
    console.log('');
  }

  // 3. Mots de passe du Panel Web
  console.log(`${C.cyan}${C.bold}[2/5] Mots de passe du Panel Web (http://localhost:3050)${C.reset}`);
  console.log(`${C.dim}Le Panel Web te permet de gérer le bot depuis ton navigateur (QR code, warns, logs...).${C.reset}`);
  const envMap = readExistingEnv();

  const defaultAdminPwd = envMap.WEB_ADMIN_PASSWORD || randomPassword(10);
  const adminPwdInput = (await rl.question(`Mot de passe Admin [Entrée = ${defaultAdminPwd}] : `)).trim();
  const adminPwd = adminPwdInput || defaultAdminPwd;

  const defaultSuperPwd = envMap.WEB_SUPERADMIN_PASSWORD || randomPassword(12);
  const superPwdInput = (await rl.question(`Mot de passe SuperAdmin [Entrée = ${defaultSuperPwd}] : `)).trim();
  const superPwd = superPwdInput || defaultSuperPwd;
  console.log('');

  // 4. Clés API IA (Optionnel)
  console.log(`${C.cyan}${C.bold}[3/5] Clés API IA gratuites (Optionnel — Entrée pour passer)${C.reset}`);
  console.log(`${C.dim}• Groq (gratuit) : sert à transcrire les vocaux en texte (/texte, /bref).${C.reset}`);
  console.log(`${C.dim}  Créer une clé : https://console.groq.com/keys${C.reset}`);
  const groqInput = (await rl.question('Clé API Groq (gsk_...) [Entrée pour ignorer] : ')).trim();
  if (groqInput) envMap.GROQ_API_KEY = groqInput;

  console.log(`${C.dim}• Gemini (gratuit) : sert pour /ask, /translate et /resume.${C.reset}`);
  console.log(`${C.dim}  Créer une clé : https://aistudio.google.com/apikey${C.reset}`);
  const geminiInput = (await rl.question('Clé API Gemini (AIza...) [Entrée pour ignorer] : ')).trim();
  if (geminiInput) envMap.GEMINI_API_KEY = geminiInput;
  console.log('');

  // 5. Port Web & Groupes
  console.log(`${C.cyan}${C.bold}[4/5] Configuration de base${C.reset}`);
  let cfg = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
    }
  } catch {}

  const currentPort = cfg.web?.port || 3050;
  const portInput = (await rl.question(`Port du site Web [${currentPort}] : `)).trim();
  const port = Number(portInput) > 0 ? Number(portInput) : currentPort;

  const prefixInput = (await rl.question(`Préfixe des commandes [${cfg.prefix || '/'}] : `)).trim();
  const prefix = prefixInput || cfg.prefix || '/';

  console.log(`${C.dim}Si tu installes le bot sur un nouveau compte, laisse vide ci-dessous : tu pourras${C.reset}`);
  console.log(`${C.dim}trouver l'ID de tes groupes plus tard en tapant ${prefix}id dans ton groupe WhatsApp.${C.reset}`);
  const mainGroupInput = (await rl.question('ID de ton groupe principal (optionnel, ex: 120363xxx@g.us) : ')).trim();
  const alertGroupInput = (await rl.question('ID de ton groupe admin/alertes (optionnel, ex: 120363xxx@g.us) : ')).trim();
  console.log('');

  // 6. Sauvegarde .env & config.json
  console.log(`${C.cyan}${C.bold}[5/5] Sauvegarde de la configuration${C.reset}`);
  envMap.WEB_ADMIN_PASSWORD = adminPwd;
  envMap.WEB_SUPERADMIN_PASSWORD = superPwd;
  writeEnv(envMap);

  const nextConfig = {
    ...cfg,
    prefix,
    stealthMode: cfg.stealthMode !== undefined ? cfg.stealthMode : true,
    web: {
      ...(cfg.web || {}),
      enabled: true,
      port,
      password: ''
    },
    speech: {
      ...(cfg.speech || {}),
      groqApiKey: '',
      geminiApiKey: ''
    }
  };

  if (mainGroupInput || alertGroupInput) {
    nextConfig.hub = {
      ...(cfg.hub || {}),
      ...(mainGroupInput ? { taverne: mainGroupInput } : {}),
      ...(alertGroupInput ? { admintaverne: alertGroupInput, adminTaverne: alertGroupInput } : {})
    };
    nextConfig.groupAliases = {
      ...(cfg.groupAliases || {}),
      ...(mainGroupInput ? { taverne: mainGroupInput } : {}),
      ...(alertGroupInput ? { admintaverne: alertGroupInput } : {})
    };
  } else {
    // Pour un nouveau compte sans groupe d'alertes configuré, désactiver les notifications de groupe par défaut
    nextConfig.hub = { taverne: '', admintaverne: '', adminTaverne: '' };
    nextConfig.groupAliases = {};
    nextConfig.notifications = {
      groupEvents: false,
      pseudoChanges: false,
      antiDelete: false,
      antiEdit: false,
      keywordAlerts: false,
      dailyRecap: false,
      antiLink: false,
      spamAlerts: false
    };
  }

  fs.writeFileSync(CONFIG_PATH, JSON.stringify(nextConfig, null, 2) + '\n', 'utf-8');

  console.log(`${C.green}✔ Fichier .env enregistré (secrets protégés, ignoré par Git)${C.reset}`);
  console.log(`${C.green}✔ Fichier config.json enregistré${C.reset}\n`);

  console.log(`${C.bold}Résumé de tes accès :${C.reset}`);
  console.log(`  • Panel Web     : ${C.cyan}http://localhost:${port}${C.reset}`);
  console.log(`  • Page QR Code  : ${C.cyan}http://localhost:${port}/qr${C.reset}`);
  console.log(`  • SuperAdmin    : ${C.cyan}http://localhost:${port}/superadmin${C.reset}`);
  console.log(`  • Mot de passe Admin      : ${C.orange}${adminPwd}${C.reset}`);
  console.log(`  • Mot de passe SuperAdmin : ${C.orange}${superPwd}${C.reset}\n`);

  console.log(`${C.bold}Comment connecter ton WhatsApp :${C.reset}`);
  console.log('  1. Ouvre WhatsApp sur ton téléphone');
  console.log('  2. Va dans Réglages (ou ⋮) → Appareils connectés → Connecter un appareil');
  console.log('  3. Scanne le QR code qui va apparaître dans le terminal (ou sur /qr)\n');

  const launchNow = (await rl.question('Lancer ZyBot maintenant ? (O/n) : ')).trim().toLowerCase();
  rl.close();

  if (launchNow === '' || launchNow === 'o' || launchNow === 'oui' || launchNow === 'y') {
    console.log(`\n${C.green}Démarrage de ZyBot...${C.reset}\n`);
    const child = spawn('node', ['src/index.js'], { stdio: 'inherit', cwd: __dirname });
    child.on('exit', (code) => process.exit(code ?? 0));
  } else {
    console.log(`\nTu peux lancer le bot à tout moment avec : ${C.cyan}npm start${C.reset}\n`);
  }
}

main().catch((err) => {
  console.error('Erreur setup :', err);
  process.exit(1);
});
