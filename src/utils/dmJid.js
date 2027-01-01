import { getCachedGroupMetadata } from './groupCache.js';

/**
 * Normalise un JID de discussion directe (MP) : retire le suffixe d'appareil (:12)
 * et rejette les groupes / broadcasts / newsletters.
 */
export function cleanDmJid(value) {
  let raw = value;
  if (raw && typeof raw === 'object') raw = raw.user || raw.jid || raw.id || '';
  if (typeof raw !== 'string') return '';
  raw = raw.trim();
  if (!raw) return '';
  const atIdx = raw.indexOf('@');
  if (atIdx <= 0) return '';
  const server = raw.slice(atIdx + 1).toLowerCase();
  if (server === 'g.us' || server === 'broadcast' || server === 'newsletter') return '';
  if (server !== 's.whatsapp.net' && server !== 'lid' && server !== 'c.us') return '';
  const user = raw.slice(0, atIdx).split(':')[0].replace(/[^0-9]/g, '');
  if (!user) return '';
  return `${user}@${server === 'c.us' ? 's.whatsapp.net' : server}`;
}

export function pickPnJid(...values) {
  for (const value of values) {
    const jid = cleanDmJid(value);
    if (jid && jid.endsWith('@s.whatsapp.net')) return jid;
  }
  return '';
}

/**
 * Détermine le MP (DM) de la personne qui exécute une commande.
 * - Commande tapée en MP : la discussion courante est déjà le bon MP.
 * - Commande tapée en groupe : numéro (PN) de l'expéditeur depuis la clé du message,
 *   sinon résolution LID -> numéro via les métadonnées du groupe, sinon JID direct (@lid).
 *   Pour une commande fromMe (compte du bot), cible le PN du compte du bot.
 */
export async function resolveDirectDmJid({ sock, msg, jid }) {
  const key = msg?.key || {};

  if (jid && !jid.endsWith('@g.us')) {
    const current = cleanDmJid(!String(key.remoteJid || '').endsWith('@g.us') && key.remoteJid ? key.remoteJid : jid);
    if (current) return current;
  }

  const candidates = [
    key.participant,
    key.participantAlt,
    key.participantPn,
    key.participantLid,
    key.senderPn,
    key.senderLid,
    key.remoteJidAlt,
    key.fromMe ? sock?.user?.id : null,
    key.fromMe ? sock?.user?.lid : null
  ];

  // 1. Numéro de téléphone directement disponible dans la clé du message
  const directPn = pickPnJid(...candidates);
  if (directPn) return directPn;

  // 2. Résolution du LID vers le numéro via les métadonnées du groupe
  const senderRaw = key.participant || (key.fromMe ? (sock?.user?.id || sock?.user?.lid) : '');
  const senderClean = cleanDmJid(senderRaw);
  if (senderClean && jid && jid.endsWith('@g.us')) {
    try {
      const meta = await getCachedGroupMetadata(sock, jid);
      const senderNum = senderClean.split('@')[0];
      const match = (meta?.participants || []).find((p) => {
        const ids = [p.id, p.lid, p.phoneNumber, p.jid].map(cleanDmJid).filter(Boolean);
        return ids.includes(senderClean) || ids.some((x) => x.split('@')[0] === senderNum);
      });
      if (match) {
        const pn = pickPnJid(match.phoneNumber, match.jid, match.id);
        if (pn) return pn;
      }
    } catch {}
  }

  // 3. Repli : JID direct de l'expéditeur (ex. @lid), puis compte du bot
  return senderClean || pickPnJid(sock?.user?.id) || cleanDmJid(sock?.user?.id) || cleanDmJid(sock?.user?.lid) || '';
}
