import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from '../config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const USAGE_FILE = path.resolve(__dirname, '../../api-usage.json');

function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

function createEmptyState() {
  return {
    groq: {
      total: { requests: 0, audioSeconds: 0, errors: 0 },
      daily: {},
      lastModel: null,
      lastUsedAt: null,
      lastError: null
    },
    gemini: {
      total: { requests: 0, errors: 0, quotaHits: 0 },
      daily: {},
      lastModel: null,
      lastUsedAt: null,
      lastError: null
    },
    recent: []
  };
}

let usageState = null;

function loadUsage() {
  if (usageState) return usageState;
  try {
    if (fs.existsSync(USAGE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf-8'));
      usageState = {
        ...createEmptyState(),
        ...parsed,
        groq: { ...createEmptyState().groq, ...(parsed.groq || {}) },
        gemini: { ...createEmptyState().gemini, ...(parsed.gemini || {}) },
        recent: Array.isArray(parsed.recent) ? parsed.recent : []
      };
      return usageState;
    }
  } catch {}
  usageState = createEmptyState();
  return usageState;
}

function saveUsage() {
  try {
    fs.writeFileSync(USAGE_FILE, JSON.stringify(loadUsage(), null, 2), 'utf-8');
  } catch {}
}

export function recordApiUsage({ provider, model = '', ok = true, audioSeconds = 0, quotaHit = false, error = '' }) {
  if (provider !== 'groq' && provider !== 'gemini') return;
  const state = loadUsage();
  const day = getTodayKey();
  const bucket = state[provider];

  bucket.total.requests = (bucket.total.requests || 0) + 1;
  if (!ok) bucket.total.errors = (bucket.total.errors || 0) + 1;
  if (provider === 'groq' && audioSeconds > 0) {
    bucket.total.audioSeconds = Math.round(((bucket.total.audioSeconds || 0) + audioSeconds) * 10) / 10;
  }
  if (provider === 'gemini' && quotaHit) {
    bucket.total.quotaHits = (bucket.total.quotaHits || 0) + 1;
  }

  if (!bucket.daily[day]) {
    bucket.daily[day] = provider === 'groq'
      ? { requests: 0, audioSeconds: 0, errors: 0 }
      : { requests: 0, errors: 0, quotaHits: 0 };
  }
  bucket.daily[day].requests += 1;
  if (!ok) bucket.daily[day].errors += 1;
  if (provider === 'groq' && audioSeconds > 0) {
    bucket.daily[day].audioSeconds = Math.round((bucket.daily[day].audioSeconds + audioSeconds) * 10) / 10;
  }
  if (provider === 'gemini' && quotaHit) {
    bucket.daily[day].quotaHits += 1;
  }

  // Garder max 30 jours
  const keys = Object.keys(bucket.daily).sort();
  while (keys.length > 30) {
    const oldest = keys.shift();
    delete bucket.daily[oldest];
  }

  if (model) bucket.lastModel = model;
  bucket.lastUsedAt = Date.now();
  if (!ok && error) bucket.lastError = String(error).slice(0, 180);
  if (ok) bucket.lastError = null;

  state.recent.unshift({
    timestamp: Date.now(),
    provider,
    model: model || 'auto',
    ok,
    audioSeconds: audioSeconds ? Math.round(audioSeconds * 10) / 10 : 0,
    detail: ok ? (audioSeconds ? `${Math.round(audioSeconds)}s audio` : 'OK') : String(error || 'Erreur').slice(0, 120)
  });
  if (state.recent.length > 25) state.recent.length = 25;

  saveUsage();
}

export function getApiUsageStats() {
  const state = loadUsage();
  const day = getTodayKey();
  const cfg = getConfig();
  const hasGroq = Boolean(cfg.speech?.groqApiKey || process.env.GROQ_API_KEY);
  const hasGemini = Boolean(cfg.speech?.geminiApiKey || process.env.GEMINI_API_KEY);

  return {
    day,
    groq: {
      configured: hasGroq,
      today: state.groq.daily[day] || { requests: 0, audioSeconds: 0, errors: 0 },
      total: state.groq.total,
      dailyQuotaSeconds: 7200,
      lastModel: state.groq.lastModel,
      lastUsedAt: state.groq.lastUsedAt,
      lastError: state.groq.lastError
    },
    gemini: {
      configured: hasGemini,
      today: state.gemini.daily[day] || { requests: 0, errors: 0, quotaHits: 0 },
      total: state.gemini.total,
      lastModel: state.gemini.lastModel,
      lastUsedAt: state.gemini.lastUsedAt,
      lastError: state.gemini.lastError
    },
    recent: state.recent
  };
}

export function resetApiUsageStats() {
  usageState = createEmptyState();
  saveUsage();
}
