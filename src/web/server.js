import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { jidNormalizedUser } from '@whiskeysockets/baileys';
import { getConfig, updateConfig, updateWebPasswords } from '../config.js';
import { getConnectionState, getActiveSocket, clearAuthAndReconnect, refreshQrConnection } from '../client.js';
import { getAllWarnedUsers, getWarns, addWarn, clearWarns, deleteSingleWarn } from '../services/warnStore.js';
import { getAllContacts, getContact } from '../services/contactStore.js';
import { HISTORIC_TARGETS, resolveHistoricMembers, applyHistoricWarns } from '../services/warnResolver.js';
import { getAllGroupsActivity, getGroupLeaderboard, computePeakHour } from '../services/groupActivityStore.js';
import {
  getAllPermissions,
  addTrustedUser,
  removeTrustedUser,
  revokeUser,
  unrevokeUser,
  setRoleCommandsConfig,
  toggleRoleCommand,
  getRoleCommandsConfig
} from '../services/permissionStore.js';
import { getAllCommands } from '../commands/index.js';
import { getAllGiveaways, finishGiveaway, rerollGiveaway, createGiveaway, deleteGiveaway } from '../services/giveawayStore.js';
import { getAllPersopings, deletePersoping, updatePersoping } from '../services/persopingStore.js';
import { getAntiRaidData, clearMemberAntiRaid } from '../services/antiLinkProtection.js';
import { getInterceptedMessages, clearInterceptedMessages } from '../services/antiDeleteStore.js';
import { getTacosCount, setTacosCount, getAllTacos } from '../commands/tacos.js';
import { getAuditLogs, clearAuditLogs, recordAuditLog } from '../services/auditLogStore.js';
import { getCandidateModels } from '../services/geminiService.js';
import { getSystemMetrics, getPm2Logs as getBtopPm2Logs, restartPm2Zybot } from '../services/systemMonitor.js';
import { getStorageBreakdown, purgeStorageCategory } from '../services/storageMonitor.js';
import { searchMessageHistory } from '../services/messageStore.js';
import { getActiveMutesForNumber, removeMute } from '../services/muteStore.js';
import { getMemberNotes, addMemberNote, deleteMemberNote } from '../services/memberNotesStore.js';
import {
  listScheduledMessages,
  addScheduledMessage,
  removeScheduledMessage,
  forceSendScheduledMessage,
  getScheduledMessage,
  parseScheduledTime
} from '../services/scheduler.js';
import {
  createBackupBuffer,
  restoreBackupFromZip
} from '../services/backupService.js';
import {
  listMacros,
  getMacro,
  upsertMacro,
  deleteMacro
} from '../services/macroStore.js';
import {
  listAllStatusesDetailed,
  getStatusById,
  cacheStatusMedia
} from '../services/statusStore.js';
import { getAllBans, deleteBanRecord, removeBanByNumber } from '../services/banStore.js';
import { getApiUsageStats, resetApiUsageStats } from '../services/apiUsageStore.js';
import { getUserWrapped, getGlobalWrapped, isWrappedUnlocked } from '../services/wrappedStore.js';

// Cache des groupes WhatsApp pour éviter le spam de requêtes Baileys
let groupsParticipatingCache = { data: null, timestamp: 0 };
const GROUPS_CACHE_TTL_MS = 60 * 1000; // 60 secondes

async function getEnrichedGroups() {
  const sock = getActiveSocket();
  const now = Date.now();
  let participating = {};

  if (sock && typeof sock.groupFetchAllParticipating === 'function') {
    if (groupsParticipatingCache.data && (now - groupsParticipatingCache.timestamp < GROUPS_CACHE_TTL_MS)) {
      participating = groupsParticipatingCache.data;
    } else {
      try {
        participating = await sock.groupFetchAllParticipating();
        groupsParticipatingCache = { data: participating, timestamp: now };
      } catch (err) {
        console.warn('[Server] Échec groupFetchAllParticipating:', err.message);
        participating = groupsParticipatingCache.data || {};
      }
    }
  }

  const activityList = getAllGroupsActivity();
  const activityMap = new Map();
  for (const item of activityList) {
    activityMap.set(item.groupJid, item);
  }

  const result = [];
  const handledJids = new Set();

  // 1. Ajouter tous les groupes participants récupérés de WhatsApp
  for (const [jid, groupData] of Object.entries(participating || {})) {
    handledJids.add(jid);
    const act = activityMap.get(jid);
    const totalMessages = act ? act.totalMessages : 0;
    const topUsers = act && act.topUsers ? act.topUsers.map(u => ({
      id: u.id || '',
      name: u.name && !u.name.startsWith('+') ? u.name : (u.id ? `+${u.id.split('@')[0].split(':')[0]}` : 'Membre'),
      count: u.count || 0
    })) : [];

    result.push({
      jid,
      groupJid: jid,
      name: groupData.subject || act?.groupName || jid,
      groupName: groupData.subject || act?.groupName || jid,
      participantCount: Array.isArray(groupData.participants) ? groupData.participants.length : 0,
      userCount: Array.isArray(groupData.participants) ? groupData.participants.length : (act ? act.userCount : 0),
      messageCount: totalMessages,
      totalMessages,
      lastUpdate: act ? act.lastUpdate : null,
      topSpeakers: topUsers.slice(0, 5),
      topUsers: topUsers.slice(0, 5),
      hourlyActivity: act?.hourlyActivity || Array(24).fill(0),
      peakInfo: act?.peakInfo || { peakHour: null, peakCount: 0, formatted: 'Calme' }
    });
  }

  // 2. Ajouter les groupes qui ont de l'activité enregistrée mais qui ne sont pas dans participating
  for (const act of activityList) {
    if (!handledJids.has(act.groupJid)) {
      const topUsers = act.topUsers ? act.topUsers.map(u => ({
        id: u.id || '',
        name: u.name && !u.name.startsWith('+') ? u.name : (u.id ? `+${u.id.split('@')[0].split(':')[0]}` : 'Membre'),
        count: u.count || 0
      })) : [];

      result.push({
        jid: act.groupJid,
        groupJid: act.groupJid,
        name: act.groupName && act.groupName !== act.groupJid ? act.groupName : act.groupJid,
        groupName: act.groupName && act.groupName !== act.groupJid ? act.groupName : act.groupJid,
        participantCount: act.userCount || 0,
        userCount: act.userCount || 0,
        messageCount: act.totalMessages || 0,
        totalMessages: act.totalMessages || 0,
        lastUpdate: act.lastUpdate || null,
        topSpeakers: topUsers.slice(0, 5),
        topUsers: topUsers.slice(0, 5),
        hourlyActivity: act.hourlyActivity || Array(24).fill(0),
        peakInfo: act.peakInfo || { peakHour: null, peakCount: 0, formatted: 'Calme' }
      });
    }
  }

  // Trier par messages décroissants puis par nom
  result.sort((a, b) => (b.messageCount - a.messageCount) || a.name.localeCompare(b.name));
  return result;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, 'public');

// Sessions actives en mémoire : token => { createdAt, expiresAt }
const activeSessions = new Map();
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours

// Rate limiting login : ip => { attempts: number, lockUntil: number }
const loginRateLimit = new Map();

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function parseCookies(req) {
  const list = {};
  const rc = req.headers.cookie;
  if (rc) {
    rc.split(';').forEach((cookie) => {
      const parts = cookie.split('=');
      const key = (parts.shift() || '').trim();
      if (!key) return;
      const rawVal = parts.join('=');
      try {
        list[key] = decodeURIComponent(rawVal);
      } catch {
        list[key] = rawVal;
      }
    });
  }
  return list;
}

function getSession(req) {
  let token = null;
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else {
    const cookies = parseCookies(req);
    token = cookies.zybot_token;
  }
  if (!token) return null;
  const session = activeSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    return null;
  }
  return session;
}

function isTokenValid(token) {
  if (!token) return false;
  const session = activeSessions.get(token);
  if (!session) return false;
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

function isAuthenticated(req) {
  const session = getSession(req);
  if (session) return true;
  const setupCode = req.headers['x-setup-code'] || '';
  return setupCode === '666';
}

function isSuperAdmin(req) {
  const session = getSession(req);
  return !!(session && session.role === 'superadmin');
}

function isSetupAuthorized(req, parsedUrl) {
  if (isSuperAdmin(req)) return true;
  const code = req.headers['x-setup-code'] || parsedUrl?.searchParams?.get('code') || '';
  return code === '666';
}

function sendJson(res, statusCode, data, headers = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    ...headers
  });
  res.end(JSON.stringify(data));
}

function parseJsonBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > maxBytes) {
        req.destroy();
        reject(new Error('Payload trop volumineux'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(new Error('Format JSON invalide'));
      }
    });
    req.on('error', reject);
  });
}

function getPm2Logs(maxLines = 100) {
  const homedir = os.homedir();
  const outLogPath = path.join(homedir, '.pm2/logs/zybot-out.log');
  const errLogPath = path.join(homedir, '.pm2/logs/zybot-error.log');

  const readTail = (filePath, count) => {
    try {
      if (!fs.existsSync(filePath)) return [];
      const content = fs.readFileSync(filePath, 'utf-8');
      const lines = content.split('\n').filter(Boolean);
      return lines.slice(-count);
    } catch {
      return [];
    }
  };

  const outLines = readTail(outLogPath, maxLines).map((l) => ({ type: 'out', text: l }));
  const errLines = readTail(errLogPath, maxLines).map((l) => ({ type: 'error', text: l }));

  return {
    out: outLines,
    error: errLines,
    combined: [...outLines, ...errLines].slice(-maxLines * 2)
  };
}

let serverInstance = null;

