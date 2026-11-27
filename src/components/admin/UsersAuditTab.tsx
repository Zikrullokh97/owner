import React, { useEffect, useState } from 'react';
import { Shield, UserPlus, Trash2, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../api';

interface UserRow {
  id: number;
  username: string;
  role: string;
  phone: string;
  teacher_id: number | null;
  teacher_name?: string | null;
  active: number;
  created_at: string;
}

interface AuditPayload {
  attendanceAudits: Array<{
    id: number;
    event_type: string;
    actor_role: string;
    actor_username?: string | null;
    teacher_name?: string | null;
    ip_address: string;
    details_json: string;
    created_at: string;
  }>;
  systemLogs: Array<{
    id: number;
    level: string;
    category: string;
    message: string;
    details_json: string;
    created_at: string;
  }>;
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Супер Администратор (admin)',
  super_admin: 'Супер Администратор',
  director: 'Мектеп директору',
  academic_head: 'Окуу бөлүмүнүн башчысы (Завуч)',
  teacher: 'Мугалим',
  display_client: 'Экран клиенти'
};

export const UsersAuditTab: React.FC<{ dark: boolean; mode: 'users' | 'audit' }> = ({ dark, mode }) => {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [audits, setAudits] = useState<AuditPayload | null>(null);
  const [newUser, setNewUser] = useState({ username: '', password: '', role: 'academic_head', phone: '' });
  const [msg, setMsg] = useState('');

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputCls = `px-3 py-1.5 rounded-xl border text-sm ${
    dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  const loadUsers = async () => {
    const res = await apiFetch<UserRow[]>('/api/admin/users');
    setUsers(res);
  };

  const loadAudits = async () => {
    const res = await apiFetch<AuditPayload>('/api/admin/audit-logs?limit=200');
    setAudits(res);
  };

  useEffect(() => {
    if (mode === 'users') loadUsers();
    else loadAudits();
  }, [mode]);

  if (mode === 'audit') {
    return (
      <div className="space-y-5">
        <div className={`p-5 rounded-2xl border ${card} space-y-3`}>
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Shield className="w-5 h-5 text-indigo-500" />
              Коопсуздук жана QR Катышуу Аудит Журналы
            </h3>
            <button
              onClick={loadAudits}
              className="px-3 py-1.5 rounded-xl bg-slate-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Жаңыртуу
            </button>
          </div>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className={dark ? 'bg-slate-800/70' : 'bg-slate-100'}>
                  <th className="p-2 text-left">Убакыт</th>
                  <th className="p-2 text-left">Окуя</th>
                  <th className="p-2 text-left">Колдонуучу / Мугалим</th>
                  <th className="p-2 text-left">IP</th>
                  <th className="p-2 text-left">Деталдар</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/20">
                {(audits?.attendanceAudits || []).map(a => (
                  <tr key={a.id}>
                    <td className="p-2 font-mono whitespace-nowrap">{a.created_at.slice(0, 19).replace('T', ' ')}</td>
                    <td className="p-2 font-bold">{a.event_type}</td>
                    <td className="p-2">{a.teacher_name || a.actor_username || a.actor_role}</td>
                    <td className="p-2 font-mono">{a.ip_address || '—'}</td>
                    <td className="p-2 font-mono text-[11px] opacity-75 max-w-[300px] truncate">{a.details_json}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className={`p-5 rounded-2xl border ${card} space-y-3`}>
          <h3 className="font-bold text-base">Системалык журнал (Activity Logs)</h3>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className={dark ? 'bg-slate-800/70' : 'bg-slate-100'}>
                  <th className="p-2 text-left">Убакыт</th>
                  <th className="p-2 text-left">Категория</th>
                  <th className="p-2 text-left">Билдирүү</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/20">
                {(audits?.systemLogs || []).map(l => (
                  <tr key={l.id}>
                    <td className="p-2 font-mono whitespace-nowrap">{l.created_at.slice(0, 19).replace('T', ' ')}</td>
                    <td className="p-2 font-bold uppercase">{l.category}</td>
                    <td className="p-2">{l.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 text-sm font-semibold">
          {msg}
        </div>
      )}

      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <h3 className="font-bold text-base flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-indigo-500" />
          Жаңы колдонуучу кошуу (RBAC Ролдор)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <input
            placeholder="Логин"
            value={newUser.username}
            onChange={e => setNewUser({ ...newUser, username: e.target.value })}
            className={inputCls}
          />
          <input
            type="password"
            placeholder="Сырсөз (мин. 6 белги)"
            value={newUser.password}
            onChange={e => setNewUser({ ...newUser, password: e.target.value })}
            className={inputCls}
          />
          <select
            value={newUser.role}
            onChange={e => setNewUser({ ...newUser, role: e.target.value })}
            className={inputCls}
          >
            <option value="super_admin">Супер Администратор</option>
            <option value="director">Мектеп директору</option>
            <option value="academic_head">Окуу бөлүмүнүн башчысы (Завуч)</option>
            <option value="display_client">Экран клиенти</option>
          </select>
          <input
            placeholder="Телефон (милдеттүү эмес)"
            value={newUser.phone}
            onChange={e => setNewUser({ ...newUser, phone: e.target.value })}
            className={inputCls}
          />
          <button
            onClick={async () => {
              try {
                await apiFetch('/api/admin/users', { method: 'POST', body: JSON.stringify(newUser) });
                setNewUser({ username: '', password: '', role: 'academic_head', phone: '' });
                setMsg('Колдонуучу ийгиликтүү кошулду!');
                loadUsers();
              } catch (e) {
                setMsg(`Ката: ${(e as Error).message}`);
              }
            }}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
          >
            Кошуу
          </button>
        </div>
      </div>

      <div className={`p-5 rounded-2xl border ${card} overflow-x-auto`}>
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className={dark ? 'bg-slate-800/70' : 'bg-slate-100'}>
              <th className="p-2.5 text-left">ID</th>
              <th className="p-2.5 text-left">Логин</th>
              <th className="p-2.5 text-left">Роль</th>
              <th className="p-2.5 text-left">Телефон / Мугалим</th>
              <th className="p-2.5 text-left">Абалы</th>
              <th className="p-2.5 text-right">Аракет</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/20">
            {users.map(u => (
              <tr key={u.id}>
                <td className="p-2.5 font-mono">#{u.id}</td>
                <td className="p-2.5 font-bold">{u.username}</td>
                <td className="p-2.5">{ROLE_LABELS[u.role] || u.role}</td>
                <td className="p-2.5">
                  {u.teacher_name ? `${u.teacher_name} (${u.phone || '—'})` : u.phone || '—'}
                </td>
                <td className="p-2.5">
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold ${
                      u.active ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'
                    }`}
                  >
                    {u.active ? 'Активдүү' : 'Өчүрүлгөн'}
                  </span>
                </td>
                <td className="p-2.5 text-right">
                  {u.id !== 1 && (
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
                        loadUsers();
                      }}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
