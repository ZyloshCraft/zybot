// Cache mémoire des métadonnées de groupes (JID => { data, timestamp })
const groupMetadataCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Récupère les métadonnées d'un groupe avec cache local intelligent.
 * Évite le spam de stanzas <iq> sur les serveurs WhatsApp, qui est l'une
 * des signatures principales repérées par l'anti-bot WhatsApp.
 *
 * @param {import('@whiskeysockets/baileys').WASocket} sock
 * @param {string} jid
 * @param {boolean} [force=false]
 * @returns {Promise<any>}
 */
export async function getCachedGroupMetadata(sock, jid, force = false) {
  if (!sock || !jid || !jid.endsWith('@g.us')) return null;

  const now = Date.now();
  if (!force && groupMetadataCache.has(jid)) {
    const entry = groupMetadataCache.get(jid);
    if (now - entry.timestamp < CACHE_TTL_MS) {
      return entry.data;
    }
  }

  try {
    const data = await sock.groupMetadata(jid);
    groupMetadataCache.set(jid, { data, timestamp: now });
    return data;
  } catch (err) {
    // Si l'appel échoue (ex: rate limit temporaire ou groupe inaccessible),
    // retourner le cache expiré s'il existe
    if (groupMetadataCache.has(jid)) {
      return groupMetadataCache.get(jid).data;
    }
    throw err;
  }
}

/**
 * Invalide manuellement le cache d'un groupe
 * @param {string} jid
 */
export function invalidateGroupMetadataCache(jid) {
  if (jid) groupMetadataCache.delete(jid);
}

/**
 * Retrouve le participant correspondant au bot dans un groupe (compatible PN et @lid)
 */
export function findBotParticipant(sock, meta) {
  const participants = meta?.participants;
  if (!sock || !Array.isArray(participants)) return null;
  const myPn = sock.user?.id ? sock.user.id.split('@')[0].split(':')[0] : '';
  const myLid = sock.user?.lid ? sock.user.lid.split('@')[0].split(':')[0] : '';
  return participants.find((p) => {
    const pid = (p.id || '').split('@')[0].split(':')[0];
    const plid = (p.lid || '').split('@')[0].split(':')[0];
    const ppn = (p.phoneNumber || '').split('@')[0].split(':')[0];
    return (myPn && (pid === myPn || ppn === myPn)) || (myLid && (pid === myLid || plid === myLid));
  }) || null;
}
