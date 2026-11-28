import React, { useEffect, useState } from 'react';
import { getToken } from '../api';

type Version = {
  id: number; title: string; owner_id: number; author: string; version: number;
  filename: string; submitted_at: string; approved_at: string | null; approver: string | null;
};
type Listing = { rows: Version[]; reviewer: boolean; userId: number };

export function DocumentsPage() {
  const account = new URLSearchParams(location.search).get('account');
  const teacherToken = localStorage.getItem('edusphere_teacher_token');
  const staffToken = getToken();
  const teacher = account === 'teacher' || (!account && !staffToken);
  const choose = !account && Boolean(teacherToken && staffToken);
  const token = choose ? null : teacher ? teacherToken : staffToken;
  const [data, setData] = useState<Listing | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);

  async function request(path: string, options: RequestInit = {}) {
    const response = await fetch('/api/documents' + path, {
      ...options, headers: { Authorization: 'Bearer ' + token }, cache: 'no-store'
    });
    if (response.status === 401) setExpired(true);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || 'So‘rov bajarilmadi (' + response.status + ')');
    }
    return response;
  }
  async function refresh() {
    setData(await (await request('/')).json());
  }
  useEffect(() => {
    if (token) refresh().catch(err => setError(err.message));
  }, [token]);

  async function submit(event: React.FormEvent<HTMLFormElement>, path: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await request(path, { method: 'POST', body });
      form.reset();
      await refresh();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function download(row: Version) {
    try {
      const response = await request('/' + row.id + '/' + row.version + '/file');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = row.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) { setError((err as Error).message); }
  }

  const button = 'rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50';
  return <main className="min-h-screen bg-slate-100 text-slate-900 p-5">
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-3xl font-bold">Hujjatlar</h1>
      {(!token || expired) ? <nav className="flex gap-5 underline">
        <a href={choose ? '?account=teacher' : '/attend?next=documents'}>O‘qituvchi kabineti</a>
        <a href={choose ? '?account=staff' : '/admin?next=documents'}>Rahbariyat kabineti</a>
      </nav> : <>
        <a className="underline" href={teacher ? '/attend' : '/admin'}>← {teacher ? 'Davomat' : 'Boshqaruv paneli'}</a>
        <form className="my-5 grid gap-3 rounded-xl bg-white p-5" onSubmit={event => submit(event, '/')}>
          <label>Hujjat nomi <input required maxLength={200} name="title" className="block w-full rounded border p-2" /></label>
          <label>Fayl (5 MB gacha) <input className="block" required type="file" name="file" /></label>
          <button disabled={busy} className={button}>Tasdiqlashga yuborish</button>
        </form>
        {data?.rows.length === 0 && <p>Hozircha hujjatlar yo‘q.</p>}
        {data?.rows.map((row, index) => {
          const latest = row.id !== data.rows[index - 1]?.id;
          return <article key={row.id + '-' + row.version} className="space-y-2 rounded-xl bg-white p-4">
            <h2 className="text-lg font-bold">{row.title} · v{row.version}</h2>
            <p>{row.author} · {row.submitted_at} UTC</p>
            <p>{row.approved_at ? 'Tasdiqladi: ' + row.approver + ' · ' + row.approved_at + ' UTC' : latest ? 'Tasdiqlash kutilmoqda' : 'Oldingi versiya'}</p>
            <button className="underline" onClick={() => download(row)}>{row.filename} ↓</button>
            {latest && row.owner_id === data.userId && <form className="flex flex-wrap gap-2" onSubmit={event => submit(event, '/' + row.id + '/versions')}>
              <input aria-label="Yangi versiya fayli" required name="file" type="file" />
              <button disabled={busy} className={button}>Yangi versiyani yuborish</button>
            </form>}
            {latest && data.reviewer && !row.approved_at && row.owner_id !== data.userId &&
              <form onSubmit={event => submit(event, '/' + row.id + '/' + row.version + '/approve')}>
                <button disabled={busy} className={button}>Tasdiqlash</button>
              </form>}
          </article>;
        })}
      </>}
      {error && <p role="alert" className="text-red-800">{error}</p>}
    </div>
  </main>;
}
