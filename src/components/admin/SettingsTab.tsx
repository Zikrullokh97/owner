import React, { useEffect, useRef, useState } from 'react';
import { Save, Download, Upload, Shield, Database } from 'lucide-react';
import { apiFetch, getToken } from '../../api';
import { LANG_LABELS, t, type Lang } from '../../i18n';

export const SettingsTab: React.FC<{
  lang: Lang;
  onLangChange: (l: Lang) => void;
  dark: boolean;
}> = ({ lang, onLangChange, dark }) => {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [msg, setMsg] = useState('');
  const restoreRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    apiFetch<Record<string, string>>('/api/admin/settings').then(setSettings);
  }, []);

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputCls = `w-full px-3 py-2 rounded-xl border text-sm ${
    dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  const flash = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 3500);
  };

  const saveSettings = async () => {
    await apiFetch('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings)
    });
    if (settings.default_language === 'ky' || settings.default_language === 'uz' || settings.default_language === 'ru') {
      onLangChange(settings.default_language);
    }
    flash('Жөндөөлөр ийгиликтүү сакталды!');
  };

  const changePassword = async () => {
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(passwords)
      });
      setPasswords({ currentPassword: '', newPassword: '' });
      flash('Сырсөз ийгиликтүү өзгөртүлдү!');
    } catch (e) {
      flash(`Ката: ${(e as Error).message}`);
    }
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      await apiFetch('/api/admin/backup/restore', { method: 'POST', body: form });
      flash('Маалымат базасы ийгиликтүү калыбына келтирилди!');
    } catch (err) {
      flash(`Ката: ${(err as Error).message}`);
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {msg && (
        <div className="p-3 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-sm font-semibold">{msg}</div>
      )}

      {/* School & System Settings */}
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <h3 className="font-bold text-lg">{t(lang, 'schoolSettings')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="text-xs opacity-70">Мектептин аталышы</label>
            <input
              value={settings.school_name || ''}
              onChange={e => setSettings({ ...settings, school_name: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-xs opacity-70">Убакыт алкагы (Timezone)</label>
            <input value={settings.timezone || 'Asia/Bishkek'} disabled className={`${inputCls} opacity-60`} />
          </div>
          <div>
            <label className="text-xs opacity-70">Демейки тил</label>
            <select
              value={settings.default_language || 'ky'}
              onChange={e => setSettings({ ...settings, default_language: e.target.value })}
              className={inputCls}
            >
              {(['ky', 'uz', 'ru'] as const).map(l => (
                <option key={l} value={l}>{LANG_LABELS[l]}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs opacity-70">Коңгуроону иштетүү</label>
            <select
              value={settings.bells_enabled || '1'}
              onChange={e => setSettings({ ...settings, bells_enabled: e.target.value })}
              className={inputCls}
            >
              <option value="1">Күйгүзүлгөн</option>
              <option value="0">Өчүрүлгөн</option>
            </select>
          </div>
          <div>
            <label className="text-xs opacity-70">Демейки үн деңгээли (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              value={settings.bell_volume || '85'}
              onChange={e => setSettings({ ...settings, bell_volume: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-xs opacity-70">Автоматтык смена алмашуу убактысы (1-смена → 2-смена)</label>
            <input
              type="time"
              value={settings.shift_switch_time || '13:00'}
              onChange={e => setSettings({ ...settings, shift_switch_time: e.target.value })}
              className={inputCls}
            />
          </div>
        </div>
        <button
          onClick={saveSettings}
          className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
        >
          <Save className="w-4 h-4" /> {t(lang, 'save')}
        </button>
      </div>

      {/* Security: Change Password */}
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <h3 className="font-bold text-lg flex items-center gap-2">
          <Shield className="w-5 h-5 text-indigo-500" />
          {t(lang, 'changePassword')}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input
            type="password"
            placeholder="Учурдагы сырсөз"
            value={passwords.currentPassword}
            onChange={e => setPasswords({ ...passwords, currentPassword: e.target.value })}
            className={inputCls}
          />
          <input
            type="password"
            placeholder="Жаңы сырсөз (мин. 6 белги)"
            value={passwords.newPassword}
            onChange={e => setPasswords({ ...passwords, newPassword: e.target.value })}
            className={inputCls}
          />
        </div>
        <button
          onClick={changePassword}
          className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer"
        >
          {t(lang, 'changePassword')}
        </button>
      </div>

      {/* Database Backup & Restore */}
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <h3 className="font-bold text-lg flex items-center gap-2">
          <Database className="w-5 h-5 text-emerald-500" />
          Маалымат базасы (SQLite)
        </h3>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => {
              const token = getToken();
              window.open(`/api/admin/backup/download?token=${encodeURIComponent(token || '')}`, '_blank');
            }}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" /> {t(lang, 'backupDownload')}
          </button>

          <button
            onClick={() => restoreRef.current?.click()}
            className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4" /> {t(lang, 'backupRestore')}
          </button>
          <input ref={restoreRef} type="file" accept=".sqlite,.db" onChange={handleRestore} className="hidden" />
        </div>
      </div>
    </div>
  );
};
