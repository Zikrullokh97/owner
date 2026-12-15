import fs from 'node:fs';
import path from 'node:path';
import type { CompatDatabase } from './sqliteCompat.js';
import { UPLOADS_DIR } from './config.js';
import { getBishkekNow } from './timeUtils.js';

/**
 * Generates a clean 16-bit PCM WAV chime buffer with smooth envelope.
 */
function createChimeWav(notes: Array<{ freq: number; startSec: number; durSec: number }>, totalSec: number): Buffer {
  const sampleRate = 22050;
  const numSamples = Math.floor(sampleRate * totalSec);
  const pcm = Buffer.alloc(numSamples * 2);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    for (const n of notes) {
      if (t >= n.startSec && t < n.startSec + n.durSec) {
        const localT = t - n.startSec;
        const attack = Math.min(1, localT / 0.03);
        const decay = Math.exp(-localT * 3.2);
        const env = attack * decay;
        const fundamental = Math.sin(2 * Math.PI * n.freq * localT);
        const harmonic = 0.25 * Math.sin(2 * Math.PI * n.freq * 2 * localT);
        sample += (fundamental + harmonic) * env * 0.45;
      }
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    pcm.writeInt16LE(Math.round(clamped * 32767), i * 2);
  }

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM
  header.writeUInt16LE(1, 20);  // linear PCM
  header.writeUInt16LE(1, 22);  // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]);
}

export function ensureDefaultAudioFiles(db: CompatDatabase): { startId: number; endId: number } {
  const existingStart = db.prepare("SELECT id FROM audio_files WHERE filename = 'default-bell-start.wav'").get() as
    | { id: number }
    | undefined;
  const existingEnd = db.prepare("SELECT id FROM audio_files WHERE filename = 'default-bell-end.wav'").get() as
    | { id: number }
    | undefined;

  let startId = existingStart?.id ?? 0;
  let endId = existingEnd?.id ?? 0;

  const startPath = path.join(UPLOADS_DIR, 'default-bell-start.wav');
  if (!fs.existsSync(startPath)) {
    const wav = createChimeWav(
      [
        { freq: 523.25, startSec: 0.0, durSec: 1.0 }, // C5
        { freq: 659.25, startSec: 0.35, durSec: 1.2 }, // E5
        { freq: 783.99, startSec: 0.7, durSec: 1.8 } // G5
      ],
      2.6
    );
    fs.writeFileSync(startPath, wav);
  }
  if (!startId) {
    const stat = fs.statSync(startPath);
    const res = db
      .prepare(
        `INSERT INTO audio_files (name, original_name, filename, mime_type, size_bytes, category, duration_sec, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'Стандарттык коңгуроо (Башталышы)',
        'default-bell-start.wav',
        'default-bell-start.wav',
        'audio/wav',
        stat.size,
        'bell_start',
        3,
        getBishkekNow().iso
      );
    startId = Number(res.lastInsertRowid);
  }

  const endPath = path.join(UPLOADS_DIR, 'default-bell-end.wav');
  if (!fs.existsSync(endPath)) {
    const wav = createChimeWav(
      [
        { freq: 783.99, startSec: 0.0, durSec: 1.0 }, // G5
        { freq: 659.25, startSec: 0.4, durSec: 1.1 }, // E5
        { freq: 523.25, startSec: 0.8, durSec: 1.8 } // C5
      ],
      2.7
    );
    fs.writeFileSync(endPath, wav);
  }
  if (!endId) {
    const stat = fs.statSync(endPath);
    const res = db
      .prepare(
        `INSERT INTO audio_files (name, original_name, filename, mime_type, size_bytes, category, duration_sec, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'Стандарттык коңгуроо (Аягы)',
        'default-bell-end.wav',
        'default-bell-end.wav',
        'audio/wav',
        stat.size,
        'bell_end',
        3,
        getBishkekNow().iso
      );
    endId = Number(res.lastInsertRowid);
  }

  // Register official bundled MP3s (Exit 60s, Entry 60s, 07:55 Morning Anthem)
  const sourceAudioDir = path.join(process.cwd(), 'data', 'source-audio');
  const bundledTracks: Array<{
    filename: string;
    title: string;
    category: 'bell_start' | 'bell_end' | 'announcement';
    durationSec: number;
    settingKey: string;
  }> = [
    {
      filename: 'bell-exit-60s.mp3',
      title: 'Чыгуу музыкасы (Сабак аяктады — 60 сек)',
      category: 'bell_end',
      durationSec: 60,
      settingKey: 'exit_music_file_id'
    },
    {
      filename: 'bell-entry-60s.mp3',
      title: 'Кирүү музыкасы (Сабакка даярданыңыздар — 60 сек)',
      category: 'bell_start',
      durationSec: 60,
      settingKey: 'entry_music_file_id'
    },
    {
      filename: 'kyrgyzstan-anthem.mp3',
      title: 'Кыргыз Республикасынын Гимни (07:55)',
      category: 'announcement',
      durationSec: 170,
      settingKey: 'anthem_file_id'
    }
  ];

  for (const track of bundledTracks) {
    const srcPath = path.join(sourceAudioDir, track.filename);
    const destPath = path.join(UPLOADS_DIR, track.filename);
    if (fs.existsSync(srcPath) && !fs.existsSync(destPath)) {
      fs.copyFileSync(srcPath, destPath);
    }
    if (!fs.existsSync(destPath)) continue;

    let row = db
      .prepare('SELECT id FROM audio_files WHERE filename = ?')
      .get(track.filename) as { id: number } | undefined;

    if (!row) {
      const stat = fs.statSync(destPath);
      const r = db
        .prepare(
          `INSERT INTO audio_files (name, original_name, filename, mime_type, size_bytes, category, duration_sec, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          track.title,
          track.filename,
          track.filename,
          'audio/mpeg',
          stat.size,
          track.category,
          track.durationSec,
          getBishkekNow().iso
        );
      row = { id: Number(r.lastInsertRowid) };
    }

    // Set default setting if empty or unset
    const curSetting = db.prepare('SELECT value FROM settings WHERE key = ?').get(track.settingKey) as
      | { value: string }
      | undefined;
    if (!curSetting || !curSetting.value) {
      db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
        track.settingKey,
        String(row.id)
      );
    }
  }

  db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('anthem_time', '07:55')").run();
  db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('anthem_enabled', '1')").run();

  return { startId, endId };
}
