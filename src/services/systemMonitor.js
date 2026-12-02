import os from 'node:os';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let prevCpuTimes = null;
let prevNetStats = null;

function sumCpuTimes(times) {
  const idle = times.idle || 0;
  const total =
    (times.user || 0) +
    (times.nice || 0) +
    (times.sys || 0) +
    (times.idle || 0) +
    (times.irq || 0);
  return { idle, total };
}

function getCpuMetrics() {
  const cpus = os.cpus() || [];
  const current = cpus.map((c) => sumCpuTimes(c.times));

  const perCore = current.map((cur, idx) => {
    if (!prevCpuTimes || !prevCpuTimes[idx]) {
      const busy = cur.total - cur.idle;
      return cur.total > 0 ? Math.round((busy / cur.total) * 1000) / 10 : 0;
    }
    const prev = prevCpuTimes[idx];
    const totalDiff = cur.total - prev.total;
    const idleDiff = cur.idle - prev.idle;
    if (totalDiff <= 0) return 0;
    const pct = ((totalDiff - idleDiff) / totalDiff) * 100;
    return Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
  });

  prevCpuTimes = current;

  const totalPercent =
    perCore.length > 0
      ? Math.round((perCore.reduce((a, b) => a + b, 0) / perCore.length) * 10) / 10
      : 0;

  return {
    model: cpus[0]?.model?.trim() || 'Unknown CPU',
    coresCount: cpus.length,
    totalPercent,
    perCore,
  };
}

async function getCpuTempC() {
  if (process.platform !== 'linux') return null;
  try {
    const raw = await fs.readFile('/sys/class/thermal/thermal_zone0/temp', 'utf8');
    const milli = parseInt(raw.trim(), 10);
    if (Number.isFinite(milli)) {
      return Math.round((milli / 1000) * 10) / 10;
    }
  } catch {
    // Thermal zone unavailable
  }
  return null;
}

async function getMemoryMetrics() {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();

  if (process.platform === 'linux') {
    try {
      const raw = await fs.readFile('/proc/meminfo', 'utf8');
      const map = {};
      for (const line of raw.split('\n')) {
        const match = line.match(/^([^:]+):\s+(\d+)/);
        if (match) map[match[1]] = parseInt(match[2], 10);
      }
      if (map.MemTotal) {
        const totalMb = Math.round(map.MemTotal / 1024);
        const availableKb = map.MemAvailable ?? (map.MemFree || 0) + (map.Buffers || 0) + (map.Cached || 0);
        const availableMb = Math.round(availableKb / 1024);
        const usedMb = Math.max(0, totalMb - availableMb);
        const cachedMb = Math.round(((map.Cached || 0) + (map.Buffers || 0)) / 1024);
        const swapTotalMb = Math.round((map.SwapTotal || 0) / 1024);
        const swapFreeMb = Math.round((map.SwapFree || 0) / 1024);
        const swapUsedMb = Math.max(0, swapTotalMb - swapFreeMb);
        return {
          totalMb,
          usedMb,
          availableMb,
          cachedMb,
          usedPercent: totalMb > 0 ? Math.round((usedMb / totalMb) * 1000) / 10 : 0,
          swapTotalMb,
          swapUsedMb,
          swapPercent: swapTotalMb > 0 ? Math.round((swapUsedMb / swapTotalMb) * 1000) / 10 : 0,
        };
      }
    } catch {
      // Fallback to os module
    }
  }

  const totalMb = Math.round(totalBytes / (1024 * 1024));
  const availableMb = Math.round(freeBytes / (1024 * 1024));
  const usedMb = Math.max(0, totalMb - availableMb);
  return {
    totalMb,
    usedMb,
    availableMb,
    cachedMb: 0,
    usedPercent: totalMb > 0 ? Math.round((usedMb / totalMb) * 1000) / 10 : 0,
    swapTotalMb: 0,
    swapUsedMb: 0,
    swapPercent: 0,
  };
}

async function getDiskMetrics() {
  try {
    const { stdout } = await execFileAsync('df', ['-kP', '/'], { timeout: 2500 });
    const lines = stdout.trim().split('\n');
    if (lines.length >= 2) {
      const parts = lines[1].trim().split(/\s+/);
      const sizeKb = parseInt(parts[1], 10);
      const usedKb = parseInt(parts[2], 10);
      const availKb = parseInt(parts[3], 10);
      const pct = parseFloat((parts[4] || '0').replace('%', ''));
      const toGb = (kb) => Math.round((kb / (1024 * 1024)) * 10) / 10;
      return {
        filesystem: parts[0] || '/',
        sizeGb: Number.isFinite(sizeKb) ? toGb(sizeKb) : 0,
        usedGb: Number.isFinite(usedKb) ? toGb(usedKb) : 0,
        availGb: Number.isFinite(availKb) ? toGb(availKb) : 0,
        usedPercent: Number.isFinite(pct) ? pct : 0,
        mount: parts[5] || '/',
      };
    }
  } catch {
    // Ignore disk read error
  }
  return {
    filesystem: '/',
    sizeGb: 0,
    usedGb: 0,
    availGb: 0,
    usedPercent: 0,
    mount: '/',
  };
}

