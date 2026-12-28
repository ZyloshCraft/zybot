import { getConfig } from '../config.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { getContact } from './contactStore.js';
import { recordMemberJoin, clearMemberAntiRaid } from './antiLinkProtection.js';
import { markMutedMemberLeft, extendMuteOnRejoin, MUTE_REJOIN_PENALTY_MS } from './muteStore.js';
import { formatShort } from '../utils/ui.js';

/**
 * Gère les départs et arrivées de membres dans les groupes
 * @param {object} sock - Socket Baileys
 * @param {object} event - Événement group-participants.update
 */
export async function handleGroupParticipantsUpdate(sock, event) {
  if (!event || !event.id) return;
  const { id: groupJid, participants, action } = event;
  if (!participants || !participants.length) return;

  // Seuls les départs (remove) et arrivées (add) nous intéressent
  if (action !== 'remove' && action !== 'add') return;

  // 1. Enregistrement pour la protection Anti-Raid / Anti-Lien
  for (const participant of participants) {
    const pId = typeof participant === 'string' ? participant : (participant?.id || participant?.jid || String(participant || ''));
    if (action === 'add') {
      recordMemberJoin(groupJid, pId);
    } else if (action === 'remove') {
      clearMemberAntiRaid(groupJid, pId);
    }
  }

  // 1.2 Anti-bypass du mute : un membre mute qui quitte puis revient prend +3h de mute
  for (const participant of participants) {
    const pId = typeof participant === 'string' ? participant : (participant?.id || participant?.jid || String(participant || ''));
    if (!pId) continue;
    if (action === 'remove') {
      markMutedMemberLeft(groupJid, pId);
    } else if (action === 'add') {
      const penalized = extendMuteOnRejoin(groupJid, pId);
      if (penalized) {
        const num = pId.split('@')[0].split(':')[0];
        const remainingMs = Math.max(0, penalized.expiresAt - Date.now());
        const totalMins = Math.ceil(remainingMs / 60000);
        const hours = Math.floor(totalMins / 60);
        const mins = totalMins % 60;
        const remainingLabel = mins ? `${hours}h${String(mins).padStart(2, '0')}` : `${hours}h`;
        try {
          await sock.sendMessage(groupJid, {
            text: formatShort('Mute prolongé', `@${num} a rejoint le groupe`, [
              `+${MUTE_REJOIN_PENALTY_MS / 3600000}h de mute pour avoir quitté et rejoint · reste ${remainingLabel}`
            ]),
            mentions: [pId]
          });
        } catch (err) {
          console.error(`[GroupEvents] Erreur envoi pénalité mute à ${groupJid}:`, err.message);
        }
      }
    }
  }

  const config = getConfig();

  // 1.5 Message de bienvenue simple dans la Taverne d'Ionia (customisable depuis le panel Admin)
  const welcomeCfg = config.welcome || {};
  const welcomeGroup = welcomeCfg.groupJid || '120363421814868699@g.us';
  if (action === 'add' && welcomeCfg.enabled !== false && groupJid === welcomeGroup) {
    const template =
      welcomeCfg.message ||
      "Bienvenue sur la Taverne d'Ionia, {mention} ! 👋 N'hésite pas à lire les règles disponibles dans la description.";
    for (const participant of participants) {
      const pId = typeof participant === 'string' ? participant : (participant?.id || participant?.jid || String(participant || ''));
      if (!pId) continue;
      const cleanNum = pId.split('@')[0].split(':')[0];
      const mentionTag = `@${cleanNum}`;
      const welcomeText = template.includes('{mention}') || template.includes('{user}')
        ? template.replace(/\{mention\}|\{user\}/g, mentionTag)
        : `${mentionTag} ${template}`;
      try {
        await sock.sendMessage(groupJid, { text: welcomeText, mentions: [pId] });
      } catch (err) {
        console.error(`[GroupEvents] Erreur envoi message de bienvenue à ${groupJid}:`, err.message);
      }
    }
  }

  if (config.notifications?.groupEvents === false) return;

  const targets = new Set();
  if (config.hub?.adminTaverne) targets.add(config.hub.adminTaverne);
  if (config.hub?.systemNotifs) targets.add(config.hub.systemNotifs);

  if (targets.size === 0) return;

  let groupName = groupJid;
  try {
    const meta = await getCachedGroupMetadata(sock, groupJid);
    if (meta?.subject) groupName = meta.subject;
  } catch {}

  const dateStr = new Date().toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  for (const participant of participants) {
    const pId = typeof participant === 'string' ? participant : (participant?.id || participant?.jid || String(participant || ''));
    const cleanNum = pId.split('@')[0].split(':')[0];
    const contact = getContact(cleanNum) || getContact(pId);
    const pseudo = contact?.notify || contact?.name;
    const nameDisplay = pseudo ? `*${pseudo}* (+${cleanNum})` : `*+${cleanNum}*`;

    let messageText = '';
    if (action === 'remove') {
      messageText = `🚪 *Départ d'un membre*\n👥 *Groupe :* ${groupName}\n👤 *Membre :* ${nameDisplay}\n📅 *Date :* ${dateStr}`;
    } else if (action === 'add') {
      messageText = `📥 *Arrivée d'un nouveau membre*\n👥 *Groupe :* ${groupName}\n👤 *Membre :* ${nameDisplay}\n📅 *Date :* ${dateStr}`;
    }

    for (const target of targets) {
      try {
        await sock.sendMessage(target, { text: messageText });
      } catch (err) {
        console.error(`[GroupEvents] Erreur envoi notif départ/arrivée à ${target}:`, err.message);
      }
    }
  }
}

/**
 * Notifie d'un changement de pseudo détecté
 * @param {object} sock - Socket Baileys
 * @param {object} params
 * @param {string} params.senderJid
 * @param {string} params.oldName
 * @param {string} params.newName
 */
export async function handlePseudoChange(sock, { senderJid, oldName, newName }) {
  if (!senderJid || !oldName || !newName || oldName === newName) return;

  const config = getConfig();
  if (config.notifications?.pseudoChanges === false) return;

  const targets = new Set();
  if (config.hub?.adminTaverne) targets.add(config.hub.adminTaverne);
  if (config.hub?.systemNotifs) targets.add(config.hub.systemNotifs);

  if (targets.size === 0) return;

  const cleanNum = senderJid.split('@')[0].split(':')[0];
  const dateStr = new Date().toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const messageText = `🔄 *Changement de pseudo détecté*\n👤 *Numéro :* +${cleanNum}\n📝 *Ancien pseudo :* ~${oldName}\n✨ *Nouveau pseudo :* ~${newName}\n📅 *Date :* ${dateStr}`;

  for (const target of targets) {
    try {
      await sock.sendMessage(target, { text: messageText });
    } catch (err) {
      console.error(`[GroupEvents] Erreur envoi notif pseudo à ${target}:`, err.message);
    }
  }
}
