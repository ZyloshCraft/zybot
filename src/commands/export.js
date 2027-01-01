import { replyOrEdit } from '../utils/stealth.js';
import { getChatMessages } from '../services/messageStore.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';

/**
 * Normalise un JID de discussion directe (MP) : retire le suffixe d'appareil (:12)
 * et rejette les groupes / broadcasts / newsletters.
 */
function cleanDmJid(value) {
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

function pickPnJid(...values) {
  for (const value of values) {
    const jid = cleanDmJid(value);
    if (jid && jid.endsWith('@s.whatsapp.net')) return jid;
  }
  return '';
}

/**
 * Détermine le MP (DM) de la personne qui exécute /export.
 * - Commande tapée en MP : la discussion courante est déjà le bon MP.
 * - Commande tapée en groupe : numéro (PN) de l'expéditeur depuis la clé du message,
 *   sinon résolution LID -> numéro via les métadonnées du groupe, sinon JID direct (@lid).
 */
export async function resolveExportDmJid({ sock, msg, jid }) {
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

export default {
  name: 'export',
  description: 'Exporte les derniers messages de la discussion sous forme de fichier texte ou Markdown (.md)',
  async execute({ sock, msg, jid, args }) {
    let count = 50;
    let isMarkdown = false;

    for (const arg of args) {
      const lower = arg.toLowerCase();
      if (lower === 'md' || lower === 'markdown') {
        isMarkdown = true;
      } else {
        const parsed = parseInt(arg, 10);
        if (!isNaN(parsed) && parsed > 0) {
          count = Math.min(parsed, 500);
        }
      }
    }

    const messages = getChatMessages(jid, count);
    if (!messages || messages.length === 0) {
      await replyOrEdit(
        sock,
        jid,
        msg,
        '📭 Aucun message mémorisé pour cette discussion dans l\'historique récent du bot.'
      );
      return;
    }

    const formatLabel = isMarkdown ? 'Markdown (.md)' : 'texte (.txt)';
    await replyOrEdit(sock, jid, msg, `⏳ Génération de l'archive ${formatLabel} (${messages.length} messages)...`);

    // Déterminer le nom du chat
    let chatName = jid;
    if (jid.endsWith('@g.us')) {
      try {
        const meta = await getCachedGroupMetadata(sock, jid);
        chatName = meta?.subject || jid;
      } catch {
        chatName = jid;
      }
    } else {
      chatName = `Discussion privée (+${jid.split('@')[0]})`;
    }

    const exportDate = new Date().toLocaleString('fr-FR');
    let fullContent = '';
    let cleanFilename = '';
    let mimeType = 'text/plain';

    if (isMarkdown) {
      cleanFilename = `export_${chatName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.md`;
      mimeType = 'text/markdown';

      const mdHeader = [
        `# 📄 Archive de conversation WhatsApp — ZyBot`,
        ``,
        `- **💬 Discussion :** ${chatName}`,
        `- **🆔 Identifiant :** \`${jid}\``,
        `- **📅 Date d'export :** ${exportDate}`,
        `- **📊 Messages archivés :** ${messages.length}`,
        ``,
        `---`,
        ``,
        `## 📜 Historique des messages`,
        ``
      ].join('\n');

      const mdBody = messages.map((m) => {
        const d = new Date(m.timestamp).toLocaleString('fr-FR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        });

        const senderTag = m.fromMe
          ? '**Valentin (Moi)**'
          : (m.pushName ? `**${m.pushName}** (\`+${(m.sender || '').split('@')[0]}\`)` : `\`+${(m.sender || '').split('@')[0]}\``);

        const content = m.text ? m.text.replace(/\n/g, '\n> ') : '*(Média ou message sans texte)*';
        return `### ${senderTag} — *${d}*\n> ${content}\n`;
      }).join('\n---\n\n');

      fullContent = mdHeader + mdBody;
    } else {
      cleanFilename = `export_${chatName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.txt`;
      mimeType = 'text/plain';

      const headerLines = [
        '======================================================================',
        '📄 ARCHIVE DE CONVERSATION WHATSAPP — ZYBOT',
        `💬 Discussion : ${chatName}`,
        `🆔 Identifiant : ${jid}`,
        `📅 Date d'export : ${exportDate}`,
        `📊 Nombre de messages : ${messages.length}`,
        '======================================================================\n'
      ];

      const bodyLines = messages.map((m) => {
        const d = new Date(m.timestamp).toLocaleString('fr-FR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        });

        const senderTag = m.fromMe
          ? 'Valentin (Moi)'
          : (m.pushName ? `${m.pushName} (+${(m.sender || '').split('@')[0]})` : `+${(m.sender || '').split('@')[0]}`);

        const content = m.text ? m.text : '_(Média ou message sans texte)_';
        return `[${d}] ${senderTag} :\n${content}\n`;
      });

      fullContent = headerLines.concat(bodyLines).join('\n');
    }

    const fileBuffer = Buffer.from(fullContent, 'utf-8');
    const dmJid = await resolveExportDmJid({ sock, msg, jid });
    if (!dmJid) {
      await replyOrEdit(sock, jid, msg, '❌ Impossible de déterminer votre numéro pour envoyer l\'archive en message privé.');
      return;
    }

    const payload = {
      document: fileBuffer,
      mimetype: mimeType,
      fileName: cleanFilename,
      caption: `📄 *Archive ${isMarkdown ? 'Markdown (.md)' : 'texte (.txt)'} générée avec succès*\n💬 Origine : *${chatName}*\n📊 Messages : *${messages.length}*\n📅 Date : ${exportDate}`
    };

    let sentTo = dmJid;
    let sendErr = null;
    try {
      await sock.sendMessage(dmJid, payload);
    } catch (err) {
      sendErr = err;
      // Repli si l'envoi vers le numéro échoue : tentative vers le JID @lid d'origine
      const altJid = cleanDmJid(msg?.key?.participant);
      if (altJid && altJid !== dmJid) {
        try {
          await sock.sendMessage(altJid, payload);
          sentTo = altJid;
          sendErr = null;
        } catch (err2) {
          sendErr = err2;
        }
      }
    }

    if (sendErr) {
      console.error(`[Export] Échec de l'envoi du MP à ${dmJid}:`, sendErr.message);
      await replyOrEdit(sock, jid, msg, '❌ Impossible d\'envoyer l\'archive en message privé. Vérifiez que vous pouvez recevoir des MP de la part du bot, puis réessayez.');
      return;
    }

    if (String(sentTo) !== String(jid)) {
      await replyOrEdit(sock, jid, msg, `✅ Archive de *${messages.length} messages* envoyée en message privé (${isMarkdown ? '.md' : '.txt'}).`);
    }
  }
};