function getPrimaryInterfaceIp() {
  const nets = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(nets)) {
    if (name === 'lo' || name === 'lo0') continue;
    for (const addr of addrs || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        return { iface: name, ip: addr.address };
      }
    }
  }
  return { iface: 'eth0', ip: '127.0.0.1' };
}

async function getNetworkMetrics() {
  const { iface, ip } = getPrimaryInterfaceIp();
  let rxBytes = 0;
  let txBytes = 0;

  if (process.platform === 'linux') {
    try {
      const raw = await fs.readFile('/proc/net/dev', 'utf8');
      for (const line of raw.split('\n').slice(2)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const colonIdx = trimmed.indexOf(':');
        if (colonIdx === -1) continue;
        const name = trimmed.slice(0, colonIdx).trim();
        if (name === 'lo') continue;
        const cols = trimmed.slice(colonIdx + 1).trim().split(/\s+/);
        if (cols.length >= 9 && (name === iface || !rxBytes)) {
          rxBytes = parseInt(cols[0], 10) || 0;
          txBytes = parseInt(cols[8], 10) || 0;
          if (name === iface) break;
        }
      }
    } catch {
      // Ignore /proc/net/dev error
    }
  }

  const now = Date.now();
  let rxKbps = 0;
  let txKbps = 0;
  if (prevNetStats && now > prevNetStats.timestamp && rxBytes >= prevNetStats.rxBytes && txBytes >= prevNetStats.txBytes) {
    const dtSec = (now - prevNetStats.timestamp) / 1000;
    rxKbps = Math.round(((rxBytes - prevNetStats.rxBytes) / 1024 / dtSec) * 10) / 10;
    txKbps = Math.round(((txBytes - prevNetStats.txBytes) / 1024 / dtSec) * 10) / 10;
  }
  prevNetStats = { timestamp: now, rxBytes, txBytes };

  return {
    iface,
    ip,
    rxKbps,
    txKbps,
    rxTotalMb: Math.round((rxBytes / (1024 * 1024)) * 10) / 10,
    txTotalMb: Math.round((txBytes / (1024 * 1024)) * 10) / 10,
  };
}

async function getTopProcesses() {
  const args =
    process.platform === 'linux'
      ? ['-eo', 'pid,pcpu,pmem,user,comm', '--sort=-%cpu']
      : ['-axo', 'pid,pcpu,pmem,user,comm', '-r'];

  try {
    const { stdout } = await execFileAsync('ps', args, { timeout: 2500 });
    const lines = stdout.trim().split('\n').slice(1, 16);
    return lines
      .map((line) => {
        const match = line.trim().match(/^(\d+)\s+([\d.,]+)\s+([\d.,]+)\s+(\S+)\s+(.+)$/);
        if (!match) return null;
        return {
          pid: parseInt(match[1], 10),
          cpu: parseFloat(match[2].replace(',', '.')) || 0,
          mem: parseFloat(match[3].replace(',', '.')) || 0,
          user: match[4],
          command: match[5].split('/').pop(),
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function getPm2Status() {
  try {
    const { stdout } = await execFileAsync('pm2', ['jlist'], { timeout: 2500 });
    const list = JSON.parse(stdout);
    if (!Array.isArray(list)) return [];
    const now = Date.now();
    return list.map((proc) => ({
      name: proc.name || 'unknown',
      status: proc.pm2_env?.status || 'unknown',
      cpu: proc.monit?.cpu ?? 0,
      memMb: Math.round(((proc.monit?.memory ?? 0) / (1024 * 1024)) * 10) / 10,
      uptimeSec: proc.pm2_env?.pm_uptime ? Math.max(0, Math.floor((now - proc.pm2_env.pm_uptime) / 1000)) : 0,
      restarts: proc.pm2_env?.restart_time ?? 0,
    }));
  } catch {
    return [];
  }
}

export async function getSystemMetrics() {
  const cpuBase = getCpuMetrics();
  const [tempC, memory, disk, network, processes, pm2] = await Promise.all([
    getCpuTempC(),
    getMemoryMetrics(),
    getDiskMetrics(),
    getNetworkMetrics(),
    getTopProcesses(),
    getPm2Status(),
  ]);

  return {
    timestamp: Date.now(),
    host: {
      hostname: os.hostname(),
      platform: os.platform(),
      arch: os.arch(),
      release: os.release(),
      uptimeSec: Math.floor(os.uptime()),
      loadAvg: os.loadavg().map((v) => Math.round(v * 100) / 100),
    },
    cpu: {
      ...cpuBase,
      tempC,
    },
    memory,
    disk,
    network,
    processes,
    pm2,
  };
}

export async function getPm2Logs(maxLines = 30) {
  const errLines = [];
  const outLines = [];
  const home = os.homedir();
  const errFile = `${home}/.pm2/logs/zybot-error.log`;
  const outFile = `${home}/.pm2/logs/zybot-out.log`;

  async function tailFile(filePath) {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      return raw.trim().split('\n').filter(Boolean).slice(-maxLines);
    } catch {
      return [];
    }
  }

  const [errs, outs] = await Promise.all([tailFile(errFile), tailFile(outFile)]);
  errLines.push(...errs);
  outLines.push(...outs);

  return {
    errors: errLines,
    output: outLines,
  };
}

export function restartPm2Zybot() {
  return execFileAsync('pm2', ['restart', 'zybot'], { timeout: 10000 });
}
