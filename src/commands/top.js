import { getGroupLeaderboard, getAllGroupsActivity } from '../services/groupActivityStore.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { replyOrEdit } from '../utils/stealth.js';
import { formatLong } from '../utils/ui.js';
import { getConfig, getCommandsGroupJid } from '../config.js';

export default {
  name: 'top',
  aliases: ['classement', 'leaderboard', 'activite'],
  description: 'Affiche le classement des membres les plus actifs par nombre de messages envoyés',
  async execute({ sock, msg, jid, args, isOwner = true }) {
    if (getConfig().features?.publicTop === false) return;
    const isGroup = jid.endsWith('@g.us');

    let targetJid = jid;
    let limit = 10;
    let period = 'all';

    // Appelée depuis le groupe commandes, /top affiche le classement de la Taverne
    const commandsGroupJid = getCommandsGroupJid();
    if (isGroup && commandsGroupJid && jid === commandsGroupJid) {
      targetJid = getConfig().hub?.taverne || '120363421814868699@g.us';
    }

    // Extraire éventuelle période (week/hebdo/semaine, month/mois, all/global)
    const filteredArgs = [];
    for (const a of args) {
      const lower = a.toLowerCase();
      if (['week', 'hebdo', 'semaine', '7j'].includes(lower)) {
        period = 'week';
      } else if (['month', 'mois', 'mensuel', '30j'].includes(lower)) {
        period = 'month';
      } else if (['all', 'global', 'total'].includes(lower)) {
        period = 'all';
      } else {
        filteredArgs.push(a);
      }
    }

    // Parser les arguments (limite ou recherche de groupe réservée au propriétaire)
    if (filteredArgs.length > 0) {
      const parsedNum = parseInt(filteredArgs[0], 10);
      if (!isNaN(parsedNum) && parsedNum > 0) {
        limit = Math.min(parsedNum, 30);
      } else if (!isGroup && isOwner) {
        // En privé (propriétaire uniquement) : recherche de groupe par mot-clé
        const query = filteredArgs.join(' ').toLowerCase();
        const all = getAllGroupsActivity();
        const found = all.find(g => (g.groupName || '').toLowerCase().includes(query) || g.groupJid.includes(query));
        if (found) {
          targetJid = found.groupJid;
        } else {
          await replyOrEdit(
            sock,
            jid,
            msg,
            `⚠️ Aucun groupe trouvé correspondant à "${filteredArgs.join(' ')}".\nTapez \`/top\` directement dans un groupe ou utilisez \`/top <nom>\`.`
          );
          return;
        }
      }
    }

    if (!isGroup && targetJid === jid) {
      // Si un non-propriétaire tape /top en privé, cibler uniquement la Taverne d'Ionia (ne jamais lister les autres groupes)
      if (!isOwner) {
        targetJid = getConfig().hub?.taverne || '120363421814868699@g.us';
      } else {
        // Si on est en privé (propriétaire) et qu'aucun groupe n'est spécifié, lister les groupes actifs
        const all = getAllGroupsActivity();
      if (!all || all.length === 0) {
        await replyOrEdit(
          sock,
          jid,
          msg,
          '📊 Aucune activité de groupe enregistrée pour le moment. Les statistiques s\'incrémentent au fil des messages.'
        );
        return;
      }

      const groupItems = all.slice(0, 10).map((g, i) => `${i + 1}. *${g.groupName}* — ${g.totalMessages} msgs (${g.userCount} membres)`);
      await replyOrEdit(
        sock,
        jid,
        msg,
        formatLong({
          title: 'Activité · Groupes suivis',
          sections: [{ items: groupItems }],
          footer: 'Détails : /top <nom du groupe>'
        })
      );
      return;
      }
    }

    // Récupérer le nom à jour du groupe si possible
    let groupName = 'ce groupe';
    try {
      const meta = await getCachedGroupMetadata(sock, targetJid);
      if (meta?.subject) groupName = meta.subject;
    } catch {}

    const { totalMessages, leaderboard, weekDeltaPercent } = getGroupLeaderboard(targetJid, limit, period);
    const periodLabel = period === 'week' ? '7 derniers jours' : period === 'month' ? '30 derniers jours' : 'Global';
    const deltaPart =
      typeof weekDeltaPercent === 'number'
        ? ` (${weekDeltaPercent >= 0 ? '+' : ''}${weekDeltaPercent}% vs sem. préc.)`
        : '';

    if (!leaderboard || leaderboard.length === 0 || totalMessages === 0) {
      await replyOrEdit(
        sock,
        jid,
        msg,
        `📊 Aucune activité enregistrée pour *${groupName}* (${periodLabel}) pour le moment.`
      );
      return;
    }

    const items = leaderboard.map((user, index) => {
      const count = user.count || 0;
      const percent = totalMessages > 0 ? ((count / totalMessages) * 100).toFixed(1) : 0;
      const cleanName = user.name || `+${(user.id || '').split('@')[0]}`;
      return `${index + 1}. *${cleanName}* — ${count.toLocaleString('fr-FR')} msg (${percent}%)`;
    });

    await replyOrEdit(
      sock,
      jid,
      msg,
      formatLong({
        title: `Classement · ${groupName}`,
        subtitle: `${periodLabel} · ${(totalMessages || 0).toLocaleString('fr-FR')} messages${deltaPart}`,
        sections: [{ items }]
      })
    );
  }
};
