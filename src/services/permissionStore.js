import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from '../config.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { getContact } from './contactStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PERMISSIONS_FILE = path.resolve(__dirname, '../../permissions.json');

// Structure : { trusted: [{ id, number, name, addedAt }], revoked: [{ id, number, name, revokedAt }] }
let permissionsData = {
  trusted: [],
  revoked: []
};

export function loadPermissions() {
  try {
    if (fs.existsSync(PERMISSIONS_FILE)) {
      const raw = fs.readFileSync(PERMISSIONS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      permissionsData = {
        trusted: Array.isArray(parsed.trusted) ? parsed.trusted : [],
        revoked: Array.isArray(parsed.revoked) ? parsed.revoked : []
      };
    }
  } catch (err) {
    console.error('[Permissions] Erreur chargement permissions.json:', err.message);
  }
}

export function savePermissions() {
  try {
    fs.writeFileSync(PERMISSIONS_FILE, JSON.stringify(permissionsData, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Permissions] Erreur sauvegarde permissions.json:', err.message);
  }
}

// Initialisation
loadPermissions();

function cleanTargetNumber(target) {
  if (!target) return '';
  const str = typeof target === 'string' ? target : (target?.id || target?.number || String(target || ''));
  return str.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

export function normalizeRole(role) {
  return String(role || '').toLowerCase() === 'admin' ? 'admin' : 'modo';
}

export const PUBLIC_COMMANDS = [
  'report', 'signaler', 'signalement',
  'profil', 'profile', 'stats'
];

export const MODO_COMMANDS = [
  'warn', 'av', 'ban', 'kick', 'texte', 'vocal', 'transcrire', 'transcribe',
  'id', 'r', 'macro', 'macros', 'faq', 'help', 'aide', 'menu'
];

export const OWNER_ONLY_COMMANDS = [
  'persoping', 'save', 'vv', 'statut', 'status', 'story', 'stories',
  'export', 'clear', 'edit', 'reboot', 'update',
  'trust', 'trusted', 'untrust', 'perms', 'permissions',
  'ntfy', 'dnd', 'alert', 'alias', 'temp',
  'groupe', 'group', 'groupes', 'groups',
  'recap', 'bot', 'program', 'programmer', 'whois'
];

/**
 * Ajoute un utilisateur à la liste des personnes de confiance (Trusted)
 * @param {object} params
 * @param {string} params.target - Numéro ou LID
 * @param {string} [params.name] - Nom / Pseudo
 * @param {'modo'|'admin'} [params.role='modo'] - Niveau de trust
 */
export function addTrustedUser({ target, name, role = 'modo' }) {
  const number = cleanTargetNumber(target);
  if (!number) return false;

  const cleanRole = normalizeRole(role);

  // Retirer des révoqués si présent
  permissionsData.revoked = permissionsData.revoked.filter(u => cleanTargetNumber(u.number) !== number);

  // Vérifier si déjà présent
  const existingIndex = permissionsData.trusted.findIndex(u => cleanTargetNumber(u.number) === number);
  const contact = getContact(number);
  const resolvedName = name || contact?.notify || contact?.name || `+${number}`;

  if (existingIndex >= 0) {
    permissionsData.trusted[existingIndex].name = resolvedName;
    permissionsData.trusted[existingIndex].role = cleanRole;
  } else {
    permissionsData.trusted.push({
      id: `${number}@s.whatsapp.net`,
      number,
      name: resolvedName,
      role: cleanRole,
      addedAt: Date.now()
    });
  }

  savePermissions();
  return true;
}

export function getTrustedRole(target) {
  const number = cleanTargetNumber(target);
  if (!number) return null;
  const found = permissionsData.trusted.find(u => cleanTargetNumber(u.number) === number);
  return found ? normalizeRole(found.role) : null;
}

/**
 * Retire un utilisateur de la liste Trusted
 * @param {string} target
 */
export function removeTrustedUser(target) {
  const number = cleanTargetNumber(target);
  if (!number) return false;

  const initialLen = permissionsData.trusted.length;
  permissionsData.trusted = permissionsData.trusted.filter(u => cleanTargetNumber(u.number) !== number);
  const changed = permissionsData.trusted.length !== initialLen;

  if (changed) savePermissions();
  return changed;
}

/**
 * Révoque expressément un utilisateur (lui interdit /warn et /texte même s'il est admin de la taverne)
 * @param {object} params
 * @param {string} params.target
 * @param {string} [params.name]
 */
export function revokeUser({ target, name }) {
  const number = cleanTargetNumber(target);
  if (!number) return false;

  // Retirer des trusted
  permissionsData.trusted = permissionsData.trusted.filter(u => cleanTargetNumber(u.number) !== number);

  // Ajouter aux révoqués
  const existing = permissionsData.revoked.find(u => cleanTargetNumber(u.number) === number);
  const contact = getContact(number);
  const resolvedName = name || contact?.notify || contact?.name || `+${number}`;

  if (!existing) {
    permissionsData.revoked.push({
      id: `${number}@s.whatsapp.net`,
      number,
      name: resolvedName,
      revokedAt: Date.now()
    });
  }

  savePermissions();
  return true;
}

/**
 * Annule la révocation d'un utilisateur
 * @param {string} target
 */
export function unrevokeUser(target) {
  const number = cleanTargetNumber(target);
  if (!number) return false;

  const initialLen = permissionsData.revoked.length;
  permissionsData.revoked = permissionsData.revoked.filter(u => cleanTargetNumber(u.number) !== number);
  const changed = permissionsData.revoked.length !== initialLen;

  if (changed) savePermissions();
  return changed;
}

export function isUserTrusted(target) {
  const number = cleanTargetNumber(target);
  if (!number) return false;
  return permissionsData.trusted.some(u => cleanTargetNumber(u.number) === number);
}

export function isUserRevoked(target) {
  const number = cleanTargetNumber(target);
  if (!number) return false;
  return permissionsData.revoked.some(u => cleanTargetNumber(u.number) === number);
}

export function getAllPermissions() {
  return {
    trusted: permissionsData.trusted.map(u => ({ ...u, role: normalizeRole(u.role) })),
    revoked: [...permissionsData.revoked]
  };
}

/**
 * Détermine le niveau de confiance effectif d'un utilisateur ('owner' | 'admin' | 'modo' | null)
 */
export async function getUserTrustLevel({ sock, senderJid, groupJid, isOwner }) {
  if (isOwner) return 'owner';

  const cleanNum = cleanTargetNumber(senderJid);
  if (!cleanNum) return null;

  // 1. Si expressément révoqué par le propriétaire -> INTERDIT
  if (isUserRevoked(cleanNum)) {
    return null;
  }

  // 2. Si explicitement ajouté en tant que Trusted (/trust) -> son rôle ('admin' ou 'modo')
  const trustedRole = getTrustedRole(cleanNum);
  if (trustedRole) {
    return trustedRole;
  }

  // 3. Par défaut : les administrateurs de la taverne ont le niveau 'modo'
  const config = getConfig();
  const adminTaverneJid = config.hub?.adminTaverne || config.groupAliases?.admintaverne || '120363424594930135@g.us';

  try {
    const metaTaverne = await getCachedGroupMetadata(sock, adminTaverneJid);
    if (metaTaverne?.participants) {
      const inAdminTaverne = metaTaverne.participants.some(p => cleanTargetNumber(p.id) === cleanNum);
      if (inAdminTaverne) return 'modo';
    }
  } catch {}

  // 4. Admin du groupe courant -> niveau 'modo'
  if (groupJid && groupJid.endsWith('@g.us')) {
    try {
      const metaCurrent = await getCachedGroupMetadata(sock, groupJid);
      const participant = metaCurrent?.participants?.find(p => cleanTargetNumber(p.id) === cleanNum);
      if (participant && (participant.admin === 'admin' || participant.admin === 'superadmin')) {
        return 'modo';
      }
    } catch {}
  }

  return null;
}

/**
 * Vérifie si un expéditeur a le droit d'exécuter une commande selon son niveau de trust
 * @returns {Promise<boolean>}
 */
export async function canUserExecuteCommand({ sock, senderJid, commandName, groupJid, isOwner }) {
  if (isOwner) return true;

  const cmd = (commandName || '').toLowerCase();
  const cleanNum = cleanTargetNumber(senderJid);

  // Commandes publiques (/report, /profil) ouvertes à tous les membres non révoqués
  if (PUBLIC_COMMANDS.includes(cmd)) {
    return !cleanNum || !isUserRevoked(cleanNum);
  }

  const level = await getUserTrustLevel({ sock, senderJid, groupJid, isOwner });
  if (!level) return false;
  if (level === 'owner') return true;

  if (level === 'admin') {
    return !OWNER_ONLY_COMMANDS.includes(cmd);
  }
  return MODO_COMMANDS.includes(cmd);
}
