import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

async function getPathSize(targetPath) {
  try {
    const stat = await fs.lstat(targetPath);
    if (!stat.isDirectory()) {
      return { bytes: stat.size, files: 1 };
    }
    const entries = await fs.readdir(targetPath, { withFileTypes: true });
    let bytes = 0;
    let files = 0;
    for (const entry of entries) {
      const full = path.join(targetPath, entry.name);
      if (entry.isDirectory()) {
        const sub = await getPathSize(full);
        bytes += sub.bytes;
        files += sub.files;
      } else if (entry.isFile()) {
        try {
          const st = await fs.stat(full);
          bytes += st.size;
          files += 1;
        } catch {}
      }
    }
    return { bytes, files };
  } catch {
    return { bytes: 0, files: 0 };
  }
}

async function sumPaths(paths) {
  let bytes = 0;
  let files = 0;
  for (const p of paths) {
    const res = await getPathSize(p);
    bytes += res.bytes;
    files += res.files;
  }
  return { bytes, files };
}

async function getDiskInfo() {
  try {
    const { stdout } = await execFileAsync('df', ['-kP', ROOT_DIR], { timeout: 2500 });
    const lines = stdout.trim().split('\n');
    if (lines.length >= 2) {
      const parts = lines[1].trim().split(/\s+/);
      const sizeBytes = (parseInt(parts[1], 10) || 0) * 1024;
      const usedBytes = (parseInt(parts[2], 10) || 0) * 1024;
      const availBytes = (parseInt(parts[3], 10) || 0) * 1024;
      const usedPercent = parseFloat((parts[4] || '0').replace('%', '')) || 0;
      return { sizeBytes, usedBytes, availBytes, usedPercent };
    }
  } catch {}
  return { sizeBytes: 0, usedBytes: 0, availBytes: 0, usedPercent: 0 };
}

export async function getStorageBreakdown() {
  const pm2LogDir = path.join(os.homedir(), '.pm2', 'logs');

  const defs = [
    {
      key: 'statuses',
      label: 'Statuts archivés',
      detail: 'statuses_media/ + statuses.json',
      purgeable: true,
      paths: [path.join(ROOT_DIR, 'statuses_media'), path.join(ROOT_DIR, 'statuses.json')]
    },
    {
      key: 'media',
      label: 'Médias programmés & Macros',
      detail: 'scheduled_media/ + macros_media/',
      purgeable: false,
      paths: [path.join(ROOT_DIR, 'scheduled_media'), path.join(ROOT_DIR, 'macros_media')]
    },
    {
      key: 'message_history',
      label: 'Historique des messages',
      detail: 'message_history.json',
      purgeable: true,
      paths: [path.join(ROOT_DIR, 'message_history.json')]
    },
    {
      key: 'pm2_logs',
      label: 'Logs PM2',
      detail: '~/.pm2/logs/zybot-*.log',
      purgeable: true,
      paths: [path.join(pm2LogDir, 'zybot-out.log'), path.join(pm2LogDir, 'zybot-error.log')]
    },
    {
      key: 'logs_history',
      label: 'Anti-Delete & Audit Logs',
      detail: 'antidelete_history.json + audit_logs.json',
      purgeable: true,
      paths: [path.join(ROOT_DIR, 'antidelete_history.json'), path.join(ROOT_DIR, 'audit_logs.json')]
    },
    {
      key: 'backups',
      label: 'Sauvegardes ZIP',
      detail: 'backups/',
      purgeable: true,
      paths: [path.join(ROOT_DIR, 'backups')]
    },
    {
      key: 'auth_info',
      label: 'Session WhatsApp',
      detail: 'auth_info/ (protégé)',
      purgeable: false,
      paths: [path.join(ROOT_DIR, 'auth_info')]
    },
    {
      key: 'databases',
      label: 'Bases & Config',
      detail: 'contacts, warns, tops, bans, permissions, config',
      purgeable: false,
      paths: [
        path.join(ROOT_DIR, 'contacts.json'),
        path.join(ROOT_DIR, 'group_activity.json'),
        path.join(ROOT_DIR, 'warns.json'),
        path.join(ROOT_DIR, 'bans.json'),
        path.join(ROOT_DIR, 'mutes.json'),
        path.join(ROOT_DIR, 'member_notes.json'),
        path.join(ROOT_DIR, 'permissions.json'),
        path.join(ROOT_DIR, 'giveaways.json'),
        path.join(ROOT_DIR, 'persopings.json'),
        path.join(ROOT_DIR, 'scheduled_messages.json'),
        path.join(ROOT_DIR, 'macros.json'),
        path.join(ROOT_DIR, 'config.json')
      ]
    },
    {
      key: 'code_deps',
      label: 'Code & Dépendances',
      detail: 'src/ + node_modules/',
      purgeable: false,
      paths: [path.join(ROOT_DIR, 'src'), path.join(ROOT_DIR, 'node_modules')]
    }
  ];

  const [disk, ...counts] = await Promise.all([
    getDiskInfo(),
    ...defs.map((d) => sumPaths(d.paths))
  ]);

  const categories = defs.map((d, i) => ({
    key: d.key,
    label: d.label,
    detail: d.detail,
    purgeable: d.purgeable,
    bytes: counts[i].bytes,
    files: counts[i].files
  }));

  const totalBotBytes = categories.reduce((acc, c) => acc + c.bytes, 0);
  categories.sort((a, b) => b.bytes - a.bytes);

  return {
    disk,
    totalBotBytes,
    categories: categories.map((c) => ({
      ...c,
      percentOfBot: totalBotBytes > 0 ? Math.round((c.bytes / totalBotBytes) * 1000) / 10 : 0
    }))
  };
}

async function emptyDirFiles(dirPath) {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      await fs.rm(full, { recursive: true, force: true });
    }
  } catch {}
}

export async function purgeStorageCategory(key) {
  const before = await getStorageBreakdown();
  const targetCat = before.categories.find((c) => c.key === key);
  if (!targetCat || !targetCat.purgeable) {
    return { ok: false, error: 'Catégorie non purgeable ou inconnue.' };
  }

  const pm2LogDir = path.join(os.homedir(), '.pm2', 'logs');

  if (key === 'statuses') {
    await emptyDirFiles(path.join(ROOT_DIR, 'statuses_media'));
    try { await fs.writeFile(path.join(ROOT_DIR, 'statuses.json'), '[]', 'utf8'); } catch {}
  } else if (key === 'message_history') {
    try { await fs.writeFile(path.join(ROOT_DIR, 'message_history.json'), '{}', 'utf8'); } catch {}
  } else if (key === 'pm2_logs') {
    for (const f of ['zybot-out.log', 'zybot-error.log']) {
      try { await fs.truncate(path.join(pm2LogDir, f), 0); } catch {}
    }
  } else if (key === 'logs_history') {
    try { await fs.writeFile(path.join(ROOT_DIR, 'antidelete_history.json'), '[]', 'utf8'); } catch {}
    try { await fs.writeFile(path.join(ROOT_DIR, 'audit_logs.json'), '[]', 'utf8'); } catch {}
  } else if (key === 'backups') {
    await emptyDirFiles(path.join(ROOT_DIR, 'backups'));
  }

  const after = await getStorageBreakdown();
  const afterCat = after.categories.find((c) => c.key === key);
  const freedBytes = Math.max(0, targetCat.bytes - (afterCat?.bytes || 0));

  return {
    ok: true,
    freedBytes,
    breakdown: after
  };
}
