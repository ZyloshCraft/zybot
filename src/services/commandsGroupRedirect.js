import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig, getCommandsGroupJid } from '../config.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { sendStealthMessage } from '../utils/stealth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Fichier d'état runtime (ignoré par git) : mémorise les membres déjà prévenus
const NOTIFIED_FILE = path.resolve(__dirname, '../../command_group_notified.json');
const WRONG_GROUP_EMOJI = '❌';
const INVITE_CACHE_TTL_MS = 10 * 60 * 1000;

let notifiedUsers = null;
let inviteCache = { jid: null, code: null, fetchedAt: 0 };
// Membres dont le message de redirection est en cours d'envoi (évite deux phrases
// si deux commandes arrivent quasi simultanément du même membre).
const pendingRedirects = new Set();

function loadNotified() {
  if (notifiedUsers) return notifiedUsers;
  try {
    if (fs.existsSync(NOTIFIED_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(NOTIFIED_FILE, 'utf-8'));
      notifiedUsers = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } else {
      notifiedUsers = {};
    }
  } catch {
    notifiedUsers = {};
  }
  return notifiedUsers;
}

function saveNotified() {
  try {
    fs.writeFileSync(NOTIFIED_FILE, JSON.stringify(notifiedUsers || {}, null, 2), 'utf-8');
  } catch (err) {
    console.error('[CmdGroup] Erreur sauvegarde état de notification:', err.message);
  }
}

export function hasBeenNotifiedMoved(userKey) {
  if (!userKey) return false;
  return Boolean(loadNotified()[userKey]);
}

export function markNotifiedMoved(userKey) {
  if (!userKey) return;
  const notified = loadNotified();
  notified[userKey] = Date.now();
  saveNotified();
}

export function clearCommandsGroupInviteCache() {
  inviteCache = { jid: null, code: null, fetchedAt: 0 };
}

export function resetMovedCommandNotified() {
  notifiedUsers = {};
  pendingRedirects.clear();
  clearCommandsGroupInviteCache();
  try {
    if (fs.existsSync(NOTIFIED_FILE)) fs.unlinkSync(NOTIFIED_FILE);
  } catch {}
}

async function getCommandsGroupName(sock, groupJid) {
  try {
    const meta = await getCachedGroupMetadata(sock, groupJid);
    if (meta?.subject) return meta.subject;
  } catch {}
  const aliases = getConfig().groupAliases || {};
  const alias = Object.keys(aliases).find((k) => aliases[k] === groupJid);
  return alias || 'groupe commandes';
}

async function getCommandsGroupInviteLink(sock, groupJid) {
  const now = Date.now();
  if (inviteCache.jid === groupJid && inviteCache.code && now - inviteCache.fetchedAt < INVITE_CACHE_TTL_MS) {
    return `https://chat.whatsapp.com/${inviteCache.code}`;
  }
  if (typeof sock?.groupInviteCode !== 'function') return '';
  try {
    const code = await sock.groupInviteCode(groupJid);
    if (code) {
      inviteCache = { jid: groupJid, code, fetchedAt: now };
      return `https://chat.whatsapp.com/${code}`;
    }
  } catch {}
  return '';
}

/**
 * Commande membre tapée dans la Taverne alors qu'un groupe commandes est défini :
 * - 1re fois pour ce membre : une phrase l'invitant à aller dans le groupe dédié ;
 * - fois suivantes : simple réaction emoji sur le message, sans réponse texte.
 * @returns {Promise<boolean>} true si un traitement (message ou réaction) a été fait
 */
export async function handleMovedCommandInTavern({ sock, msg, jid }) {
  const senderJid = msg?.key?.participant || msg?.key?.remoteJid;
  const userKey = String(senderJid || '').split('@')[0].split(':')[0];
  if (!userKey) return false;

  if (hasBeenNotifiedMoved(userKey) || pendingRedirects.has(userKey)) {
    try {
      await sock.sendMessage(jid, { react: { text: WRONG_GROUP_EMOJI, key: msg.key } });
      return true;
    } catch (err) {
      console.error('[CmdGroup] Erreur réaction mauvais groupe:', err.message);
      return false;
    }
  }

  const commandsGroupJid = getCommandsGroupJid();
  if (!commandsGroupJid) return false;

  pendingRedirects.add(userKey);
  try {
    const [groupName, inviteLink] = await Promise.all([
      getCommandsGroupName(sock, commandsGroupJid),
      getCommandsGroupInviteLink(sock, commandsGroupJid)
    ]);

    const text = `📌 Les commandes ont été déplacées dans le groupe *${groupName}* pour éviter le flood ici${inviteLink ? ` : ${inviteLink}` : ''}.`;

    await sendStealthMessage(sock, jid, { text }, { quoted: msg });
    markNotifiedMoved(userKey);
    return true;
  } catch (err) {
    console.error('[CmdGroup] Erreur envoi redirection groupe commandes:', err.message);
    return false;
  } finally {
    pendingRedirects.delete(userKey);
  }
}
