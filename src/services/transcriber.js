import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getConfig } from '../config.js';
import { generateWithGemini } from './geminiService.js';
import { recordApiUsage } from './apiUsageStore.js';

/**
 * Récupère les clés API configurées (depuis process.env, .env ou config.json)
 */
export function getSpeechKeys() {
  const possiblePaths = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(os.homedir(), '.env'),
    path.resolve(os.homedir(), 'zybot/.env')
  ];

  for (const p of possiblePaths) {
    try {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, 'utf-8');
        for (const line of raw.split('\n')) {
          const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
          if (m) {
            const k = m[1];
            const v = (m[2] || '').trim().replace(/^['"]|['"]$/g, '');
            if (v && !process.env[k]) {
              process.env[k] = v;
            }
          }
        }
      }
    } catch {}
  }

  const config = getConfig();
  return {
    groqKey: process.env.GROQ_API_KEY || config.speech?.groqApiKey,
    geminiKey: process.env.GEMINI_API_KEY || config.speech?.geminiApiKey
  };
}

const WHISPER_HALLUCINATION_PATTERNS = [
  /^sous-?titr(e|age)/i,
  /^merci d['’]avoir regard[ée]/i,
  /^amara\.org/i
];

export function cleanWhisperArtifacts(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) return '';
  if (WHISPER_HALLUCINATION_PATTERNS.some((re) => re.test(cleaned)) && cleaned.split(/\s+/).length <= 8) {
    return '';
  }
  return cleaned;
}

export function isSuspiciouslyShort(text, durationSec) {
  const cleaned = cleanWhisperArtifacts(text);
  if (!cleaned) return true;
  if (!durationSec || durationSec < 8) return false;
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  const minExpectedWords = Math.min(12, Math.max(4, Math.floor(durationSec / 4)));
  return words < minExpectedWords;
}

/**
 * Transcrit directement un buffer audio OGG en mémoire via l'API Groq (whisper-large-v3-turbo)
 * @param {Buffer} audioBuffer
 * @param {number} [durationSec=0]
 * @returns {Promise<string>}
 */
export async function transcribeAudioBuffer(audioBuffer, durationSec = 0) {
  if (!audioBuffer || audioBuffer.length === 0) {
    throw new Error('Buffer audio vide.');
  }

  const { groqKey } = getSpeechKeys();
  if (!groqKey) {
    throw new Error('Variable d\'environnement GROQ_API_KEY manquante pour la transcription vocale.');
  }

  const formData = new FormData();
  const blob = new Blob([audioBuffer], { type: 'audio/ogg' });
  formData.append('file', blob, 'audio.ogg');
  formData.append('model', 'whisper-large-v3-turbo');

  let res;
  try {
    res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: formData,
      signal: AbortSignal.timeout(25000)
    });
  } catch (err) {
    recordApiUsage({ provider: 'groq', model: 'whisper-large-v3-turbo', ok: false, audioSeconds: durationSec, error: err.message });
    throw err;
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    const errMsg = `Groq HTTP ${res.status}: ${errBody.slice(0, 120)}`;
    recordApiUsage({ provider: 'groq', model: 'whisper-large-v3-turbo', ok: false, audioSeconds: durationSec, error: errMsg });
    throw new Error(errMsg);
  }

  const data = await res.json();
  const text = cleanWhisperArtifacts(data.text);
  recordApiUsage({ provider: 'groq', model: 'whisper-large-v3-turbo', ok: true, audioSeconds: durationSec });
  if (!text) {
    throw new Error('Aucun texte détecté dans le message vocal.');
  }
  return text;
}

/**
 * Résume un message ou un texte vocal en 1 à 2 phrases directes et naturelles
 * @param {string} text - Contenu à résumer
 * @returns {Promise<string>}
 */
export async function summarizeBriefly(text) {
  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    throw new Error('Aucun texte à résumer.');
  }

  const cleanText = text.trim();
  if (cleanText.length < 25) {
    return cleanText;
  }

  const { groqKey, geminiKey } = getSpeechKeys();
  const prompt = `Voici un message (ou la transcription d'une note vocale) reçu sur WhatsApp :\n"""\n${cleanText}\n"""\n\nRésume en 1 à 2 phrases directes et naturelles en français ce que la personne veut, demande ou dit d'important. Reste très concis, sans fioritures ni formule de politesse.`;

  // 1. Tenter Groq (ultra-rapide, ~0.2s)
  if (groqKey) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 180,
          temperature: 0.3
        })
      });

      if (res.ok) {
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content?.trim();
        if (content) return content;
      }
    } catch {}
  }

  // 2. Tenter Gemini
  if (geminiKey) {
    try {
      const { text: content } = await generateWithGemini({
        prompt,
        maxTokens: 180,
        temperature: 0.3,
        geminiKey
      });
      if (content) return content;
    } catch {}
  }

  throw new Error('Pour utiliser /bref, ajoutez une clé gratuite Groq ou Gemini dans config.json ("speech": { "groqApiKey": "..." ou "geminiApiKey": "..." }).');
}
