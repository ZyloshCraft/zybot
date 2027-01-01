import { normalizeMessageContent, WAMessageStubType, jidNormalizedUser } from '@whiskeysockets/baileys';
import { getConfig } from '../config.js';
import { getCommand } from '../commands/index.js';
import { handleKeywordAlert } from './keywordAlert.js';
import { trackMessage } from '../services/messageStore.js';
import { hasActiveWizard, handleWizardStep } from '../services/programWizard.js';
import { handleRevokedMessage, handleEditedMessage } from '../services/antiDelete.js';
import { recordMessageSent, recordPrivateMessageReceived } from '../services/statsTracker.js';
import { trackStatus } from '../services/statusStore.js';
import { handleGroupNsfwScan } from './nsfwInterceptor.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { recordGroupMessage } from '../services/groupActivityStore.js';
import { checkAndTrackPseudo } from '../services/contactStore.js';
import { handlePseudoChange } from '../services/groupEvents.js';
import { canUserExecuteCommand, getUserTrustLevel, isMovedToCommandsGroup } from '../services/permissionStore.js';
import { handleMovedCommandInTavern } from '../services/commandsGroupRedirect.js';
import { handleGiveawayReaction } from '../services/giveawayStore.js';
import { handleGroupAntiLink } from '../services/antiLinkProtection.js';
import { recordAuditLog } from '../services/auditLogStore.js';
import { checkGroupMessageSpam, handleSpamAlert } from '../services/spamDetector.js';
import { recordMuteMessage, markMutedMemberLeft, MUTE_MAX_MESSAGES } from '../services/muteStore.js';
import { addBanRecord } from '../services/banStore.js';
import { formatShort } from '../utils/ui.js';
import { sendModerationReport, buildEvidenceRequestLine } from '../services/moderationReport.js';
import { recordWrappedMessage, recordWrappedReaction, linkWrappedIdentity } from '../services/wrappedStore.js';

