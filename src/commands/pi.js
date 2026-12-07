import { replyOrEdit } from '../utils/stealth.js';
import { formatShort } from '../utils/ui.js';
import { getSystemMetrics } from '../services/systemMonitor.js';

function formatUptime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}j ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export default {
  name: 'pi',
  aliases: ['sys', 'raspi'],
  description: 'Affiche la santé du Raspberry Pi (CPU, RAM, disque, uptime)',
  adminOnly: true,
  async execute({ sock, msg, jid }) {
    const m = await getSystemMetrics();
    const tempStr = m.cpu?.tempC !== null && m.cpu?.tempC !== undefined ? `${m.cpu.tempC}°C` : 'N/A';
    const ramUsedGb = ((m.memory?.usedBytes || 0) / (1024 ** 3)).toFixed(1);
    const ramTotalGb = ((m.memory?.totalBytes || 0) / (1024 ** 3)).toFixed(1);
    const diskUsedGb = ((m.disk?.usedBytes || 0) / (1024 ** 3)).toFixed(1);
    const diskTotalGb = ((m.disk?.totalBytes || 0) / (1024 ** 3)).toFixed(1);

    const text = formatShort('Raspberry Pi', `CPU ${tempStr} · Uptime ${formatUptime(m.host?.uptimeSec)}`, [
      `RAM : ${ramUsedGb}/${ramTotalGb} Go (${m.memory?.usedPercent || 0}%) · Disque : ${diskUsedGb}/${diskTotalGb} Go (${m.disk?.usedPercent || 0}%)`
    ]);

    await replyOrEdit(sock, jid, msg, text);
  }
};
