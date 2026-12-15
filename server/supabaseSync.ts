import fs from 'node:fs';
import path from 'node:path';
import { UPLOADS_DIR } from './config.js';
import type { CompatDatabase } from './sqliteCompat.js';
import { setSetting } from './db.js';

function getSupabaseConfig(): { url: string; key: string } | null {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return null;
  return { url, key };
}

function sbHeaders(key: string, extra?: Record<string, string>) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...extra
  };
}

export async function syncAudioFileToSupabase(
  row: {
    id: number;
    name: string;
    original_name: string;
    filename: string;
    mime_type: string;
    size_bytes: number;
    category: string;
    duration_sec: number;
    created_at: string;
  },
  buffer: Buffer
): Promise<void> {
  const cfg = getSupabaseConfig();
  if (!cfg) return;

  try {
    const res = await fetch(`${cfg.url}/rest/v1/edusphere_audio_files`, {
      method: 'POST',
      headers: sbHeaders(cfg.key, { Prefer: 'resolution=merge-duplicates' }),
      body: JSON.stringify({
        ...row,
        data_base64: buffer.toString('base64')
      })
    });
    if (!res.ok) {
      console.warn('Supabase audio sync failed:', res.status, await res.text());
    }
  } catch (err) {
    console.warn('Supabase audio sync error:', err);
  }
}

export async function deleteAudioFileFromSupabase(id: number): Promise<void> {
  const cfg = getSupabaseConfig();
  if (!cfg) return;

  try {
    await fetch(`${cfg.url}/rest/v1/edusphere_audio_files?id=eq.${id}`, {
      method: 'DELETE',
      headers: sbHeaders(cfg.key)
    });
  } catch (err) {
    console.warn('Supabase audio delete error:', err);
  }
}

export async function syncBellSettingsToSupabase(entries: Array<{ key: string; value: string }>): Promise<void> {
  const cfg = getSupabaseConfig();
  if (!cfg || entries.length === 0) return;

  try {
    const res = await fetch(`${cfg.url}/rest/v1/edusphere_bell_settings`, {
      method: 'POST',
      headers: sbHeaders(cfg.key, { Prefer: 'resolution=merge-duplicates' }),
      body: JSON.stringify(entries)
    });
    if (!res.ok) {
      console.warn('Supabase bell settings sync failed:', res.status, await res.text());
    }
  } catch (err) {
    console.warn('Supabase bell settings sync error:', err);
  }
}

export async function restoreAudioAndSettingsFromSupabase(db: CompatDatabase): Promise<void> {
  const cfg = getSupabaseConfig();
  if (!cfg) return;

  try {
    // 1. Restore uploaded audio files
    const audioRes = await fetch(
      `${cfg.url}/rest/v1/edusphere_audio_files?select=*&order=id.asc`,
      { headers: sbHeaders(cfg.key) }
    );
    if (audioRes.ok) {
      const rows = (await audioRes.json()) as Array<{
        id: number;
        name: string;
        original_name: string;
        filename: string;
        mime_type: string;
        size_bytes: number;
        category: string;
        duration_sec: number;
        data_base64: string;
        created_at: string;
      }>;
      for (const r of rows) {
        if (!r.filename || !r.data_base64) continue;
        const safeName = path.basename(r.filename);
        const dest = path.join(UPLOADS_DIR, safeName);
        if (!fs.existsSync(dest)) {
          fs.writeFileSync(dest, Buffer.from(r.data_base64, 'base64'));
        }
        db.prepare(
          `INSERT OR REPLACE INTO audio_files
           (id, name, original_name, filename, mime_type, size_bytes, category, duration_sec, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          r.id,
          r.name,
          r.original_name,
          safeName,
          r.mime_type,
          r.size_bytes,
          r.category,
          r.duration_sec || 5,
          r.created_at
        );
      }
      if (rows.length > 0) {
        console.log(`Restored ${rows.length} persistent audio file(s) from Supabase`);
      }
    }

    // 2. Restore bell & music settings
    const setRes = await fetch(`${cfg.url}/rest/v1/edusphere_bell_settings?select=key,value`, {
      headers: sbHeaders(cfg.key)
    });
    if (setRes.ok) {
      const sRows = (await setRes.json()) as Array<{ key: string; value: string }>;
      for (const sr of sRows) {
        if (sr.key === 'bell_schedules_json') {
          try {
            const scheds = JSON.parse(sr.value) as Array<{
              shift: number;
              lesson_number: number;
              start_time: string;
              end_time: string;
              start_sound_id: number | null;
              end_sound_id: number | null;
              enabled: number;
            }>;
            for (const sc of scheds) {
              db.prepare(
                `UPDATE bell_schedules
                 SET start_time = ?, end_time = ?, start_sound_id = ?, end_sound_id = ?, enabled = ?
                 WHERE shift = ? AND lesson_number = ?`
              ).run(
                sc.start_time,
                sc.end_time,
                sc.start_sound_id ?? null,
                sc.end_sound_id ?? null,
                sc.enabled ?? 1,
                sc.shift,
                sc.lesson_number
              );
            }
          } catch {
            // ignore malformed schedule snapshot
          }
        } else {
          setSetting(db, sr.key, sr.value);
        }
      }
      if (sRows.length > 0) {
        console.log(`Restored ${sRows.length} bell/music setting(s) from Supabase`);
      }
    }
  } catch (err) {
    console.warn('Supabase restore error:', err);
  }
}