export async function handleMutedUserMessage({ sock, jid, senderJid, pushName = '' }) {
  if (!jid || !jid.endsWith('@g.us') || !senderJid) return false;
  const muteState = recordMuteMessage(jid, senderJid);
  if (!muteState) return false;

  const num = muteState.number;
  const targetJid = jidNormalizedUser(senderJid);

  // Déjà auto-banni pendant ce mute (expulsion échouée par ex.) : on ignore silencieusement ses messages
  if (muteState.autoBannedAt) return true;

  if (muteState.shouldBan) {
    const reason = `Non-respect du mute (${MUTE_MAX_MESSAGES}/${MUTE_MAX_MESSAGES} messages)`;
    try {
      await sock.sendMessage(jid, {
        text: formatShort('Ban', `@${num} banni automatiquement`, [`Raison : ${reason}`]),
        mentions: [targetJid]
      });
    } catch {}
    addBanRecord({
      targetJid,
      targetNumber: num,
      targetName: pushName || muteState.name,
      reason,
      bannedByJid: muteState.mutedBy ? `${muteState.mutedBy}@s.whatsapp.net` : 'bot',
      bannedByName: muteState.mutedByName || 'Auto-Mute',
      groupJid: jid,
      groupName: ''
    });
    // Ne pas supprimer le mute : il est prolongé de 3h si le membre revient dans le groupe.
    markMutedMemberLeft(jid, num, { autoBanned: true });
    try {
      await sock.groupParticipantsUpdate(jid, [targetJid], 'remove');
    } catch (err) {
      console.error('[Mute] Erreur expulsion auto-ban:', err.message);
    }

    // Rapport dans le groupe rapport : ping du muteur + preuves du mute d'origine
    try {
      const authorJid = muteState.mutedByJid || (muteState.mutedBy ? `${muteState.mutedBy}@s.whatsapp.net` : '');
      const authorNum = authorJid ? authorJid.split('@')[0].split(':')[0].replace(/[^0-9]/g, '') : '';
      let groupName = jid;
      try {
        const meta = await getCachedGroupMetadata(sock, jid);
        if (meta?.subject) groupName = meta.subject;
      } catch {}
      const targetLabel = `${pushName || muteState.name || `+${num}`} (+${num})`;
      await sendModerationReport(sock, {
        text: `📁 *RAPPORT · BAN AUTO (MUTE)*\n${formatShort('Ban', `+${num} banni automatiquement (${reason})`, [
          `Cible : ${targetLabel}`,
          `Raison : ${reason}`,
          `Groupe : ${groupName} (${jid})`,
          `Mute d'origine : ${muteState.reason || 'Mute temporaire'}${authorNum ? ` · par @${authorNum}` : ''}`
        ])}\n${buildEvidenceRequestLine(authorNum)}`,
        mentions: authorJid ? [authorJid] : []
      });
    } catch (err) {
      console.error('[Rapport] Erreur rapport auto-ban mute:', err.message);
    }
    return true;
  }

  try {
    await sock.sendMessage(jid, {
      text: formatShort('Mute', `@${num} vous êtes mute (${muteState.count}/${MUTE_MAX_MESSAGES} msgs avant ban)`),
      mentions: [targetJid]
    });
  } catch {}
  return false;
}

/**
 * Extrait le contenu textuel d'un message WhatsApp (en déballant les messages éphémères / vue unique / modifiés)
 */
export function extractTextFromMessage(message) {
  if (!message) return '';
  const normalized = normalizeMessageContent(message) || message;
  return (
    normalized.conversation ||
    normalized.extendedTextMessage?.text ||
    normalized.imageMessage?.caption ||
    normalized.videoMessage?.caption ||
    normalized.documentMessage?.caption ||
    normalized.buttonsResponseMessage?.selectedDisplayText ||
    normalized.templateButtonReplyMessage?.selectedId ||
    normalized.editedMessage?.message?.conversation ||
    normalized.editedMessage?.message?.extendedTextMessage?.text ||
    ''
  );
}

/**
 * Vérifie si le message a été envoyé par le propriétaire du bot
 */
export function isOwnerMessage(sock, msg) {
  if (msg.key.fromMe) return true;

  const myNumber = sock.user?.id ? sock.user.id.split(':')[0] : null;
  if (!myNumber) return false;

  const senderJid = msg.key.participant || msg.key.remoteJid;
  return senderJid?.includes(myNumber);
}

/**
 * Gestionnaire principal des messages entrants
 */
export async function handleMessagesUpsert({ sock, upsert, restartClient }) {
  const { messages, type } = upsert;
  if (!messages || !messages.length) return;

  const config = getConfig();
  const prefix = config.prefix || '/';

  for (const msg of messages) {
    try {
      const protocolMessage = msg.message?.protocolMessage;

      // 1. Détection des suppressions (Anti-Delete, type 0 = REVOKE)
      if (protocolMessage && protocolMessage.type === 0) {
        const revokedKey = {
          remoteJid: protocolMessage.key?.remoteJid || msg.key.remoteJid,
          id: protocolMessage.key?.id,
          participant: protocolMessage.key?.participant || msg.key.participant,
          fromMe: protocolMessage.key?.fromMe
        };
        await handleRevokedMessage({
          sock,
          revokedKey,
          revokerKey: msg.key,
          timestamp: msg.messageTimestamp ? Number(msg.messageTimestamp) * 1000 : Date.now()
        });
        continue;
      }

      // 2. Détection des modifications (Anti-Edit, type 14 = MESSAGE_EDIT)
      if (protocolMessage && protocolMessage.type === 14) {
        const targetKey = {
          remoteJid: protocolMessage.key?.remoteJid || msg.key.remoteJid,
          id: protocolMessage.key?.id,
          participant: protocolMessage.key?.participant || msg.key.participant,
          fromMe: protocolMessage.key?.fromMe
        };
        const newRawMessage = protocolMessage.editedMessage;
        const newText = extractTextFromMessage(newRawMessage).trim();
        await handleEditedMessage({
          sock,
          targetKey,
          newText,
          newRawMessage,
          timestamp: msg.messageTimestamp ? Number(msg.messageTimestamp) * 1000 : Date.now()
        });
        continue;
      }

      // Détection des suppressions par stub WhatsApp interne
      if (msg.messageStubType === WAMessageStubType.REVOKE || msg.messageStubType === 68) {
        await handleRevokedMessage({
          sock,
          revokedKey: msg.key,
          timestamp: msg.messageTimestamp ? Number(msg.messageTimestamp) * 1000 : Date.now()
        });
        continue;
      }

      // Ignorer les messages sans contenu ou autres stubs WhatsApp internes
      if (!msg.message || msg.messageStubType) continue;

      // 3. Détection des réactions emoji (Giveaway, etc.)
      const jid = msg.key.remoteJid;
      const normalizedContent = normalizeMessageContent(msg.message);
      const reactionMessage = normalizedContent?.reactionMessage || msg.message?.reactionMessage;
      if (reactionMessage) {
        const targetMessageId = reactionMessage.key?.id;
        const reactorJid =
          msg.key.participant ||
          reactionMessage.key?.participant ||
          msg.key.remoteJid;
        const emoji = reactionMessage.text;
        if (targetMessageId && reactorJid) {
          await handleGiveawayReaction({
            sock,
            messageId: targetMessageId,
            reactorJid,
            emoji,
            pushName: msg.pushName
          });
          if (jid && jid.endsWith('@g.us')) {
            recordWrappedReaction({ groupJid: jid, senderJid: reactorJid, pushName: msg.pushName, emoji });
          }
        }
        continue;
      }

      if (!jid) continue;

      // Capture furtive des statuts/stories WhatsApp pour l'archivage (/statut)
      if (jid === 'status@broadcast') {
        trackStatus(msg, sock);
        continue;
      }

      if (jid.includes('@broadcast') || jid.endsWith('@newsletter')) continue;

      const normJid = jidNormalizedUser(jid);
      const text = extractTextFromMessage(msg.message).trim();
      const isOwner = isOwnerMessage(sock, msg);

      // Si le bot est désactivé (/off), n'autoriser que /on (et /off) par le propriétaire
      if (config.botEnabled === false) {
        if (isOwner && text.startsWith(prefix)) {
          const cmdName = text.slice(prefix.length).trim().split(/\s+/)[0]?.toLowerCase();
          if (cmdName === 'on' || cmdName === 'off') {
            const cmdObj = getCommand(cmdName);
            if (cmdObj) {
              await cmdObj.execute({ sock, msg, jid, args: [], restartClient, isOwner: true, isAdmin: true });
            }
          }
        }
        continue;
      }

      // Statistiques quotidiennes
      if (isOwner) {
        recordMessageSent();
      } else if (!jid.endsWith('@g.us')) {
        recordPrivateMessageReceived();
      }

      const senderJid = msg.key.participant || (msg.key.fromMe ? (sock.user?.lid || sock.user?.id || msg.key.remoteJid) : msg.key.remoteJid);
      if (msg.key.participant && msg.key.participantPn) {
        linkWrappedIdentity(msg.key.participant, msg.key.participantPn);
      }
      if (msg.key.senderPn && senderJid) {
        linkWrappedIdentity(senderJid, msg.key.senderPn);
      }
      if (msg.key.fromMe && sock.user?.id && sock.user?.lid) {
        linkWrappedIdentity(sock.user.id, sock.user.lid);
      }

      // Mémoriser tous les messages (pour Anti-Delete, Anti-Edit, /clear et /persoping date exacte)
      trackMessage(jid, msg.key, {
        timestamp: msg.messageTimestamp ? Number(msg.messageTimestamp) * 1000 : Date.now(),
        fromMe: msg.key.fromMe,
        text,
        sender: senderJid,
        pushName: msg.pushName,
        rawMessage: msg.message
      });

      // Traquer l'activité des membres dans les groupes avec détection Anti-Spam
      if (jid.endsWith('@g.us')) {
        let groupSubject = jid;
        try {
          const meta = await getCachedGroupMetadata(sock, jid);
          if (meta?.subject) groupSubject = meta.subject;
        } catch {}

        const msgTimestamp = msg.messageTimestamp ? Number(msg.messageTimestamp) * 1000 : Date.now();

        // Vérification Anti-Spam pour le classement
        const spamCheck = !msg.key.fromMe
          ? checkGroupMessageSpam({
              groupJid: jid,
              groupName: groupSubject,
              senderJid,
              pushName: msg.pushName,
              text,
              timestamp: msgTimestamp
            })
          : { isSpam: false };

        if (spamCheck.isSpam) {
          // Message détecté comme spam : NE PAS comptabiliser dans le classement
          // Alerter le groupe admin taverne avec la raison détaillée
          handleSpamAlert({
            sock,
            groupJid: jid,
            groupName: groupSubject,
            senderJid,
            pushName: msg.pushName,
            text,
            reason: spamCheck.reason
          }).catch((err) => console.error('[AntiSpam] Erreur alerte admintaverne:', err.message));
        } else {
          // Message légitime : comptabiliser l'activité pour le /top et le site web
          recordGroupMessage({
            groupJid: jid,
            groupName: groupSubject,
            senderJid,
            pushName: msg.pushName,
            timestamp: msgTimestamp
          });
          const wCtx =
            normalizedContent?.extendedTextMessage?.contextInfo ||
            normalizedContent?.[Object.keys(normalizedContent || {})[0]]?.contextInfo;
          const wMediaType = normalizedContent?.audioMessage
            ? 'audio'
            : normalizedContent?.stickerMessage
            ? 'sticker'
            : normalizedContent?.imageMessage
            ? 'image'
            : normalizedContent?.videoMessage
            ? 'video'
            : 'text';
          recordWrappedMessage({
            groupJid: jid,
            senderJid,
            pushName: msg.pushName,
            text,
            mediaType: wMediaType,
            audioSeconds: normalizedContent?.audioMessage?.seconds || 0,
            quotedSenderJid: wCtx?.participant || null,
            mentionedJids: wCtx?.mentionedJid || [],
            timestamp: msgTimestamp
          });
        }

        // Protection Anti-Raid / Anti-Lien pour les nouveaux arrivants (< 10 min)
        if (!msg.key.fromMe) {
          try {
            const muteBanned = await handleMutedUserMessage({ sock, jid, senderJid, pushName: msg.pushName });
            if (muteBanned) continue;
          } catch (err) {
            console.error('[Mute] Erreur non bloquante:', err.message);
          }
          try {
            const linkBlocked = await handleGroupAntiLink({ sock, msg, jid, text, senderJid });
            if (linkBlocked) continue;
          } catch (err) {
            console.error('[AntiLink] Erreur non bloquante:', err.message);
          }
        }
      }

      // Détection des changements de pseudo en temps réel
      if (msg.pushName && senderJid && !msg.key.fromMe) {
        const change = checkAndTrackPseudo(senderJid, msg.pushName);
        if (change) {
          handlePseudoChange(sock, {
            senderJid,
            oldName: change.oldName,
            newName: change.newName
          }).catch((err) => console.error('[PseudoChange] Erreur non bloquante:', err.message));
        }
      }

      // Gestion de l'auto-destruction programmée (/temp) pour vos messages dans cette discussion
      if (isOwner && config.tempChats && config.tempChats[normJid]) {
        const tempDuration = config.tempChats[normJid].durationMs;
        if (tempDuration > 0) {
          setTimeout(async () => {
            try {
              await sock.sendMessage(jid, { delete: msg.key });
            } catch (err) {}
          }, tempDuration);
        }
      }

      // Gestion de l'assistant pas-à-pas (ex: /program en mode guidé)
      const userId = msg.key.participant || msg.key.remoteJid;
      if (isOwner && hasActiveWizard(userId)) {
        const handled = await handleWizardStep({ sock, msg, jid, text, userId });
        if (handled) continue;
      }

      // Exécution des commandes (préfixe)
      if (text.startsWith(prefix)) {
        const parts = text.slice(prefix.length).trim().split(/\s+/);
        const commandName = parts[0];
        const args = parts.slice(1);

        const command = getCommand(commandName);
        if (command) {
          // 1. Le propriétaire a un accès total à toutes les commandes
          if (isOwner) {
            console.log(`[Commande] Exécution de ${prefix}${commandName} par le propriétaire`);
            recordAuditLog({
              type: 'command',
              action: `/${commandName.toLowerCase()}`,
              user: senderJid,
              pushName: msg.pushName || 'Owner',
              chatJid: jid,
              details: args.length ? `${prefix}${commandName} ${args.join(' ')}` : `${prefix}${commandName}`,
              status: 'success'
            });
            await command.execute({ sock, msg, jid, args, restartClient, isOwner: true, isAdmin: true });
            continue;
          }

          // 2. Vérification des permissions pour les membres délégués / modérateurs (Trusted ou Admins Taverne)
          const isPermitted = await canUserExecuteCommand({
            sock,
            senderJid,
            commandName,
            groupJid: jid,
            isOwner: false
          });

          if (isPermitted) {
            const trustLevel = await getUserTrustLevel({ sock, senderJid, groupJid: jid, isOwner: false });
            const hasStaffRole = trustLevel === 'modo' || trustLevel === 'admin' || trustLevel === 'owner';
            console.log(`[Commande] Exécution de ${prefix}${commandName} par un membre autorisé (${trustLevel || 'default'}, +${senderJid.split('@')[0]})`);
            recordAuditLog({
              type: 'command',
              action: `/${commandName.toLowerCase()}`,
              user: senderJid,
              pushName: msg.pushName || '',
              chatJid: jid,
              details: args.length ? `${prefix}${commandName} ${args.join(' ')}` : `${prefix}${commandName}`,
              status: 'success'
            });
            await command.execute({ sock, msg, jid, args, restartClient, isOwner: false, isAdmin: hasStaffRole, trustLevel: trustLevel || 'default' });
            continue;
          }

          // Commande membre tapée dans la Taverne alors qu'un groupe commandes est défini :
          // 1re fois -> phrase de redirection ; fois suivantes -> simple réaction emoji
          if (isMovedToCommandsGroup({ commandName, groupJid: jid, senderJid })) {
            try {
              await handleMovedCommandInTavern({ sock, msg, jid });
            } catch (err) {
              console.error('[CmdGroup] Erreur redirection commande membre:', err.message);
            }
            continue;
          }
        }
      }

      // Traitement des messages reçus d'autres personnes : Détection des alertes mots-clés et filtre Anti-NSFW
      if (!msg.key.fromMe) {
        await handleKeywordAlert({ sock, msg, jid, text });
        // Scan automatique Anti-NSFW dans les groupes administrés (en arrière-plan non-bloquant)
        handleGroupNsfwScan({ sock, msg, jid }).catch((err) => {
          console.error('[Anti-NSFW] Erreur non bloquante:', err.message);
        });
      }
    } catch (err) {
      console.error('[Handler] Erreur lors du traitement d\'un message:', err);
    }
  }
}
