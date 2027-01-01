import { getConfig } from '../config.js';

// Groupe "rapport" : journal unique des sanctions (warn / mute / ban) avec demande de preuves.
export const MODERATION_REPORT_FALLBACK_JID = '120363417208216592@g.us';

/**
 * JID du groupe de rapports de modération.
 * Priorité : hub.rapport -> groupAliases.rapport -> ID par défaut du groupe rapport.
 */
export function getModerationReportJid() {
  const config = getConfig();
  const raw = config.hub?.rapport || config.groupAliases?.rapport || MODERATION_REPORT_FALLBACK_JID;
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Résout l'admin qui a exécuté une commande de modération (pour le ping du rapport).
 * Ne retombe jamais sur le JID d'un groupe quand l'expéditeur est le compte du bot (fromMe).
 */
export function resolveModerator({ sock, msg }) {
  const key = msg?.key || {};
  const fromMe = Boolean(key.fromMe);
  const remoteJid = typeof key.remoteJid === 'string' ? key.remoteJid : '';
  const candidates = fromMe
    ? [key.participant, sock?.user?.id, sock?.user?.lid, key.participantAlt, key.participantPn, key.senderPn]
    : [key.participant, key.participantAlt, key.participantPn, key.senderPn, key.senderLid, remoteJid && !remoteJid.endsWith('@g.us') ? remoteJid : null];
  const raw = candidates.find((c) => typeof c === 'string' && c.trim()) || '';
  const jid = raw.replace(/:[0-9]+(?=@)/, '');
  const num = jid.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  return { jid, num };
}

/**
 * Ligne de demande de preuves à ajouter aux rapports de sanctions (warn / mute / ban).
 */
export function buildEvidenceRequestLine(moderatorNum) {
  const who = moderatorNum ? `@${moderatorNum} ` : '';
  return `📎 *Preuves demandées* : ${who}lance \`/export <nombre>\` dans le groupe d'origine (le fichier arrive en MP), puis transfère-le dans ce groupe ou envoie une capture.`;
}

/**
 * Envoie un rapport de modération dans le groupe rapport (jamais bloquant).
 */
export async function sendModerationReport(sock, { text, mentions = [] } = {}) {
  const dest = getModerationReportJid();
  if (!sock || !text || !dest) return false;
  try {
    const cleanMentions = [...new Set(mentions.filter(Boolean))];
    await sock.sendMessage(dest, {
      text,
      ...(cleanMentions.length ? { mentions: cleanMentions } : {})
    });
    return true;
  } catch (err) {
    console.error(`[Rapport] Erreur envoi rapport modération vers ${dest}:`, err.message);
    return false;
  }
}