export function startWebServer(customPort = null) {
  const config = getConfig();
  const webConfig = config.web || {};

  if (webConfig.enabled === false) {
    console.log('🌐 WebGUI désactivée dans la configuration (web.enabled = false).');
    return null;
  }

  const port = customPort || webConfig.port || 3050;
  const host = '0.0.0.0';

  if (serverInstance) {
    return serverInstance;
  }

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const rawPathname = parsedUrl.pathname;
    let pathname = rawPathname;
    const method = req.method;
    const ip = getClientIp(req);

    // Support du reverse proxy /bot/*
    const hadBotPrefix = pathname === '/bot' || pathname.startsWith('/bot/');
    if (pathname === '/bot') pathname = '/';
    else if (pathname.startsWith('/bot/')) pathname = pathname.slice(4);

    // Normalisation du chemin
    if (pathname.endsWith('/') && pathname.length > 1) {
      pathname = pathname.slice(0, -1);
    }

    // CORS headers pour flexibilité locale
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      // POST /api/internal/notify-owner : Permet à une autre instance locale (ex: port 3051) d'envoyer un DM privé à Valentin
      if (pathname === '/api/internal/notify-owner' && method === 'POST') {
        const isLocal = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
        if (!isLocal) return sendJson(res, 403, { error: 'Localhost uniquement.' });
        const body = await parseJsonBody(req);
        const sock = getActiveSocket();
        if (sock?.user?.id && body.text) {
          const ownerJid = `${sock.user.id.split('@')[0].split(':')[0]}@s.whatsapp.net`;
          await sock.sendMessage(ownerJid, { text: String(body.text) });
        }
        return sendJson(res, 200, { success: true });
      }

      // ══════════════════════════════════════════════
      // ROUTES D'AUTHENTIFICATION (PUBLIQUES)
      // ══════════════════════════════════════════════

      // 1. POST /api/auth/login & POST /api/superadmin/login
      if ((pathname === '/api/auth/login' || pathname === '/api/superadmin/login') && method === 'POST') {
        const rate = loginRateLimit.get(ip) || { attempts: 0, lockUntil: 0 };
        if (Date.now() < rate.lockUntil) {
          const remainingSec = Math.ceil((rate.lockUntil - Date.now()) / 1000);
          return sendJson(res, 429, {
            error: `Trop de tentatives. Veuillez patienter ${remainingSec} secondes.`
          });
        }

        const body = await parseJsonBody(req);
        const inputPassword = body.password || '';
        const currentConfig = getConfig();
        const superadminPassword = currentConfig.web?.superadminPassword || 'Jevaisencore-2020';
        const adminPassword = currentConfig.web?.password || 'Nexoria2026';

        let role = null;
        if (inputPassword === superadminPassword) {
          role = 'superadmin';
        } else if (inputPassword === adminPassword && pathname !== '/api/superadmin/login') {
          role = 'admin';
        }

        if (role) {
          recordAuditLog({
            type: 'security',
            action: role === 'superadmin' ? 'LOGIN_SUPERADMIN_SUCCESS' : 'LOGIN_ADMIN_SUCCESS',
            user: `IP: ${ip}`,
            details: `Connexion WebGUI (${role})`,
            status: 'success'
          });

          // Réinitialiser le compteur de tentatives
          loginRateLimit.delete(ip);

          const token = crypto.randomBytes(32).toString('hex');
          const expiresAt = Date.now() + SESSION_DURATION_MS;
          activeSessions.set(token, { createdAt: Date.now(), expiresAt, ip, role });

          // Cookie HttpOnly sécurisé
          const cookieHeader = `zybot_token=${token}; Path=/; Max-Age=${SESSION_DURATION_MS / 1000}; HttpOnly; SameSite=Lax`;

          return sendJson(res, 200, {
            success: true,
            token,
            role,
            isSuperAdmin: role === 'superadmin'
          }, { 'Set-Cookie': cookieHeader });
        } else {
          recordAuditLog({
            type: 'security',
            action: 'LOGIN_FAILED',
            user: `IP: ${ip}`,
            details: `Échec mot de passe sur ${pathname}`,
            status: 'warning'
          });

          rate.attempts = (rate.attempts || 0) + 1;
          if (rate.attempts >= 5) {
            rate.lockUntil = Date.now() + 10 * 60 * 1000; // 10 minutes de ban
          }
          loginRateLimit.set(ip, rate);

          return sendJson(res, 401, {
            error: 'Mot de passe incorrect.',
            remainingAttempts: Math.max(0, 5 - rate.attempts)
          });
        }
      }

      // 2. GET /api/auth/check
      if (pathname === '/api/auth/check' && method === 'GET') {
        const session = getSession(req);
        return sendJson(res, 200, {
          authenticated: !!session,
          role: session ? session.role : null,
          isSuperAdmin: session ? session.role === 'superadmin' : false
        });
      }

      // 3. POST /api/auth/logout
      if (pathname === '/api/auth/logout' && method === 'POST') {
        const authHeader = req.headers['authorization'];
        if (authHeader && authHeader.startsWith('Bearer ')) {
          activeSessions.delete(authHeader.substring(7).trim());
        }
        const cookies = parseCookies(req);
        if (cookies.zybot_token) {
          activeSessions.delete(cookies.zybot_token);
        }
        return sendJson(res, 200, { success: true }, {
          'Set-Cookie': 'zybot_token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax'
        });
      }

function formatPhoneNumber(num) {
  if (!num) return '';
  const clean = String(num).replace(/[^0-9]/g, '');
  // Format international français: 33 6/7 XX XX XX XX -> +33 X XX XX XX XX
  if (clean.startsWith('33') && (clean.length === 11 || clean.length === 12)) {
    const prefix = clean.slice(0, 2);
    const mobile = clean.slice(2, 3);
    const rest = clean.slice(3);
    const pairs = rest.match(/.{1,2}/g)?.join(' ') || rest;
    return `+${prefix} ${mobile} ${pairs}`;
  }
  if (clean.startsWith('0') && clean.length === 10) {
    const mobile = clean.slice(1, 2);
    const rest = clean.slice(2);
    const pairs = rest.match(/.{1,2}/g)?.join(' ') || rest;
    return `+33 ${mobile} ${pairs}`;
  }
  if (clean.length > 6) {
    const first3 = clean.slice(0, 3);
    const rest = clean.slice(3);
    const pairs = rest.match(/.{1,2}/g)?.join(' ') || rest;
    return `+${first3} ${pairs}`;
  }
  return `+${clean}`;
}

      // 3. GET /api/public/top-taverne ou /api/public/top : Consultation publique du Top 50 Activité Taverne d'Ionia
      if ((pathname === '/api/public/top-taverne' || pathname === '/api/public/top') && method === 'GET') {
        const TAVERNE_GROUP_JID = '120363421814868699@g.us';
        const TAVERNE_GROUP_NAME = "Taverne d'Ionia";
        const rawPeriod = (parsedUrl.searchParams.get('period') || 'all').toLowerCase();
        const period = ['week', 'month', 'all'].includes(rawPeriod) ? rawPeriod : 'all';

        const groupData = getGroupLeaderboard(TAVERNE_GROUP_JID, 50, period);
        const totalMessages = groupData.totalMessages || 0;
        const hourly = (groupData.hourlyActivity && groupData.hourlyActivity.length === 24)
          ? groupData.hourlyActivity
          : Array(24).fill(0);
        const peakInfo = groupData.peakInfo || { peakHour: null, peakCount: 0, formatted: 'Calme' };

        const allGroupInfo = getAllGroupsActivity().find(g => g.groupJid === TAVERNE_GROUP_JID);
        const totalUsersCount = allGroupInfo ? allGroupInfo.userCount : (groupData.leaderboard || []).length;

        const maxSpeakerCount = Math.max(1, groupData.leaderboard?.[0]?.count || 1);

        const top50 = (groupData.leaderboard || []).map((u, idx) => {
          const count = u.count || 0;
          const rawId = u.id || '';
          const cleanNum = rawId.split('@')[0].split(':')[0];
          const isLid = rawId.endsWith('@lid');

          // Enrichir avec contactStore si disponible
          const contact = getContact(cleanNum) || getContact(rawId);
          let name = u.name;
          if ((!name || name.startsWith('+') || name === rawId || name === cleanNum) && contact) {
            name = contact.notify || contact.name || name;
          }
          if (!name || name === rawId || name === cleanNum) {
            name = isLid ? 'Membre Taverne' : (formatPhoneNumber(cleanNum) || 'Membre');
          }

          let formattedNumber = '';
          if (isLid) {
            formattedNumber = `LID: ${cleanNum}`;
          } else if (cleanNum) {
            formattedNumber = formatPhoneNumber(cleanNum);
          }

          const sharePercent = totalMessages > 0 ? (count / totalMessages) * 100 : 0;
          const barWidthPercent = Math.min(100, Math.round((count / maxSpeakerCount) * 100));

          return {
            rank: idx + 1,
            id: rawId,
            number: cleanNum,
            formattedNumber,
            name,
            count,
            percentage: `${sharePercent.toFixed(1)}%`,
            share: Math.round(sharePercent * 10) / 10,
            barWidth: barWidthPercent,
            lastSeen: u.lastSeen || null
          };
        });

        const top3Count = top50.slice(0, 3).reduce((acc, u) => acc + (u.count || 0), 0);
        const top3Share = totalMessages > 0 ? ((top3Count / totalMessages) * 100).toFixed(1) : '0';

        // Courbe horaire dynamique sur les 15 derniers jours (pour qu'elle reflète l'activité récente)
        let dynamicHourly = hourly;
        let dynamicPeak = peakInfo;
        try {
          const hist = searchMessageHistory({ groupJid: TAVERNE_GROUP_JID, limit: 50000 });
          if (hist?.items?.length > 0) {
            const h15 = Array(24).fill(0);
            for (const m of hist.items) {
              if (m.timestamp) h15[new Date(m.timestamp).getHours()] += 1;
            }
            dynamicHourly = h15;
            dynamicPeak = computePeakHour(h15);
          }
        } catch {}

        return sendJson(res, 200, {
          success: true,
          period,
          groupJid: TAVERNE_GROUP_JID,
          groupName: (groupData.groupName && groupData.groupName !== TAVERNE_GROUP_JID) ? groupData.groupName : TAVERNE_GROUP_NAME,
          totalMessages,
          userCount: totalUsersCount,
          topCount: top50.length,
          top3Share: `${top3Share}%`,
          hourlyActivity: dynamicHourly,
          peakInfo: dynamicPeak,
          top: top50
        });
      }

      // GET /wrapped et /wrapped/:num : Page Stories Wrapped 2026
      if ((pathname === '/wrapped' || pathname.startsWith('/wrapped/')) && method === 'GET') {
        const html = fs.readFileSync(path.join(PUBLIC_DIR, 'wrapped.html'), 'utf-8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }

      // GET /api/public/wrapped/:num : Données personnelles Wrapped
      if (pathname === '/api/public/wrapped' && method === 'GET') {
        return sendJson(res, 400, { success: false, error: 'Numéro de membre requis.' });
      }
      if (pathname.startsWith('/api/public/wrapped/') && method === 'GET') {
        const rawTarget = decodeURIComponent(pathname.slice('/api/public/wrapped/'.length));
        const target = rawTarget.replace(/\/admin$/i, '');
        const preview = parsedUrl.searchParams.get('preview') === '1';
        const adminCode = parsedUrl.searchParams.get('code') || '';
        const isGlobalTarget = target.toLowerCase() === 'global';
        if (!isWrappedUnlocked()) {
          if (isGlobalTarget) {
            if (adminCode !== '666') {
              return sendJson(res, 403, { success: false, needCode: true, error: 'Le Wrapped Global 2026 sera débloqué le 1er janvier 2027.' });
            }
          } else if (!preview) {
            return sendJson(res, 403, { success: false, error: 'Le Wrapped 2026 sera débloqué le 1er janvier 2027.' });
          }
        }
        if (isGlobalTarget) {
          return sendJson(res, 200, { success: true, isGlobal: true, global: getGlobalWrapped() });
        }
        const wrapped = getUserWrapped(target);
        if (!wrapped) {
          return sendJson(res, 404, { success: false, error: 'Membre introuvable.' });
        }
        return sendJson(res, 200, { success: true, wrapped });
      }

      // 3.5 GET /api/public/bans : Liste publique des membres bannis avec raison & auteur
      if (pathname === '/api/public/bans' && method === 'GET') {
        const list = getAllBans().map((b) => ({
          id: b.id,
          number: b.number,
          formattedNumber: b.number ? formatPhoneNumber(b.number) : '',
          name: b.name || 'Membre',
          reason: b.reason || 'Aucune raison précisée',
          bannedByName: b.bannedByName || 'Modération',
          groupName: b.groupName || "Taverne d'Ionia",
          timestamp: b.timestamp
        }));
        return sendJson(res, 200, { success: true, count: list.length, bans: list });
      }

      // 4. GET /api/public/warns : Consultation publique du casier communautaire
      if (pathname === '/api/public/warns' && method === 'GET') {
        const users = getAllWarnedUsers();
        const publicList = users.map((u) => {
          const count = u.count || 0;
          const userWarns = getWarns(u.number);
          let status = `${count} avertissement${count > 1 ? 's' : ''}`;
          if (count >= 3) status = 'BAN (3+)';
          return {
            number: u.number,
            formattedNumber: formatPhoneNumber(u.number),
            pseudo: u.pushName || 'Membre Taverne',
            count,
            status,
            warns: userWarns.map((w, idx) => ({
              index: idx + 1,
              id: w.id || `W_${idx + 1}`,
              date: w.date || (w.timestamp ? new Date(w.timestamp).toLocaleString('fr-FR') : 'Date inconnue'),
              reason: w.reason || 'Non spécifiée',
              groupName: w.groupName || 'Taverne'
            }))
          };
        });
        publicList.sort((a, b) => b.count - a.count);
        return sendJson(res, 200, { success: true, count: publicList.length, users: publicList });
      }

      // ══════════════════════════════════════════════
      // VÉRIFICATION D'AUTHENTIFICATION SUR TOUTES LES AUTRES ROUTES API
      // ══════════════════════════════════════════════
      if (pathname.startsWith('/api/')) {
        if (!isAuthenticated(req)) {
          return sendJson(res, 401, { error: 'Accès non autorisé. Veuillez vous connecter.' });
        }
      }

      // SÉCURITÉ SUPERADMIN : Les routes /api/permissions et /api/superadmin sont strictement réservées au SuperAdmin
      if (pathname.startsWith('/api/permissions') || pathname.startsWith('/api/superadmin')) {
        if (!isSuperAdmin(req)) {
          return sendJson(res, 403, { error: 'Accès réservé au SuperAdmin.' });
        }
      }

      // ══════════════════════════════════════════════
      // ROUTES API PROTÉGÉES
      // ══════════════════════════════════════════════

      // GET /api/status : Métriques & Statut du bot
      if (pathname === '/api/status' && method === 'GET') {
        const conn = getConnectionState();
        const cfg = getConfig();
        const allWarns = getAllWarnedUsers();
        const mem = process.memoryUsage();

        const totalWarnCount = allWarns.reduce((sum, u) => sum + (u.count || 0), 0);

        return sendJson(res, 200, {
          bot: {
            name: 'ZyBot',
            version: '1.27.0',
            uptime: Math.floor(process.uptime()),
            status: conn.status,
            phone: conn.phone,
            pushName: conn.pushName,
            connectedAt: conn.connectedAt,
            qr: conn.qr || null
          },
          system: {
            platform: os.platform(),
            hostname: os.hostname(),
            freeMemMb: Math.round(os.freemem() / (1024 * 1024)),
            totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
            processMemMb: Math.round(mem.rss / (1024 * 1024))
          },
          stats: {
            warnedUsersCount: allWarns.length,
            totalWarnCount,
            stealth: cfg.stealth?.enabled ?? true,
            dnd: cfg.dnd?.enabled ?? true,
            alerts: cfg.alerts?.enabled ?? true
          }
        });
      }

      // GET /api/groups ou /api/groups/activity : Leaderboard et métadonnées WhatsApp en direct
      if ((pathname === '/api/groups' || pathname === '/api/groups/activity') && method === 'GET') {
        const groups = await getEnrichedGroups();
        return sendJson(res, 200, { success: true, count: groups.length, groups });
      }

      // GET / POST /api/welcome : Message de bienvenue Taverne (accessible Panel Admin & SuperAdmin)
      if (pathname === '/api/welcome' && method === 'GET') {
        const cfg = getConfig();
        const welcome = cfg.welcome || {
          enabled: true,
          groupJid: '120363421814868699@g.us',
          message: "Bienvenue sur la Taverne d'Ionia, {mention} ! 👋 N'hésite pas à lire les règles disponibles dans la description du groupe."
        };
        return sendJson(res, 200, { success: true, welcome });
      }

      // POST /api/welcome : Message de bienvenue Taverne
      if (pathname === '/api/welcome' && method === 'POST') {
        const body = await parseJsonBody(req);
        const currentCfg = getConfig();
        const prev = currentCfg.welcome || {};
        const nextWelcome = {
          enabled: typeof body.enabled === 'boolean' ? body.enabled : (prev.enabled ?? true),
          groupJid: body.groupJid || prev.groupJid || '120363421814868699@g.us',
          message: typeof body.message === 'string' && body.message.trim()
            ? body.message.trim()
            : (prev.message || "Bienvenue sur la Taverne d'Ionia, {mention} ! 👋 N'hésite pas à lire les règles disponibles dans la description du groupe.")
        };
        updateConfig((cur) => ({ ...cur, welcome: nextWelcome }));
        recordAuditLog({
          action: 'WELCOME_CONFIG_UPDATED',
          actor: 'Admin',
          details: `Bienvenue Taverne ${nextWelcome.enabled ? 'activé' : 'désactivé'}`
        });
        return sendJson(res, 200, { success: true, welcome: nextWelcome });
      }

      // GET /api/bans : Liste des membres bannis (Admin/SuperAdmin)
      if (pathname === '/api/bans' && method === 'GET') {
        const list = getAllBans().map((b) => ({
          id: b.id,
          targetJid: b.targetJid || (b.number ? `${b.number}@s.whatsapp.net` : ''),
          number: b.number || '',
          formattedNumber: b.number ? formatPhoneNumber(b.number) : '',
          name: b.name || 'Membre',
          reason: b.reason || 'Aucune raison précisée',
          bannedByName: b.bannedByName || 'Modération',
          bannedByNumber: b.bannedByNumber || '',
          groupJid: b.groupJid || '',
          groupName: b.groupName || "Taverne d'Ionia",
          timestamp: b.timestamp
        }));
        return sendJson(res, 200, { success: true, count: list.length, bans: list });
      }

      // POST /api/bans/unban : Débannit un membre (retire du casier + tente réintégration WhatsApp)
      if (pathname === '/api/bans/unban' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { id, number, targetJid, groupJid } = body;
        if (!id && !number) return sendJson(res, 400, { error: 'ID ou numéro requis.' });

        let removed = false;
        if (id) removed = deleteBanRecord(id);
        if (number) {
          const count = removeBanByNumber(number);
          if (count > 0) removed = true;
        }

        let readded = false;
        let whatsappMessage = 'Retiré du casier des bans.';
        const cfg = getConfig();
        const targetGroup = groupJid || cfg.hub?.taverne || '120363421814868699@g.us';
        const cleanNum = String(number || targetJid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
        const cleanJid = targetJid || (cleanNum ? `${cleanNum}@s.whatsapp.net` : '');

        const sock = getActiveSocket();
        if (sock && cleanJid && targetGroup.endsWith('@g.us')) {
          try {
            const resAdd = await sock.groupParticipantsUpdate(targetGroup, [cleanJid], 'add');
            const status = Array.isArray(resAdd) ? String(resAdd[0]?.status || '') : '';
            if (!status || status === '200') {
              readded = true;
              whatsappMessage = 'Membre débanni et réintégré au groupe.';
            } else if (status === '403' || status === '408') {
              whatsappMessage = 'Débanni du casier (réglages privés : invitation manuelle requise).';
            }
          } catch {
            whatsappMessage = 'Débanni du casier (ajout WhatsApp impossible ou déjà hors groupe).';
          }
        }

        recordAuditLog({
          type: 'moderation',
          action: 'UNBAN_WEB',
          user: req.adminRole || 'admin',
          chatJid: targetGroup,
          details: `Unban WebGUI +${cleanNum || id} (réintégré: ${readded})`,
          status: 'success'
        });

        return sendJson(res, 200, { success: true, removed, readded, message: whatsappMessage });
      }

      // POST /api/bans/delete : Supprimer une entrée de l'historique des bannis (Admin/SuperAdmin)
      if (pathname === '/api/bans/delete' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { id } = body;
        if (!id) return sendJson(res, 400, { error: 'ID requis.' });
        const ok = deleteBanRecord(id);
        return sendJson(res, 200, { success: ok });
      }

      // GET /api/permissions : Liste des membres autorisés, révoqués et matrice commandes par rôle
      if (pathname === '/api/permissions' && method === 'GET') {
        const commands = getAllCommands()
          .map(c => ({
            name: c.name,
            aliases: Array.isArray(c.aliases) ? c.aliases : [],
            description: c.description || '',
            adminOnly: !!c.adminOnly
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        const allNames = commands.map(c => c.name);
        const perms = getAllPermissions(allNames);
        return sendJson(res, 200, { success: true, ...perms, commands });
      }

      // POST /api/permissions/commands : Activer/désactiver une commande pour un rôle ou sauvegarder la matrice
      if (pathname === '/api/permissions/commands' && method === 'POST') {
        const body = await parseJsonBody(req);
        const allNames = getAllCommands().map(c => c.name);
        if (body.role && body.command !== undefined && typeof body.enabled === 'boolean') {
          const ok = toggleRoleCommand(body.role, body.command, body.enabled, allNames);
          if (!ok) return sendJson(res, 400, { error: 'Rôle ou commande invalide.' });
          return sendJson(res, 200, { success: true, roleCommands: getRoleCommandsConfig(allNames) });
        }
        if (body.roleCommands) {
          const ok = setRoleCommandsConfig(body.roleCommands);
          if (!ok) return sendJson(res, 400, { error: 'Configuration invalide.' });
          return sendJson(res, 200, { success: true, roleCommands: getRoleCommandsConfig(allNames) });
        }
        return sendJson(res, 400, { error: 'Paramètres manquants.' });
      }

      // POST /api/permissions/trust : Accorder la permission (modo ou admin)
      if (pathname === '/api/permissions/trust' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { target, name, role } = body;
        if (!target) return sendJson(res, 400, { error: 'Cible requise.' });
        const ok = addTrustedUser({ target, name, role: role || 'modo' });
        return sendJson(res, 200, { success: ok });
      }

      // POST /api/permissions/untrust : Révoquer l'accès
      if (pathname === '/api/permissions/untrust' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { target, name } = body;
        if (!target) return sendJson(res, 400, { error: 'Cible requise.' });
        const ok = revokeUser({ target, name });
        return sendJson(res, 200, { success: ok });
      }

      // POST /api/permissions/remove : Supprimer des listes
      if (pathname === '/api/permissions/remove' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { target } = body;
        if (!target) return sendJson(res, 400, { error: 'Cible requise.' });
        removeTrustedUser(target);
        unrevokeUser(target);
        return sendJson(res, 200, { success: true });
      }

      // ══════════════════════════════════════════════
      // ROUTES SUPERADMIN (GESTION AVANCÉE DU BOT)
      // ══════════════════════════════════════════════

      // 1. Notifications Hub
      if (pathname === '/api/superadmin/notifications' && method === 'GET') {
        const cfg = getConfig();
        const targetGroup = cfg.hub?.systemNotifs || cfg.hub?.alerts || cfg.hub?.admintaverne || '';
        return sendJson(res, 200, {
          success: true,
          targetGroup,
          hub: cfg.hub || {},
          notifications: cfg.notifications || {
            groupEvents: true,
            pseudoChanges: true,
            antiDelete: true,
            antiEdit: true,
            keywordAlerts: true,
            dailyRecap: true,
            antiLink: true
          }
        });
      }

      if (pathname === '/api/superadmin/notifications' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { targetGroup, ...notifs } = body;
        const updated = updateConfig((cur) => {
          const next = { ...cur };
          if (notifs && Object.keys(notifs).length > 0) {
            next.notifications = {
              ...(cur.notifications || {}),
              ...notifs
            };
          }
          if (targetGroup) {
            next.hub = {
              ...(cur.hub || {}),
              systemNotifs: targetGroup,
              alerts: targetGroup,
              admintaverne: targetGroup
            };
          }
          return next;
        });
        return sendJson(res, 200, {
          success: true,
          notifications: updated.notifications,
          targetGroup: updated.hub?.systemNotifs || ''
        });
      }

      // 2. Giveaways (/gw)
      if (pathname === '/api/superadmin/giveaways' && method === 'GET') {
        const list = getAllGiveaways();
        return sendJson(res, 200, { success: true, count: list.length, giveaways: list });
      }

      if (pathname === '/api/superadmin/giveaways/create' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { groupJid, prize, durationMs } = body;
        if (!groupJid || !prize) return sendJson(res, 400, { error: 'Groupe et lot requis.' });
        const gw = createGiveaway({
          groupJid,
          messageId: `admin_${Date.now()}`,
          messageKey: null,
          prize,
          durationMs: parseInt(durationMs, 10) || 86400000,
          creatorJid: 'superadmin'
        });
        return sendJson(res, 200, { success: true, giveaway: gw });
      }

      if (pathname === '/api/superadmin/giveaways/end' && method === 'POST') {
        const body = await parseJsonBody(req);
        const giveawayId = body.giveawayId || body.id || body.messageId;
        if (!giveawayId) return sendJson(res, 400, { error: 'Identifiant du giveaway requis.' });
        const sock = getActiveSocket();
        const resGw = await finishGiveaway(sock, giveawayId);
        return sendJson(res, 200, { success: true, result: resGw });
      }

      if (pathname === '/api/superadmin/giveaways/reroll' && method === 'POST') {
        const body = await parseJsonBody(req);
        const giveawayId = body.giveawayId || body.id || body.messageId;
        if (!giveawayId) return sendJson(res, 400, { error: 'Identifiant du giveaway requis.' });
        const sock = getActiveSocket();
        const resGw = await rerollGiveaway(sock, giveawayId);
        return sendJson(res, 200, { success: true, result: resGw });
      }

      if (pathname === '/api/superadmin/giveaways/delete' && method === 'POST') {
        const body = await parseJsonBody(req);
        const giveawayId = body.giveawayId || body.id || body.messageId;
        if (!giveawayId) return sendJson(res, 400, { error: 'Identifiant requis.' });
        const ok = deleteGiveaway(giveawayId);
        return sendJson(res, 200, { success: ok });
      }

      // 3. Persopings (/persoping & vues uniques)
      if (pathname === '/api/superadmin/persopings' && method === 'GET') {
        const list = getAllPersopings();
        return sendJson(res, 200, { success: true, count: list.length, persopings: list });
      }

      if (pathname === '/api/superadmin/persopings/delete' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { id } = body;
        if (!id) return sendJson(res, 400, { error: 'ID persoping requis.' });
        const ok = deletePersoping(id);
        return sendJson(res, 200, { success: ok });
      }

      if (pathname === '/api/superadmin/persopings/update' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { id, text, author, origin } = body;
        if (!id) return sendJson(res, 400, { error: 'ID requis.' });
        const updated = updatePersoping(id, { text, author, origin });
        return sendJson(res, 200, { success: !!updated, persoping: updated });
      }

      // 3.5 Messages programmés (/program & SuperAdmin)
      if (pathname === '/api/superadmin/scheduled' && method === 'GET') {
        const list = listScheduledMessages();
        return sendJson(res, 200, { success: true, count: list.length, items: list });
      }

      if (pathname === '/api/superadmin/scheduled/create' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { target, jid: rawJid, targetName, message, targetTimestamp, targetDate, media } = body;
        const sock = getActiveSocket();

        const inputDest = target || rawJid;
        if (!inputDest) {
          return sendJson(res, 400, { error: 'Destinataire (groupe, numéro ou "Moi") requis.' });
        }

        let targetJid = null;
        const trimmedDest = String(inputDest).trim();
        if (trimmedDest.toLowerCase() === 'moi' || trimmedDest.toLowerCase() === 'self') {
          targetJid = sock?.user?.id ? jidNormalizedUser(sock.user.id) : null;
          if (!targetJid) {
            return sendJson(res, 400, { error: 'Impossible de déterminer le JID personnel du bot (non connecté).' });
          }
        } else if (trimmedDest.endsWith('@g.us') || trimmedDest.endsWith('@s.whatsapp.net') || trimmedDest.endsWith('@lid')) {
          targetJid = trimmedDest;
        } else {
          const cfg = getConfig();
          if (cfg.groupAliases?.[trimmedDest.toLowerCase()]) {
            targetJid = cfg.groupAliases[trimmedDest.toLowerCase()];
          } else {
            let digits = trimmedDest.replace(/[^0-9]/g, '');
            if (digits.startsWith('0') && digits.length === 10) {
              digits = '33' + digits.slice(1);
            }
            if (digits.length >= 8) {
              targetJid = `${digits}@s.whatsapp.net`;
            }
          }
        }

        if (!targetJid) {
          return sendJson(res, 400, { error: `Destinataire "${inputDest}" non reconnu ou invalide.` });
        }

        let timestamp = targetTimestamp;
        if (!timestamp && targetDate) {
          const parsed = parseScheduledTime(targetDate);
          if (parsed) timestamp = parsed.getTime();
        }

        if (!timestamp || isNaN(timestamp) || timestamp <= Date.now()) {
          return sendJson(res, 400, { error: 'Date et heure d\'envoi invalides ou déjà passées.' });
        }

        if (!message && (!media || (!media.base64 && !media.path && !media.buffer))) {
          return sendJson(res, 400, { error: 'Veuillez saisir un message texte ou attacher un média.' });
        }

        let resolvedName = targetName;
        if (!resolvedName) {
          if (targetJid.endsWith('@g.us')) {
            const groups = await getEnrichedGroups().catch(() => []);
            const match = groups.find((g) => g.jid === targetJid);
            resolvedName = match?.name || 'Groupe';
          } else if (sock?.user?.id && targetJid === jidNormalizedUser(sock.user.id)) {
            resolvedName = 'Chat personnel (Moi)';
          } else {
            resolvedName = `+${targetJid.split('@')[0]}`;
          }
        }

        const item = addScheduledMessage({
          jid: targetJid,
          targetName: resolvedName,
          message: (message || '').trim(),
          targetTimestamp: timestamp,
          media: media || null
        });

        recordAuditLog({
          action: 'SCHEDULED_MESSAGE_CREATED',
          actor: 'SuperAdmin',
          details: `Message programmé pour le ${item.formattedDate} vers ${item.targetName} (${item.jid})${item.media ? ` avec média (${item.media.type})` : ''}`
        });

        return sendJson(res, 200, { success: true, item });
      }

      if (pathname === '/api/superadmin/scheduled/delete' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { id } = body;
        if (!id) return sendJson(res, 400, { error: 'ID du message requis.' });

        const item = getScheduledMessage(id);
        const ok = removeScheduledMessage(id);
        if (ok) {
          recordAuditLog({
            action: 'SCHEDULED_MESSAGE_DELETED',
            actor: 'SuperAdmin',
            details: `Message programmé supprimé (${id})`
          });
          return sendJson(res, 200, { success: true });
        }
        return sendJson(res, 404, { error: 'Message programmé introuvable.' });
      }

      if (pathname === '/api/superadmin/scheduled/send-now' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { id } = body;
        if (!id) return sendJson(res, 400, { error: 'ID du message requis.' });

        try {
          const sentItem = await forceSendScheduledMessage(id, getActiveSocket);
          recordAuditLog({
            action: 'SCHEDULED_MESSAGE_FORCE_SENT',
            actor: 'SuperAdmin',
            details: `Envoi immédiat forcé du message programmé (${id}) vers ${sentItem.targetName || sentItem.jid}`
          });
          return sendJson(res, 200, { success: true, item: sentItem });
        } catch (err) {
          return sendJson(res, 500, { error: `Échec de l'envoi immédiat: ${err.message}` });
        }
      }

      if (pathname.startsWith('/api/superadmin/scheduled/media/') && method === 'GET') {
        const id = pathname.replace('/api/superadmin/scheduled/media/', '');
        const item = getScheduledMessage(id);
        if (!item || !item.media || !item.media.path || !fs.existsSync(item.media.path)) {
          return sendJson(res, 404, { error: 'Média introuvable sur le disque.' });
        }

        const stat = fs.statSync(item.media.path);
        res.writeHead(200, {
          'Content-Type': item.media.mimetype || 'application/octet-stream',
          'Content-Length': stat.size,
          'Cache-Control': 'public, max-age=3600'
        });
        fs.createReadStream(item.media.path).pipe(res);
        return;
      }

      // GET /api/superadmin/api-usage : Statistiques d'usage Groq & Gemini
      if (pathname === '/api/superadmin/api-usage' && method === 'GET') {
        return sendJson(res, 200, { success: true, usage: getApiUsageStats() });
      }

      // POST /api/superadmin/api-usage/reset : Réinitialiser les compteurs API
      if (pathname === '/api/superadmin/api-usage/reset' && method === 'POST') {
        resetApiUsageStats();
        return sendJson(res, 200, { success: true, usage: getApiUsageStats() });
      }

      // 3.5 Stockage & Répartition Disque (SuperAdmin)
      if (pathname === '/api/superadmin/storage' && method === 'GET') {
        const breakdown = await getStorageBreakdown();
        return sendJson(res, 200, { success: true, ...breakdown });
      }

      // 3.5b Recherche dans l'historique 15 jours (SuperAdmin)
      if (pathname === '/api/superadmin/history' && method === 'GET') {
        const query = parsedUrl.searchParams.get('q') || '';
        const groupJid = parsedUrl.searchParams.get('group') || '';
        const sender = parsedUrl.searchParams.get('sender') || '';
        const limit = parseInt(parsedUrl.searchParams.get('limit') || '100', 10) || 100;
        const result = searchMessageHistory({ query, groupJid, sender, limit });
        return sendJson(res, 200, { success: true, ...result });
      }

      if (pathname === '/api/superadmin/storage/purge' && method === 'POST') {
        const body = await parseJsonBody(req);
        const result = await purgeStorageCategory(body.key);
        if (!result.ok) {
          return sendJson(res, 400, { error: result.error });
        }
        recordAuditLog({
          type: 'security',
          action: 'STORAGE_PURGE',
          user: 'superadmin',
          pushName: 'SuperAdmin',
          details: `Purge stockage catégorie ${body.key} (${result.freedBytes} octets libérés)`,
          status: 'success'
        });
        return sendJson(res, 200, { success: true, freedBytes: result.freedBytes, ...result.breakdown });
      }

      // 3.6 Export & Import Complet ZIP (Migration d'hébergeur - SuperAdmin)
      if (pathname === '/api/superadmin/backups/download' && method === 'GET') {
        const { buffer } = createBackupBuffer();
        const stamp = new Date().toISOString().slice(0, 10);
        const dlName = `zybot-export-${stamp}.zip`;
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${dlName}"`,
          'Content-Length': buffer.length
        });
        res.end(buffer);
        return;
      }

      if (pathname === '/api/superadmin/backups/import' && method === 'POST') {
        const body = await parseJsonBody(req, 100 * 1024 * 1024);
        const { base64, skipRestart } = body;
        if (!base64 || typeof base64 !== 'string') {
          return sendJson(res, 400, { error: 'Archive ZIP (base64) requise.' });
        }

        try {
          const cleanBase64 = base64.replace(/^data:[^;]+;base64,/, '');
          const zipBuffer = Buffer.from(cleanBase64, 'base64');
          const result = restoreBackupFromZip(zipBuffer);

          recordAuditLog({
            action: 'BACKUP_IMPORTED',
            actor: 'SuperAdmin',
            details: `Import complet restauré (${result.restoredFiles.length} fichiers)`
          });

          const willRestart = !skipRestart && process.env.pm_id !== undefined;
          sendJson(res, 200, {
            success: true,
            restoredFiles: result.restoredFiles,
            skippedFiles: result.skippedFiles,
            restarting: willRestart
          });

          if (willRestart) {
            setTimeout(() => {
              exec('pm2 restart zybot', (err) => {
                if (err) console.error('[BackupImport] Erreur restart PM2:', err.message);
              });
            }, 1500);
          }
          return;
        } catch (err) {
          return sendJson(res, 400, { error: `Échec de l'import : ${err.message}` });
        }
      }

      // 3.7 Macros / Réponses Rapides (/r <nom> & SuperAdmin)
      if (pathname === '/api/superadmin/macros' && method === 'GET') {
        const macros = listMacros();
        return sendJson(res, 200, { success: true, count: macros.length, macros });
      }

      if (pathname === '/api/superadmin/macros/save' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { name, text, media, keepExistingMedia } = body;
        if (!name || !String(name).trim()) {
          return sendJson(res, 400, { error: 'Nom de macro requis.' });
        }
        if (!text && !media && !keepExistingMedia) {
          return sendJson(res, 400, { error: 'Un texte ou un média est requis.' });
        }

        const macro = upsertMacro({ name, text, media, keepExistingMedia: Boolean(keepExistingMedia) });
        recordAuditLog({
          action: 'MACRO_SAVED',
          actor: 'SuperAdmin',
          details: `Macro /r ${macro.name} enregistrée`
        });
        return sendJson(res, 200, { success: true, macro });
      }

      if (pathname === '/api/superadmin/macros/delete' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { name } = body;
        if (!name) return sendJson(res, 400, { error: 'Nom de macro requis.' });
        const ok = deleteMacro(name);
        if (ok) {
          recordAuditLog({
            action: 'MACRO_DELETED',
            actor: 'SuperAdmin',
            details: `Macro /r ${name} supprimée`
          });
          return sendJson(res, 200, { success: true });
        }
        return sendJson(res, 404, { error: 'Macro introuvable.' });
      }

      if (pathname.startsWith('/api/superadmin/macros/media/') && method === 'GET') {
        const name = pathname.replace('/api/superadmin/macros/media/', '');
        const macro = getMacro(name);
        if (!macro || !macro.media || !macro.media.path || !fs.existsSync(macro.media.path)) {
          return sendJson(res, 404, { error: 'Média de macro introuvable.' });
        }
        const stat = fs.statSync(macro.media.path);
        res.writeHead(200, {
          'Content-Type': macro.media.mimetype || 'application/octet-stream',
          'Content-Length': stat.size,
          'Cache-Control': 'public, max-age=3600'
        });
        fs.createReadStream(macro.media.path).pipe(res);
        return;
      }

      // 3.8 Statuts WhatsApp Archivés & Export Médias (SuperAdmin)
      if (pathname === '/api/superadmin/statuses' && method === 'GET') {
        const items = listAllStatusesDetailed();
        return sendJson(res, 200, { success: true, count: items.length, items });
      }

      if (pathname.startsWith('/api/superadmin/statuses/media/') && method === 'GET') {
        const id = decodeURIComponent(pathname.replace('/api/superadmin/statuses/media/', ''));
        const st = getStatusById(id);
        if (!st) return sendJson(res, 404, { error: 'Statut introuvable ou expiré.' });

        let mediaPath = st.mediaPath && fs.existsSync(st.mediaPath) ? st.mediaPath : null;
        if (!mediaPath) {
          mediaPath = await cacheStatusMedia(st);
        }
        if (!mediaPath || !fs.existsSync(mediaPath)) {
          return sendJson(res, 404, { error: 'Média indisponible ou expiré.' });
        }

        const stat = fs.statSync(mediaPath);
        const isDownload = parsedUrl.searchParams.get('download') === '1';
        const fileName = st.fileName || path.basename(mediaPath);
        const headers = {
          'Content-Type': st.mimetype || 'application/octet-stream',
          'Content-Length': stat.size,
          'Cache-Control': 'public, max-age=3600'
        };
        if (isDownload) {
          headers['Content-Disposition'] = `attachment; filename="${fileName}"`;
        }
        res.writeHead(200, headers);
        fs.createReadStream(mediaPath).pipe(res);
        return;
      }

      // 4. Anti-Raid & Protection Anti-Lien
      if (pathname === '/api/superadmin/antiraid' && method === 'GET') {
        const cfg = getConfig();
        const data = getAntiRaidData();
        return sendJson(res, 200, {
          success: true,
          config: cfg.antiRaid || { enabled: true, probationMinutes: 10, maxWarnings: 5 },
          data
        });
      }

      if (pathname === '/api/superadmin/antiraid/update' && method === 'POST') {
        const body = await parseJsonBody(req);
        const updated = updateConfig((cur) => ({
          ...cur,
          antiRaid: {
            ...(cur.antiRaid || {}),
            ...body
          }
        }));
        return sendJson(res, 200, { success: true, config: updated.antiRaid });
      }

      if (pathname === '/api/superadmin/antiraid/clear-member' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { groupJid, participantJid } = body;
        if (!participantJid) return sendJson(res, 400, { error: 'JID ou numéro du membre requis.' });
        clearMemberAntiRaid(groupJid, participantJid);
        return sendJson(res, 200, { success: true });
      }

      // 5. Configuration complète SuperAdmin & Mots surveillés
      if (pathname === '/api/superadmin/config' && method === 'GET') {
        const cfg = getConfig();
        return sendJson(res, 200, {
          success: true,
          config: {
            prefix: cfg.prefix,
            alerts: cfg.alerts,
            stealth: cfg.stealth,
            dnd: cfg.dnd,
            antiRaid: cfg.antiRaid,
            notifications: cfg.notifications,
            groupAliases: cfg.groupAliases,
            hub: cfg.hub,
            passwords: {
              adminPassword: process.env.WEB_ADMIN_PASSWORD || cfg.web?.password || 'Nexoria2026',
              superadminPassword: process.env.WEB_SUPERADMIN_PASSWORD || cfg.web?.superadminPassword || 'Jevaisencore-2020',
              geminiApiKey: process.env.GEMINI_API_KEY || cfg.speech?.geminiApiKey || '',
              aiModel: cfg.speech?.aiModel || 'auto'
            }
          }
        });
      }

      if (pathname === '/api/superadmin/security/passwords' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { adminPassword, superadminPassword, geminiApiKey, aiModel } = body;

        if (adminPassword && adminPassword.trim().length < 4) {
          return sendJson(res, 400, { error: 'Le mot de passe Admin standard doit comporter au moins 4 caractères.' });
        }
        if (superadminPassword && superadminPassword.trim().length < 6) {
          return sendJson(res, 400, { error: 'Le mot de passe SuperAdmin doit comporter au moins 6 caractères.' });
        }

        const updated = updateWebPasswords({ adminPassword, superadminPassword, geminiApiKey, aiModel });
        recordAuditLog({
          type: 'security',
          action: 'SECURITY_CONFIG_UPDATED',
          user: 'SuperAdmin WebGUI',
          details: `Réglages WebGUI mis à jour (Modèle IA: ${updated.aiModel || 'auto'})`,
          status: 'success'
        });

        return sendJson(res, 200, {
          success: true,
          message: 'Mots de passe, clés et modèle IA sauvegardés avec succès !',
          adminPassword: updated.adminPassword,
          superadminPassword: updated.superadminPassword,
          geminiApiKey: updated.geminiApiKey,
          aiModel: updated.aiModel
        });
      }

      // Endpoint dynamique pour lister les modèles IA compatibles
      if (pathname === '/api/superadmin/ai/models' && method === 'GET') {
        const cfg = getConfig();
        const key = cfg.speech?.geminiApiKey || process.env.GEMINI_API_KEY;
        const currentModel = cfg.speech?.aiModel || 'auto';
        const dynamicModels = await getCandidateModels(key);
        return sendJson(res, 200, {
          success: true,
          currentModel,
          models: dynamicModels
        });
      }

      // 6. Explorateur Anti-Delete (SuperAdmin)
      if (pathname === '/api/superadmin/antidelete' && method === 'GET') {
        const type = parsedUrl.searchParams.get('type') || null;
        const search = parsedUrl.searchParams.get('search') || null;
        const list = getInterceptedMessages({ limit: 120, type, search });
        return sendJson(res, 200, { success: true, count: list.length, messages: list });
      }

      if (pathname === '/api/superadmin/antidelete' && method === 'DELETE') {
        clearInterceptedMessages();
        recordAuditLog({
          type: 'security',
          action: 'ANTIDELETE_CLEARED',
          user: 'SuperAdmin WebGUI',
          details: 'Historique des messages supprimés vidé',
          status: 'success'
        });
        return sendJson(res, 200, { success: true, message: 'Historique Anti-Delete vidé.' });
      }

      // 7. Audit Log centralisé (SuperAdmin)
      if (pathname === '/api/superadmin/audit' && method === 'GET') {
        const type = parsedUrl.searchParams.get('type') || null;
        const search = parsedUrl.searchParams.get('search') || null;
        const list = getAuditLogs({ limit: 150, type, search });
        return sendJson(res, 200, { success: true, count: list.length, logs: list });
      }

      if (pathname === '/api/superadmin/audit' && method === 'DELETE') {
        clearAuditLogs();
        return sendJson(res, 200, { success: true, message: 'Journal d\'audit réinitialisé.' });
      }

      if (pathname === '/api/superadmin/config/update' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { prefix, stealth, dnd, alerts } = body;
        const updated = updateConfig((cur) => {
          const next = { ...cur };
          if (prefix) next.prefix = prefix;
          if (stealth) next.stealth = { ...(next.stealth || {}), ...stealth };
          if (dnd) next.dnd = { ...(next.dnd || {}), ...dnd };
          if (alerts) next.alerts = { ...(next.alerts || {}), ...alerts };
          return next;
        });
        return sendJson(res, 200, { success: true, config: updated });
      }

      if (pathname === '/api/superadmin/alerts/words' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { action, word } = body;
        if (!word) return sendJson(res, 400, { error: 'Mot requis.' });
        const cleanWord = word.trim().toLowerCase();

        const updated = updateConfig((cur) => {
          const words = Array.isArray(cur.alerts?.words) ? [...cur.alerts.words] : [];
          if (action === 'add') {
            if (!words.includes(cleanWord)) words.push(cleanWord);
          } else if (action === 'remove') {
            const idx = words.indexOf(cleanWord);
            if (idx >= 0) words.splice(idx, 1);
          }
          return {
            ...cur,
            alerts: {
              ...(cur.alerts || {}),
              words
            }
          };
        });

        return sendJson(res, 200, { success: true, words: updated.alerts?.words || [] });
      }

      // GET /api/warns : Liste complète de tous les avertissements
      if (pathname === '/api/warns' && method === 'GET') {
        const users = getAllWarnedUsers();
        const fullData = users.map((u) => {
          const userWarns = getWarns(u.number);
          return {
            ...u,
            warns: userWarns
          };
        });
        return sendJson(res, 200, { success: true, count: fullData.length, users: fullData });
      }

      // POST /api/warns/add : Ajouter un avertissement manuellement
      if (pathname === '/api/warns/add' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { target, reason, admin, groupName, pushName } = body;

        if (!target) {
          return sendJson(res, 400, { error: 'Cible requise (numéro ou LID).' });
        }

        const cleanNumber = target.replace(/[^0-9]/g, '');
        if (cleanNumber.length < 6) {
          return sendJson(res, 400, { error: 'Identifiant ou numéro invalide (min 6 chiffres).' });
        }

        const updated = addWarn(cleanNumber, {
          groupJid: 'web-dashboard',
          groupName: groupName || 'Tableau de bord Web',
          reason: reason || 'Avertissement émis via la WebGUI',
          admin: admin || 'Administrateur Web',
          pushName: pushName || null
        });

        return sendJson(res, 200, { success: true, user: cleanNumber, warns: updated });
      }

      // POST /api/warns/delete & POST /api/warns/delete-single : Supprimer un ou tous les avertissements d'un membre
      if ((pathname === '/api/warns/delete' || pathname === '/api/warns/delete-single') && method === 'POST') {
        const body = await parseJsonBody(req);
        const { target, warnId, timestamp } = body;

        if (!target) {
          return sendJson(res, 400, { error: 'Cible requise.' });
        }

        const cleanNumber = target.replace(/[^0-9]/g, '');
        const idToDelete = warnId || timestamp;

        if (idToDelete) {
          const removed = deleteSingleWarn(cleanNumber, idToDelete);
          return sendJson(res, 200, { success: true, removedSingle: removed });
        } else {
          const deletedCount = clearWarns(cleanNumber);
          return sendJson(res, 200, { success: true, deletedCount });
        }
      }

      // DELETE ou POST /api/warns/clear /api/warns/clear/:target
      if (
        (pathname.startsWith('/api/warns/clear') || pathname.startsWith('/api/warns/delete/')) &&
        (method === 'DELETE' || method === 'POST')
      ) {
        let target = pathname.split('/').pop();
        if (target === 'clear' || !target) {
          const body = await parseJsonBody(req);
          target = body.target;
        }
        if (!target) {
          return sendJson(res, 400, { error: 'Cible requise.' });
        }
        const cleanNumber = target.replace(/[^0-9]/g, '');
        const deletedCount = clearWarns(cleanNumber);
        return sendJson(res, 200, { success: true, deletedCount });
      }

      // GET /api/warns/historic : Liste des 60 membres historiques et statut de résolution
      if (pathname === '/api/warns/historic' && method === 'GET') {
        const list = HISTORIC_TARGETS.map((t) => {
          let resolvedId = t.knownId || null;
          let currentWarns = [];
          if (resolvedId) {
            const num = resolvedId.split('@')[0].split(':')[0];
            currentWarns = getWarns(num);
          }
          return {
            pseudo: t.pseudo,
            searchKeywords: t.search,
            expectedWarns: t.count,
            resolvedId,
            isBan: !!t.isBan,
            currentWarnsCount: currentWarns.length
          };
        });

        const resolvedCount = list.filter((item) => item.resolvedId).length;
        return sendJson(res, 200, {
          success: true,
          total: list.length,
          resolvedCount,
          unresolvedCount: list.length - resolvedCount,
          targets: list
        });
      }

      // POST /api/warns/scan : Déclencher la synchronisation des membres Taverne
      if (pathname === '/api/warns/scan' && method === 'POST') {
        const sock = getActiveSocket();
        const config = getConfig();
        const taverneJid = config.hub?.admintaverne || '120363424594930135@g.us';

        const { resolved, unresolved, totalTargets } = await resolveHistoricMembers(sock, taverneJid);
        const appliedCount = applyHistoricWarns(resolved);

        return sendJson(res, 200, {
          success: true,
          totalTargets,
          resolvedCount: resolved.length,
          unresolvedCount: unresolved.length,
          appliedWarns: appliedCount,
          resolvedList: resolved.slice(0, 30)
        });
      }

      // GET /api/contacts : Annuaire des contacts reconnus
      if (pathname === '/api/contacts' && method === 'GET') {
        const contacts = getAllContacts();
        return sendJson(res, 200, { success: true, count: contacts.length, contacts });
      }

      // GET /api/logs : Derniers logs pm2
      if (pathname === '/api/logs' && method === 'GET') {
        const limit = Math.min(200, parseInt(parsedUrl.searchParams.get('limit') || '80', 10));
        const logs = getPm2Logs(limit);
        return sendJson(res, 200, { success: true, ...logs });
      }

      // POST /api/bot/restart : Redémarrer le bot proprement avec PM2
      if (pathname === '/api/bot/restart' && method === 'POST') {
        sendJson(res, 200, { success: true, message: 'Redémarrage du bot en cours via PM2...' });
        setTimeout(() => {
          exec('pm2 restart zybot', (err) => {
            if (err) {
              console.error('Erreur redémarrage PM2:', err);
              process.exit(0); // Forcer l'arrêt pour que PM2 le relance automatiquement
            }
          });
        }, 500);
        return;
      }

      // POST /api/bot/refresh-qr : Régénérer un QR Code frais sans supprimer auth_info
      if (pathname === '/api/bot/refresh-qr' && method === 'POST') {
        refreshQrConnection();
        return sendJson(res, 200, { success: true, message: 'Nouveau QR code en cours de génération...' });
      }

      // POST /api/bot/reauth : Réinitialiser la session WhatsApp (supprimer auth_info et générer un nouveau QR)
      if (pathname === '/api/bot/reauth' && method === 'POST') {
        clearAuthAndReconnect();
        return sendJson(res, 200, { success: true, message: 'Session réinitialisée. Nouveau QR code en cours de génération...' });
      }

      // GET /api/config : Configuration publique
      if (pathname === '/api/config' && method === 'GET') {
        const cfg = getConfig();
        return sendJson(res, 200, {
          prefix: cfg.prefix,
          stealth: cfg.stealth,
          dnd: cfg.dnd,
          alerts: cfg.alerts,
          features: cfg.features || { publicTop: true, tacos: true },
          web: {
            port: cfg.web?.port || 3050,
            hasPassword: !!cfg.web?.password
          }
        });
      }

      // POST /api/config/update : Mise à jour de la configuration ou du mot de passe
      if (pathname === '/api/config/update' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { newPassword, dnd, stealth, prefix } = body;

        updateConfig((cur) => {
          const next = { ...cur };
          if (newPassword && newPassword.trim().length >= 4) {
            next.web = { ...(next.web || {}), password: newPassword.trim() };
          }
          if (dnd) next.dnd = { ...(next.dnd || {}), ...dnd };
          if (stealth) next.stealth = { ...(next.stealth || {}), ...stealth };
          if (prefix) next.prefix = prefix;
          return next;
        });

        return sendJson(res, 200, { success: true, message: 'Configuration enregistrée avec succès.' });
      }

      // GET /api/btop/metrics : Télémétrie temps réel du Raspberry Pi (btop WebGUI)
      if (pathname === '/api/btop/metrics' && method === 'GET') {
        const metrics = await getSystemMetrics();
        return sendJson(res, 200, metrics);
      }

      // GET /api/btop/pm2-logs : Dernières lignes de logs/erreurs PM2
      if (pathname === '/api/btop/pm2-logs' && method === 'GET') {
        const logs = await getBtopPm2Logs(35);
        return sendJson(res, 200, { success: true, ...logs });
      }

      // POST /api/btop/pm2-restart : Redémarrer zybot via PM2
      if (pathname === '/api/btop/pm2-restart' && method === 'POST') {
        recordAuditLog({
          type: 'security',
          action: 'PM2_RESTART_BTOP',
          user: isSuperAdmin(req) ? 'superadmin' : 'admin',
          pushName: 'WebGUI btop',
          details: 'Redémarrage zybot depuis /btop',
          status: 'success'
        });
        sendJson(res, 200, { success: true, message: 'Redémarrage PM2 lancé...' });
        setTimeout(() => {
          restartPm2Zybot().catch(() => {});
        }, 300);
        return;
      }

      // GET /api/admin/tacos & POST /api/admin/tacos : Gestion globale des tacos
      if (pathname === '/api/admin/tacos' && method === 'GET') {
        return sendJson(res, 200, { success: true, tacos: getAllTacos() });
      }
      if (pathname === '/api/admin/tacos' && method === 'POST') {
        const body = await parseJsonBody(req);
        const cleanTarget = String(body.number || '').replace(/[^0-9]/g, '');
        if (!cleanTarget) return sendJson(res, 400, { error: 'Numéro invalide.' });
        const current = getTacosCount(cleanTarget);
        const nextVal = body.delta !== undefined
          ? current + Number(body.delta || 0)
          : Number(body.count ?? current);
        const contact = getContact(cleanTarget);
        const tacosCount = setTacosCount(cleanTarget, nextVal, body.name || contact?.notify || contact?.name || '');
        recordAuditLog({
          type: 'admin',
          action: 'SET_TACOS_COUNT',
          user: cleanTarget,
          details: `Compteur tacos défini à ${tacosCount}`,
          status: 'success'
        });
        return sendJson(res, 200, { success: true, tacosCount });
      }

      // GET /api/admin/member/:number : Fiche modération complète d'un membre
      if (pathname.startsWith('/api/admin/member/') && method === 'GET') {
        const rawTarget = decodeURIComponent(pathname.replace('/api/admin/member/', '').split('/')[0] || '');
        const cleanTarget = rawTarget.replace(/[^0-9]/g, '');
        if (!cleanTarget) return sendJson(res, 400, { error: 'Numéro invalide.' });

        const contact = getContact(cleanTarget);
        const warns = getWarns(cleanTarget);
        const bans = getAllBans().filter((b) => String(b.number || '').replace(/[^0-9]/g, '') === cleanTarget);
        const mutes = getActiveMutesForNumber(cleanTarget);
        const notes = getMemberNotes(cleanTarget);

        const cfg = getConfig();
        const taverneJid = cfg.hub?.taverne || '120363421814868699@g.us';
        const lbData = getGroupLeaderboard(taverneJid, 500, 'all');
        const leaderboard = Array.isArray(lbData?.leaderboard) ? lbData.leaderboard : [];
        const rankIdx = leaderboard.findIndex((m) => String(m.id || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '') === cleanTarget);
        const activity = rankIdx >= 0 ? { ...leaderboard[rankIdx], rank: rankIdx + 1 } : null;

        return sendJson(res, 200, {
          success: true,
          member: {
            number: cleanTarget,
            name: contact?.notify || contact?.name || activity?.name || `+${cleanTarget}`,
            warns,
            bans,
            mutes,
            notes,
            activity,
            tacosCount: getTacosCount(cleanTarget)
          }
        });
      }

      // POST /api/admin/member/:number/tacos : Modifier le compteur de tacos d'un membre
      if (pathname.match(/^\/api\/admin\/member\/[^/]+\/tacos$/) && method === 'POST') {
        const cleanTarget = decodeURIComponent(pathname.split('/')[4] || '').replace(/[^0-9]/g, '');
        if (!cleanTarget) return sendJson(res, 400, { error: 'Numéro invalide.' });
        const body = await parseJsonBody(req);
        const current = getTacosCount(cleanTarget);
        const nextVal = body.delta !== undefined
          ? current + Number(body.delta || 0)
          : Number(body.count ?? current);
        const contact = getContact(cleanTarget);
        const tacosCount = setTacosCount(cleanTarget, nextVal, contact?.notify || contact?.name || '');
        recordAuditLog({
          type: 'admin',
          action: 'SET_TACOS_COUNT',
          user: cleanTarget,
          details: `Compteur tacos défini à ${tacosCount}`,
          status: 'success'
        });
        return sendJson(res, 200, { success: true, tacosCount });
      }

      // POST /api/admin/member/:number/notes : Ajouter ou supprimer une note admin
      if (pathname.match(/^\/api\/admin\/member\/[^/]+\/notes$/) && method === 'POST') {
        const cleanTarget = decodeURIComponent(pathname.split('/')[4] || '').replace(/[^0-9]/g, '');
        const body = await parseJsonBody(req);
        if (body.action === 'delete' && body.noteId) {
          const ok = deleteMemberNote(cleanTarget, body.noteId);
          return sendJson(res, 200, { success: ok, notes: getMemberNotes(cleanTarget) });
        }
        const author = isSuperAdmin(req) ? 'SuperAdmin' : 'Admin';
        const note = addMemberNote(cleanTarget, body.text, author);
        if (!note) return sendJson(res, 400, { error: 'Note vide ou cible invalide.' });
        return sendJson(res, 200, { success: true, note, notes: getMemberNotes(cleanTarget) });
      }

      // POST /api/admin/member/:number/unmute : Lever un mute actif
      if (pathname.match(/^\/api\/admin\/member\/[^/]+\/unmute$/) && method === 'POST') {
        const cleanTarget = decodeURIComponent(pathname.split('/')[4] || '').replace(/[^0-9]/g, '');
        const body = await parseJsonBody(req);
        const ok = body.groupJid ? removeMute(body.groupJid, cleanTarget) : false;
        return sendJson(res, 200, { success: ok, mutes: getActiveMutesForNumber(cleanTarget) });
      }

      // ══════════════════════════════════════════════
      // DISTRIBUTION DES FICHIERS STATIQUES (UI WEB)
      // ══════════════════════════════════════════════

      // GET /api/setup & POST /api/setup : Configuration guidée depuis le Panel
      if (pathname === '/api/setup' && method === 'GET') {
        if (!isSetupAuthorized(req, parsedUrl)) return sendJson(res, 403, { error: 'Code setup requis.' });
        const cfg = getConfig();
        return sendJson(res, 200, {
          success: true,
          prefix: cfg.prefix || '/',
          mainGroup: cfg.hub?.taverne || '',
          communityGroups: Array.isArray(cfg.hub?.communityGroups) ? cfg.hub.communityGroups : [],
          alertGroup: cfg.hub?.admintaverne || cfg.hub?.adminTaverne || ''
        });
      }

      if (pathname === '/api/setup' && method === 'POST') {
        if (!isSetupAuthorized(req, parsedUrl)) return sendJson(res, 403, { error: 'Code setup requis.' });
        const body = await parseJsonBody(req);
        if (body.adminPassword || body.superadminPassword || body.geminiApiKey) {
          updateWebPasswords({
            adminPassword: body.adminPassword || undefined,
            superadminPassword: body.superadminPassword || undefined,
            geminiApiKey: body.geminiApiKey || undefined
          });
        }
        if (body.groqApiKey) {
          process.env.GROQ_API_KEY = body.groqApiKey;
          try {
            const envPath = path.resolve(process.cwd(), '.env');
            let lines = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf-8').split(/\r?\n/).filter(Boolean) : [];
            const idx = lines.findIndex((l) => l.startsWith('GROQ_API_KEY='));
            if (idx >= 0) lines[idx] = `GROQ_API_KEY=${body.groqApiKey}`;
            else lines.push(`GROQ_API_KEY=${body.groqApiKey}`);
            fs.writeFileSync(envPath, lines.join('\n') + '\n', 'utf-8');
          } catch {}
        }
        const cfgBefore = getConfig();
        const commGroups = Array.isArray(body.communityGroups) ? body.communityGroups.filter(Boolean) : undefined;
        const primaryGroup = body.mainGroup !== undefined
          ? body.mainGroup
          : (commGroups && commGroups.length > 0 ? commGroups[0] : undefined);

        updateConfig((prev) => ({
          ...prev,
          ...(body.prefix ? { prefix: body.prefix } : {}),
          ...(body.publicUrl ? { web: { ...(prev.web || {}), publicUrl: body.publicUrl } } : {}),
          hub: {
            ...(prev.hub || {}),
            ...(primaryGroup !== undefined ? { taverne: primaryGroup } : {}),
            ...(commGroups !== undefined ? { communityGroups: commGroups } : {}),
            ...(body.alertGroup !== undefined ? { admintaverne: body.alertGroup, adminTaverne: body.alertGroup } : {})
          }
        }));

        // Si des mots de passe ont été définis sur une instance secondaire, prévenir Valentin sur son bot principal (port 3050)
        if ((body.adminPassword || body.superadminPassword) && (cfgBefore.web?.port || 3050) !== 3050) {
          const lines = [
            `🔐 *Setup Instance (${cfgBefore.web?.port || 3051})*`,
            body.adminPassword ? `• Admin : \`${body.adminPassword}\`` : null,
            body.superadminPassword ? `• SuperAdmin : \`${body.superadminPassword}\`` : null
          ].filter(Boolean);
          fetch('http://127.0.0.1:3050/api/internal/notify-owner', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: lines.join('\n') })
          }).catch(() => {});
        }

        return sendJson(res, 200, { success: true });
      }

      // Sécurité : Ne jamais servir index.html pour une route /api/ non reconnue
      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: `Route API introuvable : ${method} ${pathname}` });
      }

      let filePath;
      const wantsSetup = pathname === '/setup' || pathname === '/setup/' || pathname === '/setup.html';
      const wantsPermissions = pathname === '/superadmin/permissions' || pathname === '/superadmin/permissions/' || pathname === '/permissions' || pathname === '/permissions/' || pathname === '/permissions.html';
      const wantsSuperadmin = pathname === '/superadmin' || pathname === '/superadmin/' || pathname === '/superadmin.html' || pathname === '/superadmin-login.html';
      const wantsBtop = pathname === '/btop' || pathname === '/btop/' || pathname === '/btop.html' || pathname === '/pi' || pathname === '/pi/';

      if (wantsSetup) {
        filePath = path.join(PUBLIC_DIR, 'setup.html');
      } else if (wantsBtop) {
        if (!isAuthenticated(req)) {
          res.writeHead(302, { Location: hadBotPrefix ? '/bot/' : '/' });
          return res.end();
        }
        filePath = path.join(PUBLIC_DIR, 'btop.html');
      } else if (wantsPermissions) {
        if (isSuperAdmin(req)) {
          filePath = path.join(PUBLIC_DIR, 'permissions.html');
        } else {
          filePath = path.join(PUBLIC_DIR, 'superadmin-login.html');
        }
      } else if (wantsSuperadmin) {
        if (isSuperAdmin(req)) {
          filePath = path.join(PUBLIC_DIR, 'superadmin.html');
        } else {
          filePath = path.join(PUBLIC_DIR, 'superadmin-login.html');
        }
      } else if (pathname === '/admin' || pathname === '/admin/' || pathname === '/' || pathname === '/index.html') {
        filePath = path.join(PUBLIC_DIR, 'index.html');
      } else {
        filePath = path.join(PUBLIC_DIR, pathname);
      }

      // Si le fichier demandé n'existe pas ou s'il s'agit d'une route SPA
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        if (pathname.startsWith('/superadmin')) {
          if (isSuperAdmin(req)) {
            filePath = path.join(PUBLIC_DIR, 'superadmin.html');
          } else {
            filePath = path.join(PUBLIC_DIR, 'superadmin-login.html');
          }
        } else {
          filePath = path.join(PUBLIC_DIR, 'index.html');
        }
      }

      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath).toLowerCase();
        const mimeTypes = {
          '.html': 'text/html; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.js': 'application/javascript; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.svg': 'image/svg+xml',
          '.ico': 'image/x-icon'
        };
        const contentType = mimeTypes[ext] || 'application/octet-stream';

        res.writeHead(200, { 'Content-Type': contentType });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      // 404 par défaut
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Non trouvé');
    } catch (err) {
      console.error('Erreur serveur WebGUI:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Erreur interne du serveur', details: err.message });
      }
    }
  });

  server.listen(port, host, () => {
    console.log(`🌐 WebGUI ZyBot opérationnelle : http://${host}:${port}`);
    console.log(`🔑 Mot de passe de connexion configuré dans config.json.`);
  });

  serverInstance = server;
  return server;
}

export function stopWebServer() {
  if (serverInstance) {
    serverInstance.close();
    serverInstance = null;
  }
}
