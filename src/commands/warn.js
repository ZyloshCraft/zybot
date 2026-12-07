import { getConfig } from '../config.js';
import { formatShort, formatLong, formatError } from '../utils/ui.js';
import { replyOrEdit, sendStealthMessage } from '../utils/stealth.js';
import { addWarn, getWarns, getAllWarnedUsers, clearWarns } from '../services/warnStore.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { findSenderByPushName } from '../services/messageStore.js';
import { searchContactByPseudo } from '../services/contactStore.js';
import { resolveHistoricMembers, applyHistoricWarns } from '../services/warnResolver.js';
import { getWarnHelpGuide } from './help.js';

export default {
  name: 'warn',
  aliases: ['av', 'avertir'],
  description: 'Gère les avertissements des membres discrètement avec alertes dans admintaverne',
  adminOnly: true,
  async execute({ sock, msg, jid, args, isOwner, isAdmin }) {
    const config = getConfig();
    const adminTaverneJid = config.groupAliases?.admintaverne || config.hub?.admintaverne || '120363424594930135@g.us';

    // Déterminer l'administrateur émetteur et son JID
    const rawAdminJid = msg.key.fromMe
      ? (msg.key.participant || sock.user?.id || msg.key.remoteJid)
      : (msg.key.participant || msg.key.remoteJid);
    const adminJid = rawAdminJid.replace(/:[0-9]+(?=@)/, '');
    const adminNum = adminJid.split('@')[0];
    const adminName = isOwner ? 'Le Propriétaire' : (msg.pushName ? `${msg.pushName} (+${adminNum})` : `+${adminNum}`);

    const isPrivate = !jid.endsWith('@g.us');
    const isModerationHub = jid === adminTaverneJid;

    // 0. /warn help (ou /warn aide / guide)
    if (args[0]?.toLowerCase() === 'help' || args[0]?.toLowerCase() === 'aide' || args[0]?.toLowerCase() === 'guide') {
      const p = config.prefix || '/';
      const guideText = getWarnHelpGuide(p);
      await replyOrEdit(sock, jid, msg, guideText);
      return;
    }

    // 1. /warn scan (ou /warn import) : Résolution et synchronisation automatique de la liste des 60 membres
    if (args[0]?.toLowerCase() === 'scan' || args[0]?.toLowerCase() === 'import' || args[0]?.toLowerCase() === 'sync') {
      const { resolved, unresolved, totalTargets } = await resolveHistoricMembers(sock, jid);
      const appliedCount = applyHistoricWarns(resolved);

      const reportText = formatLong({
        title: 'Résolution Taverne',
        subtitle: `${resolved.length}/${totalTargets} identifiés · ${appliedCount} avertissements appliqués`,
        sections: [
          {
            heading: 'Identifiés',
            items: [
              ...resolved.slice(0, 20).map((r, idx) => `${idx + 1}. *${r.pseudo}* → \`${r.resolvedId}\` (${r.count} av)`),
              ...(resolved.length > 20 ? [`_... et ${resolved.length - 20} autres_`] : [])
            ]
          },
          ...(unresolved.length > 0 ? [{
            heading: `Restants (${unresolved.length})`,
            items: unresolved.slice(0, 10).map((u) => `${u.pseudo} (${u.count} av)`)
          }] : [])
        ],
        footer: `Exécuté par @${adminNum}`
      });
      await replyOrEdit(sock, jid, msg, reportText);
      return;
    }

    // 2. /warn list ou /warn list <cible>
    if (args[0]?.toLowerCase() === 'list') {
      const subTarget = args[1];

      // Extraction d'une éventuelle mention dans contextInfo
      const msgContent = msg.message;
      const contextInfo =
        msgContent?.extendedTextMessage?.contextInfo ||
        msgContent?.[Object.keys(msgContent || {})[0]]?.contextInfo;
      const mentionedJid = contextInfo?.mentionedJid?.[0];
      const quotedSender = contextInfo?.participant;

      let targetNum = null;
      if (mentionedJid) {
        targetNum = mentionedJid.split('@')[0].split(':')[0];
      } else if (quotedSender) {
        targetNum = quotedSender.split('@')[0].split(':')[0];
      } else if (subTarget) {
        targetNum = subTarget.replace(/[^0-9]/g, '');
      }

      // Si une cible est spécifiée, afficher l'historique détaillé
      if (targetNum && targetNum.length >= 6) {
        const userWarns = getWarns(targetNum);
        if (!userWarns.length) {
          const emptyText = `ℹ️ L'utilisateur +${targetNum} n'a aucun avertissement actif.`;
          await replyOrEdit(sock, jid, msg, emptyText);
          return;
        }

        const resultText = formatLong({
          title: `Warns · +${targetNum}`,
          subtitle: `Total : ${userWarns.length} avertissement(s)`,
          sections: [{
            items: userWarns.map((w, i) => {
              const dateStr = new Date(w.timestamp).toLocaleString('fr-FR', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit'
              });
              return `${i + 1}. [${dateStr}] ${w.groupName} — "${w.reason}" (par ${w.admin})`;
            })
          }],
          footer: `Demandé par @${adminNum}`
        });
        await replyOrEdit(sock, jid, msg, resultText);
        return;
      }

      // Sinon, lister tous les membres avertis
      const allWarned = getAllWarnedUsers();
      if (!allWarned.length) {
        const emptyText = `📭 Aucun membre n'a d'avertissement actif dans la base.`;
        await replyOrEdit(sock, jid, msg, emptyText);
        return;
      }

      const fullListText = formatLong({
        title: 'Membres avertis',
        subtitle: `Total : ${allWarned.length} personne(s)`,
        sections: [{
          items: allWarned.map((item, index) => {
            const namePart = item.pushName ? ` (${item.pushName})` : '';
            const isBan = item.count >= 3 ? ' [BAN]' : '';
            return `${index + 1}. +${item.number}${namePart} — ${item.count} av${isBan}`;
          })
        }],
        footer: 'Détails : /warn list @membre · Reset : /warn del @membre'
      });
      await replyOrEdit(sock, jid, msg, fullListText);
      return;
    }

    // 3. /warn del <cible> (ou /warn clear / reset)
    if (args[0]?.toLowerCase() === 'del' || args[0]?.toLowerCase() === 'clear' || args[0]?.toLowerCase() === 'reset') {
      const msgContent = msg.message;
      const contextInfo =
        msgContent?.extendedTextMessage?.contextInfo ||
        msgContent?.[Object.keys(msgContent || {})[0]]?.contextInfo;

      let targetNum = null;
      if (contextInfo?.mentionedJid?.[0]) {
        targetNum = contextInfo.mentionedJid[0].split('@')[0].split(':')[0];
      } else if (contextInfo?.participant) {
        targetNum = contextInfo.participant.split('@')[0].split(':')[0];
      } else if (args[1]) {
        const digits = args[1].replace(/[^0-9]/g, '');
        if (digits.length >= 6) {
          targetNum = digits;
        } else {
          // Recherche par pseudo
          const found = findSenderByPushName(args[1], jid) || searchContactByPseudo(args[1]);
          if (found) targetNum = (found.sender || found.id).split('@')[0].split(':')[0];
        }
      }

      if (!targetNum || targetNum.length < 6) {
        const notFoundText = `⚠️ Erreur /warn del : Cible introuvable.\n(Demandé par @${adminNum})`;
        await replyOrEdit(sock, jid, msg, notFoundText);
        return;
      }

      const deletedCount = clearWarns(targetNum);
      const logText = formatShort('Warn · Reset', `+${targetNum} remis à zéro par @${adminNum}`, [
        `Avertissements effacés : ${deletedCount}`
      ]);

      await replyOrEdit(sock, jid, msg, logText);

      if (adminTaverneJid && adminTaverneJid !== jid) {
        try {
          await sock.sendMessage(adminTaverneJid, {
            text: logText,
            mentions: [adminJid]
          });
        } catch {}
      }

      if (config.hub?.systemNotifs && config.hub.systemNotifs !== adminTaverneJid && config.hub.systemNotifs !== jid) {
        try {
          await sock.sendMessage(config.hub.systemNotifs, {
            text: logText
          });
        } catch {}
      }
      return;
    }

    // 4. Donner un avertissement : /warn @membre [raison] ou en répondant à son message
    const msgContent = msg.message;
    const contextInfo =
      msgContent?.extendedTextMessage?.contextInfo ||
      msgContent?.[Object.keys(msgContent || {})[0]]?.contextInfo;

    let targetNum = null;
    let targetJid = null;
    let targetPushName = null;
    let reasonIndex = 0;

    if (contextInfo?.participant) {
      targetJid = contextInfo.participant.replace(/:[0-9]+(?=@)/, '');
      targetNum = targetJid.split('@')[0];
      reasonIndex = 0;
    } else if (contextInfo?.mentionedJid?.[0]) {
      targetJid = contextInfo.mentionedJid[0].replace(/:[0-9]+(?=@)/, '');
      targetNum = targetJid.split('@')[0];
      reasonIndex = 1;
    } else if (args[0]) {
      const clean = args[0].replace(/[^0-9]/g, '');
      if (clean.length >= 6) {
        targetNum = clean;
        targetJid = `${clean}@s.whatsapp.net`;
        reasonIndex = 1;
      } else {
        // Recherche par pseudo / nom d'utilisateur (ex: /warn Hugo spam)
        const searchWord = args[0].replace(/^@/, '').trim();
        const found = findSenderByPushName(searchWord, jid) || searchContactByPseudo(searchWord);
        if (found) {
          const resolved = (found.sender || found.id).replace(/:[0-9]+(?=@)/, '');
          targetJid = resolved;
          targetNum = resolved.split('@')[0];
          targetPushName = found.pushName || found.notify || found.name;
          reasonIndex = 1;
        }
      }
    }

    if (!targetNum) {
      await replyOrEdit(sock, jid, msg, formatError('Warn', `Cible "${args[0] || 'inconnue'}" introuvable. Mentionnez @membre, répondez ou indiquez un numéro/pseudo.`));
      return;
    }

    // Récupérer la raison
    const reason = args.slice(reasonIndex).join(' ').trim() || 'Non spécifiée';

    // Récupérer le nom du groupe (avec cache furtif)
    let groupName = 'Discussion';
    if (jid.endsWith('@g.us')) {
      try {
        const meta = await getCachedGroupMetadata(sock, jid);
        groupName = meta?.subject || jid;
      } catch {
        groupName = jid;
      }
    }

    // Enregistrer le warn
    const updatedWarns = addWarn(targetNum, {
      groupJid: jid,
      groupName,
      reason,
      admin: adminName,
      pushName: targetPushName
    });

    const totalWarns = updatedWarns.length;

    // Construire le récapitulatif détaillé pour admintaverne
    const adminLogText = formatLong({
      title: `Warn · +${targetNum}${targetPushName ? ` (${targetPushName})` : ''}`,
      subtitle: `${groupName} · par @${adminNum}`,
      sections: [{
        heading: `Historique (${totalWarns} avertissement${totalWarns > 1 ? 's' : ''})`,
        items: updatedWarns.map((w, idx) => {
          const dateStr = new Date(w.timestamp).toLocaleString('fr-FR', {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
          });
          return `${idx + 1}. [${dateStr}] "${w.reason}" (${w.admin})`;
        })
      }],
      footer: `Raison actuelle : ${reason}`
    });

    // Supprimer la commande uniquement si émise dans un groupe public tiers (pour garder le chat propre)
    if (!isPrivate && !isModerationHub) {
      try {
        await sock.sendMessage(jid, { delete: msg.key });
      } catch {}
    }

    // Envoyer le message public d'avertissement avec mentions @membre et @modo
    const publicWarnText = `@${targetNum} a été averti pour ${reason} par @${adminNum}`;
    const mentions = [...new Set([targetJid, adminJid].filter(Boolean))];
    await sendStealthMessage(sock, jid, {
      text: publicWarnText,
      mentions
    });

    // 1. Envoyer dans admintaverne avec MENTION de l'admin émetteur (@adminNum)
    if (config.notifications?.warnAlerts !== false) {
      try {
        await sock.sendMessage(adminTaverneJid, {
          text: adminLogText,
          mentions: [adminJid]
        });
      } catch (err) {
        console.error('[Warn] Erreur envoi dans admintaverne:', err.message);
      }
    }

    // 2. Envoyer dans notifds (si différent)
    if (config.hub?.systemNotifs && config.hub.systemNotifs !== adminTaverneJid) {
      try {
        await sock.sendMessage(config.hub.systemNotifs, {
          text: adminLogText
        });
      } catch (err) {}
    }

  }
};
