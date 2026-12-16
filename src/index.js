import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, getConfig } from './config.js';
import { createWhatsAppClient, getActiveSocket } from './client.js';
import { startScheduler } from './services/scheduler.js';
import { startAutoUpdater } from './services/autoUpdater.js';
import { startWeeklyBackup } from './services/backupService.js';
import { isWrappedPublished, markWrappedPublished, saveWrappedStore } from './services/wrappedStore.js';
import { saveMessageHistory } from './services/messageStore.js';
import { saveGroupActivity } from './services/groupActivityStore.js';
import { generateGlobalWrappedVideo } from './services/wrappedVideo.js';
import { startWebServer, stopWebServer } from './web/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PID_FILE = path.resolve(__dirname, '../bot.pid');

/**
 * Empêche l'exécution simultanée de plusieurs instances de ZyBot
 * pour éliminer définitivement l'erreur "Stream Errored (conflict) (code: 440)".
 */
function ensureSingleInstance() {
  try {
    if (fs.existsSync(PID_FILE)) {
      const oldPid = parseInt(fs.readFileSync(PID_FILE, 'utf-8').trim(), 10);
      if (!isNaN(oldPid) && oldPid !== process.pid) {
        try {
          process.kill(oldPid, 0); // Vérifie si le processus existe
          console.log(`⚠️ Une instance précédente de ZyBot (PID ${oldPid}) était active.`);
          console.log(`🧹 Fermeture de l'ancienne instance pour éviter tout conflit de session (code 440)...`);
          process.kill(oldPid, 'SIGTERM');
        } catch (e) {
          // L'ancien processus n'est plus en cours d'exécution
        }
      }
    }
    fs.writeFileSync(PID_FILE, String(process.pid), 'utf-8');
  } catch (err) {
    console.warn('[PID] Avertissement gestion instance unique:', err.message);
  }
}

function cleanupPid() {
  try {
    if (fs.existsSync(PID_FILE)) {
      const current = parseInt(fs.readFileSync(PID_FILE, 'utf-8').trim(), 10);
      if (current === process.pid) {
        fs.unlinkSync(PID_FILE);
      }
    }
  } catch (e) {}
}

ensureSingleInstance();

console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('🤖 ZyBot - WhatsApp Selfbot (Furtif & Zero-Trace)');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

// 1. Charger la configuration
loadConfig();

// 2. Démarrer le service de programmation, les mises à jour automatiques et la WebGUI
startScheduler(getActiveSocket);
startAutoUpdater(getActiveSocket);
startWeeklyBackup(getActiveSocket);

// Publication automatique du Wrapped 2026 le 1er janvier 2027 à 12h00
const WRAPPED_PUBLISH_TS = new Date('2027-01-01T12:00:00+01:00').getTime();
const wrappedTimer = setInterval(async () => {
  if (Date.now() < WRAPPED_PUBLISH_TS || isWrappedPublished()) return;
  const sock = getActiveSocket();
  if (!sock?.user?.id) return;
  try {
    const cfg = getConfig();
    const taverneJid = cfg.hub?.taverne || '120363421814868699@g.us';
    const videoBuf = await generateGlobalWrappedVideo();
    await sock.sendMessage(taverneJid, {
      video: videoBuf,
      caption: '*Wrapped 2026 · Taverne d\'Ionia* — Bilan de l\'année\nTape `/wrapped` pour découvrir ta fiche perso !'
    });
    markWrappedPublished();
  } catch (err) {
    console.warn('[Wrapped2027] Échec publication auto:', err.message);
  }
}, 5 * 60 * 1000);
if (typeof wrappedTimer.unref === 'function') wrappedTimer.unref();
startWebServer();

// 3. Lancer le client WhatsApp
createWhatsAppClient().catch((err) => {
  console.error('❌ Erreur fatale au lancement du client WhatsApp:', err);
  stopWebServer();
  cleanupPid();
  process.exit(1);
});

function flushStores() {
  try { saveWrappedStore(); } catch {}
  try { saveMessageHistory(); } catch {}
  try { saveGroupActivity(); } catch {}
}

// Gestion des arrêts propres
let shuttingDown = false;
function handleExitSignal(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (signal) console.log(`\n🛑 Arrêt du selfbot demandé (${signal}). Au revoir !`);
  flushStores();
  stopWebServer();
  cleanupPid();
  if (signal) process.exit(0);
}

process.on('exit', () => handleExitSignal(null));
process.on('SIGINT', () => handleExitSignal('SIGINT'));
process.on('SIGTERM', () => handleExitSignal('SIGTERM'));

process.on('unhandledRejection', (reason, promise) => {
  console.error('⚠️ Promesse non gérée (unhandledRejection):', reason);
});
