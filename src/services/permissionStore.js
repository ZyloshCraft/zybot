import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig, getCommandsGroupJid } from '../config.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { getContact } from './contactStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PERMISSIONS_FILE = path.resolve(__dirname, '../../permissions.json');

// Structure : { trusted: [{ id, number, name, role, addedAt }], revoked: [{ id, number, name, revokedAt }], roleCommands: { default: [], modo: [], admin: [] } | null }
let permissionsData = {
  trusted: [],
  revoked: [],
  roleCommands: null
};

export function loadPermissions() {
  try {
    if (fs.existsSync(PERMISSIONS_FILE)) {
      const raw = fs.readFileSync(PERMISSIONS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      permissionsData = {
        trusted: Array.isArray(parsed.trusted) ? parsed.trusted : [],
        revoked: Array.isArray(parsed.revoked) ? parsed.revoked : [],
        roleCommands: parsed.roleCommands && typeof parsed.roleCommands === 'object' ? parsed.roleCommands : null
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
  'warn', 'av', 'ban', 'kick', 'unban', 'deban', 'mute', 'unmute', 'texte', 'vocal', 'transcrire', 'transcribe',
  'id', 'r', 'macro', 'macros', 'faq', 'help', 'aide', 'menu'
];

export const OWNER_ONLY_COMMANDS = [
  'persoping', 'save', 'vv', 'statut', 'status', 'story', 'stories',
  'export', 'clear', 'edit', 'reboot', 'update',
  'trust', 'trusted', 'untrust', 'perms', 'permissions',
  'dnd', 'alert', 'alias', 'temp',
  'groupe', 'group', 'groupes', 'groups',
  'recap', 'bot', 'program', 'programmer', 'whois',
  'pi', 'dossier', 'antinsfw', 'wrapped', 'wrap', 'on', 'off',
  'cmdgroup', 'commandes', 'setcmdgroup'
];

const ALIAS_TO_CANONICAL = {
  signaler: 'report',
  signalement: 'report',
  profile: 'profil',
  stats: 'profil',
  wrap: 'wrapped',
  av: 'warn',
  kick: 'ban',
  deban: 'unban',
  unmute: 'mute',
  vocal: 'texte',
  transcrire: 'texte',
  transcribe: 'texte',
  transcription: 'texte',
  macro: 'r',
  macros: 'r',
  faq: 'r',
  aide: 'help',
  menu: 'help',
  save: 'persoping',
  status: 'statut',
  story: 'statut',
  stories: 'statut',
  trusted: 'trust',
  untrust: 'trust',
  perms: 'trust',
  permissions: 'trust',
  group: 'groupe',
  groupes: 'groupe',
  groups: 'groupe',
  programmer: 'program',
  restart: 'reboot',
  maj: 'update',
  upgrade: 'update',
  alerte: 'alert',
  aliases: 'alias',
  ephemere: 'temp',
  autoexpire: 'temp',
  modifier: 'edit',
  statistiques: 'recap',
  rapport: 'recap'
};

export function canonicalizeCommand(name) {
  const lower = String(name || '').toLowerCase().trim();
  return ALIAS_TO_CANONICAL[lower] || lower;
}

export const DEFAULT_ROLE_COMMANDS = {
  default: ['report', 'profil'],
  modo: ['warn', 'ban', 'unban', 'mute', 'texte', 'id', 'r', 'help']
};

export function getRoleCommandsConfig(allCommandNames = []) {
  const saved = permissionsData.roleCommands;
  const defaultList = Array.isArray(saved?.default) ? saved.default : [...DEFAULT_ROLE_COMMANDS.default];
  const modoList = Array.isArray(saved?.modo) ? saved.modo : [...DEFAULT_ROLE_COMMANDS.modo];
  let adminList;
  if (Array.isArray(saved?.admin)) {
    adminList = saved.admin;
  } else {
    adminList = allCommandNames
      .map(c => canonicalizeCommand(c))
      .filter((c, i, arr) => c && arr.indexOf(c) === i && !OWNER_ONLY_COMMANDS.includes(c));
  }
  return {
    default: [...new Set(defaultList.map(canonicalizeCommand))],
    modo: [...new Set(modoList.map(canonicalizeCommand))],
    admin: [...new Set(adminList.map(canonicalizeCommand))]
  };
}

export function setRoleCommandsConfig(nextRoleCommands) {
  if (nextRoleCommands === null) {
    permissionsData.roleCommands = null;
    savePermissions();
    return true;
  }
  if (!nextRoleCommands || typeof nextRoleCommands !== 'object') return false;
  const cleanList = (arr) =>
    Array.isArray(arr)
      ? [...new Set(arr.map(c => canonicalizeCommand(c)).filter(Boolean))]
      : [];

  permissionsData.roleCommands = {
    default: cleanList(nextRoleCommands.default),
    modo: cleanList(nextRoleCommands.modo),
    admin: cleanList(nextRoleCommands.admin)
  };
  savePermissions();
  return true;
}

export function toggleRoleCommand(role, commandName, enabled, allCommandNames = []) {
  const validRoles = ['default', 'modo', 'admin'];
  if (!validRoles.includes(role)) return false;
  const cmd = canonicalizeCommand(commandName);
  if (!cmd) return false;

  const current = getRoleCommandsConfig(allCommandNames);
  const set = new Set(current[role]);
  if (enabled) {
    set.add(cmd);
  } else {
    set.delete(cmd);
  }
  current[role] = [...set];
  return setRoleCommandsConfig(current);
}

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

export function getAllPermissions(allCommandNames = []) {
  return {
    trusted: permissionsData.trusted.map(u => ({ ...u, role: normalizeRole(u.role) })),
    revoked: [...permissionsData.revoked],
    roleCommands: getRoleCommandsConfig(allCommandNames)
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
export const TAVERNE_ONLY_COMMANDS = ['profil', 'report', 'wrapped'];

/**
 * Indique si une commande membre (rôle default) est refusée dans la Taverne
 * uniquement parce qu'un groupe commandes dédié est configuré.
 * Sert à envoyer le petit message de redirection / la réaction "mauvais groupe".
 */
export function isMovedToCommandsGroup({ commandName, groupJid, senderJid }) {
  const config = getConfig();
  const taverneJid = config.hub?.taverne || '120363421814868699@g.us';
  const commandsGroupJid = getCommandsGroupJid();
  if (!commandsGroupJid || groupJid !== taverneJid) return false;

  const cleanNum = cleanTargetNumber(senderJid);
  if (cleanNum && isUserRevoked(cleanNum)) return false;

  const rawCmd = (commandName || '').toLowerCase();
  const cmd = canonicalizeCommand(rawCmd);
  if (cmd === 'report' || cmd === 'wrapped') return false;

  const saved = permissionsData.roleCommands;
  const defaultList = Array.isArray(saved?.default) ? saved.default.map(canonicalizeCommand) : DEFAULT_ROLE_COMMANDS.default;
  const isDefaultCommand = defaultList.includes(cmd) || (!saved && PUBLIC_COMMANDS.includes(rawCmd));
  if (!isDefaultCommand) return false;

  const alsoStaffCommand =
    MODO_COMMANDS.includes(rawCmd) ||
    DEFAULT_ROLE_COMMANDS.modo.includes(cmd) ||
    (Array.isArray(saved?.modo) && saved.modo.map(canonicalizeCommand).includes(cmd));
  return !alsoStaffCommand;
}

export async function canUserExecuteCommand({ sock, senderJid, commandName, groupJid, isOwner }) {
  if (isOwner) return true;

  const rawCmd = (commandName || '').toLowerCase();
  const cmd = canonicalizeCommand(rawCmd);
  const cleanNum = cleanTargetNumber(senderJid);

  // Un utilisateur expressément révoqué n'a accès à rien
  if (cleanNum && isUserRevoked(cleanNum)) {
    return false;
  }

  const config = getConfig();
  const taverneJid = config.hub?.taverne || '120363421814868699@g.us';
  const adminTaverneJid = config.hub?.adminTaverne || config.hub?.admintaverne || config.groupAliases?.admintaverne || '120363424594930135@g.us';
  const commandsGroupJid = getCommandsGroupJid();
  const isTaverne = groupJid === taverneJid;
  const isTaverneOrAdmin = isTaverne || groupJid === adminTaverneJid;
  const isCommandsGroup = Boolean(commandsGroupJid) && groupJid === commandsGroupJid;

  // Les commandes communautaires (/profil, /report, /wrapped)
  // - /wrapped reste limité à la Taverne (et admintaverne)
  // - /profil et /report : Taverne + groupe commandes dédié quand il est configuré
  if (TAVERNE_ONLY_COMMANDS.includes(cmd)) {
    if (cmd === 'wrapped') {
      if (!isTaverneOrAdmin) return false;
    } else if (cmd === 'report') {
      if (!isTaverne && !isCommandsGroup) return false;
    } else if (!isTaverne && !isCommandsGroup) {
      return false;
    }
  }

  const saved = permissionsData.roleCommands;

  // 1. Commandes autorisées pour le rôle 'default' (tout membre non révoqué)
  const defaultList = Array.isArray(saved?.default) ? saved.default.map(canonicalizeCommand) : DEFAULT_ROLE_COMMANDS.default;
  const isDefaultCommand = defaultList.includes(cmd) || (!saved && PUBLIC_COMMANDS.includes(rawCmd));
  if (isDefaultCommand) {
    if (commandsGroupJid) {
      // Un groupe commandes est configuré : les commandes membres n'y sont autorisées QUE dans ce groupe.
      // Exception : /report reste utilisable dans la Taverne (réponse à un message à signaler).
      if (isCommandsGroup || (cmd === 'report' && isTaverne)) {
        return true;
      }
      // Une commande membre qui est aussi une commande staff (ex: /help) poursuit vers le contrôle de rôle
      const alsoStaffCommand =
        MODO_COMMANDS.includes(rawCmd) ||
        DEFAULT_ROLE_COMMANDS.modo.includes(cmd) ||
        (Array.isArray(saved?.modo) && saved.modo.map(canonicalizeCommand).includes(cmd));
      if (!alsoStaffCommand) {
        return false;
      }
    } else if (isTaverne) {
      // Comportement historique : pas de groupe commandes défini, commandes membres dans la Taverne
      return true;
    }
  }

  const level = await getUserTrustLevel({ sock, senderJid, groupJid, isOwner });
  if (!level) return false;
  if (level === 'owner') return true;

  if (level === 'admin') {
    if (Array.isArray(saved?.admin)) {
      return saved.admin.map(canonicalizeCommand).includes(cmd);
    }
    return !OWNER_ONLY_COMMANDS.includes(rawCmd) && !OWNER_ONLY_COMMANDS.includes(cmd);
  }

  // Niveau 'modo'
  if (Array.isArray(saved?.modo)) {
    return saved.modo.map(canonicalizeCommand).includes(cmd);
  }
  return MODO_COMMANDS.includes(rawCmd) || DEFAULT_ROLE_COMMANDS.modo.includes(cmd);
}
