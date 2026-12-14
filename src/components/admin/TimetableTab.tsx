import React, { useEffect, useRef, useState } from 'react';
import { Download, Upload, FileSpreadsheet, Plus, Trash2, AlertCircle, Pencil } from 'lucide-react';
import { apiFetch, getToken } from '../../api';
import { getDayName, t, type Lang } from '../../i18n';

interface ClassItem { id: number; name: string; grade: number; shift: number; student_count: number; display_order: number }
interface SubjectItem { id: number; name: string; short_name: string; color: string }
interface TeacherItem { id: number; full_name: string; short_name: string; phone: string }
interface RoomItem { id: number; name: string; building: string; floor: number; capacity: number }
interface TimetableEntry {
  id: number;
  class_id: number;
  day_of_week: number;
  shift: number;
  lesson_number: number;
  subject_id: number | null;
  teacher_id: number | null;
  classroom_id: number | null;
  status: 'normal' | 'substitution' | 'cancelled';
  substitute_teacher_id: number | null;
  note: string;
  subject_name?: string;
  subject_short?: string;
  teacher_short?: string;
  sub_teacher_short?: string;
  room_name?: string;
}

export const TimetableTab: React.FC<{
  lang: Lang;
  dark: boolean;
  initialSubTab?: 'grid' | 'classes' | 'subjects' | 'teachers' | 'rooms';
}> = ({ lang, dark, initialSubTab = 'grid' }) => {
  const [subTab, setSubTab] = useState<'grid' | 'classes' | 'subjects' | 'teachers' | 'rooms'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [shift, setShift] = useState<1 | 2 | 3>(1);
  const [day, setDay] = useState<number>(1);

  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherItem[]>([]);
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [importMsg, setImportMsg] = useState<string>('');

  const [editingCell, setEditingCell] = useState<{
    classItem: ClassItem;
    lessonNumber: number;
    subject_id: string;
    teacher_id: string;
    classroom_id: string;
    status: 'normal' | 'substitution' | 'cancelled';
    substitute_teacher_id: string;
    note: string;
  } | null>(null);
  const [cellError, setCellError] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // New entity forms
  const [newClass, setNewClass] = useState({ name: '', grade: 1, shift: 1, student_count: 28 });
  const [newSubject, setNewSubject] = useState({ name: '', short_name: '', color: '#3B82F6' });
  const [newTeacher, setNewTeacher] = useState({ full_name: '', short_name: '', phone: '' });
  const [newRoom, setNewRoom] = useState({ name: '', building: 'Башкы корпус', floor: 1, capacity: 30 });

  // Edit entity modal & feedback banner
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null);
  const [editingSubject, setEditingSubject] = useState<SubjectItem | null>(null);
  const [editingTeacher, setEditingTeacher] = useState<TeacherItem | null>(null);
  const [editingRoom, setEditingRoom] = useState<RoomItem | null>(null);

  const showFeedback = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const loadMetadata = async () => {
    const [c, s, tr, r] = await Promise.all([
      apiFetch<ClassItem[]>('/api/admin/classes'),
      apiFetch<SubjectItem[]>('/api/admin/subjects'),
      apiFetch<TeacherItem[]>('/api/admin/teachers'),
      apiFetch<RoomItem[]>('/api/admin/classrooms')
    ]);
    setClasses(c);
    setSubjects(s);
    setTeachers(tr);
    setRooms(r);
  };

  const loadTimetable = async () => {
    const data = await apiFetch<TimetableEntry[]>(`/api/admin/timetable?shift=${shift}&day=${day}`);
    setEntries(data);
  };

  useEffect(() => {
    loadMetadata();
  }, []);

  useEffect(() => {
    loadTimetable();
  }, [shift, day]);

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputCls = `w-full px-3 py-2 rounded-xl border text-sm ${
    dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  const openCellEditor = (cls: ClassItem, lessonNumber: number) => {
    const existing = entries.find(e => e.class_id === cls.id && e.lesson_number === lessonNumber);
    setCellError('');
    setEditingCell({
      classItem: cls,
      lessonNumber,
      subject_id: existing?.subject_id ? String(existing.subject_id) : '',
      teacher_id: existing?.teacher_id ? String(existing.teacher_id) : '',
      classroom_id: existing?.classroom_id ? String(existing.classroom_id) : '',
      status: existing?.status || 'normal',
      substitute_teacher_id: existing?.substitute_teacher_id ? String(existing.substitute_teacher_id) : '',
      note: existing?.note || ''
    });
  };

  const saveCell = async () => {
    if (!editingCell) return;
    setCellError('');
    try {
      await apiFetch('/api/admin/timetable', {
        method: 'PUT',
        body: JSON.stringify({
          class_id: editingCell.classItem.id,
          day_of_week: day,
          shift,
          lesson_number: editingCell.lessonNumber,
          subject_id: editingCell.subject_id ? Number(editingCell.subject_id) : null,
          teacher_id: editingCell.teacher_id ? Number(editingCell.teacher_id) : null,
          classroom_id: editingCell.classroom_id ? Number(editingCell.classroom_id) : null,
          status: editingCell.status,
          substitute_teacher_id: editingCell.substitute_teacher_id ? Number(editingCell.substitute_teacher_id) : null,
          note: editingCell.note
        })
      });
      setEditingCell(null);
      await loadTimetable();
    } catch (e) {
      setCellError((e as Error).message);
    }
  };

  const handleExport = () => {
    const token = getToken();
    window.open(`/api/admin/timetable/export?token=${encodeURIComponent(token || '')}`, '_blank');
  };

  const handleTemplate = () => {
    const token = getToken();
    window.open(`/api/admin/timetable/template?token=${encodeURIComponent(token || '')}`, '_blank');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await apiFetch<{ imported: number; errors: string[] }>('/api/admin/timetable/import', {
        method: 'POST',
        body: form
      });
      setImportMsg(`Ийгиликтүү импорттолду: ${res.imported} сабак${res.errors.length ? ` (Ката: ${res.errors.length})` : ''}`);
      await loadMetadata();
      await loadTimetable();
    } catch (err) {
      setImportMsg(`Импорт катасы: ${(err as Error).message}`);
    }
    e.target.value = '';
  };

  const shiftClasses = classes.filter(c => c.shift === shift);

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['grid', t(lang, 'timetable')],
              ['classes', t(lang, 'classCol')],
              ['subjects', t(lang, 'subject')],
              ['teachers', t(lang, 'teacher')],
              ['rooms', t(lang, 'classroom')]
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                subTab === id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : dark
                  ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab === 'grid' && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleTemplate}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-700 hover:bg-slate-600 text-white flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {t(lang, 'templateExcel')}
            </button>
            <button
              onClick={handleExport}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {t(lang, 'exportExcel')}
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {t(lang, 'importExcel')}
            </button>
            <input ref={fileInputRef} type="file" accept=".xlsx,.xls" onChange={handleImportFile} className="hidden" />
          </div>
        )}
      </div>

      {importMsg && (
        <div className="p-3 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-sm font-medium">{importMsg}</div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-sm font-semibold ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
              : 'bg-rose-500/15 border-rose-500/30 text-rose-500'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {subTab === 'grid' && (
        <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
          {/* Shift & Day Selectors */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex gap-2">
              {([1, 2, 3] as const).map(s => (
                <button
                  key={s}
                  onClick={() => setShift(s)}
                  className={`px-4 py-1.5 rounded-lg text-sm font-bold cursor-pointer ${
                    shift === s
                      ? 'bg-blue-600 text-white'
                      : dark
                      ? 'bg-slate-800 text-slate-300'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {s}-{t(lang, 'shift')}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6].map(d => (
                <button
                  key={d}
                  onClick={() => setDay(d)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    day === d
                      ? 'bg-indigo-600 text-white'
                      : dark
                      ? 'bg-slate-800 text-slate-300'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {getDayName(lang, d)}
                </button>
              ))}
            </div>
          </div>

          {/* Grid Table */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className={dark ? 'bg-slate-800/80' : 'bg-slate-100'}>
                  <th className="p-2.5 text-left font-bold border border-slate-700/20 w-24">{t(lang, 'classCol')}</th>
                  {[1, 2, 3, 4, 5, 6, 7].map(l => (
                    <th key={l} className="p-2.5 text-center font-bold border border-slate-700/20 min-w-[130px]">
                      {l}-{t(lang, 'lesson')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shiftClasses.map(cls => (
                  <tr key={cls.id}>
                    <td className="p-2.5 font-extrabold border border-slate-700/20">{cls.name}</td>
                    {[1, 2, 3, 4, 5, 6, 7].map(l => {
                      const entry = entries.find(e => e.class_id === cls.id && e.lesson_number === l);
                      const bg =
                        entry?.status === 'cancelled'
                          ? 'bg-rose-500/15 border-rose-500/40'
                          : entry?.status === 'substitution'
                          ? 'bg-amber-500/15 border-amber-500/40'
                          : '';
                      return (
                        <td
                          key={l}
                          onClick={() => openCellEditor(cls, l)}
                          className={`p-2 border border-slate-700/20 cursor-pointer hover:bg-indigo-500/10 transition ${bg}`}
                        >
                          {entry && entry.subject_name ? (
                            <div>
                              <div className="font-bold text-xs flex items-center justify-between gap-1">
                                <span className={entry.status === 'cancelled' ? 'line-through text-rose-500' : ''}>
                                  {entry.subject_short || entry.subject_name}
                                </span>
                                {entry.room_name && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-500/20 font-mono">
                                    {entry.room_name}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] opacity-75 truncate mt-0.5">
                                {entry.status === 'substitution'
                                  ? `↻ ${entry.sub_teacher_short || entry.teacher_short}`
                                  : entry.status === 'cancelled'
                                  ? t(lang, 'cancelled')
                                  : entry.teacher_short}
                              </div>
                            </div>
                          ) : (
                            <div className="text-center text-xs opacity-30">+</div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Classes Management */}
      {subTab === 'classes' && (
        <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              placeholder="Класс (мис: 9В)"
              value={newClass.name}
              onChange={e => setNewClass({ ...newClass, name: e.target.value })}
              className={inputCls}
            />
            <input
              type="number"
              placeholder="Параллель (1-11)"
              value={newClass.grade}
              onChange={e => setNewClass({ ...newClass, grade: Number(e.target.value) })}
              className={inputCls}
            />
            <select
              value={newClass.shift}
              onChange={e => setNewClass({ ...newClass, shift: Number(e.target.value) })}
              className={inputCls}
            >
              <option value={1}>1-смена</option>
              <option value={2}>2-смена</option>
              <option value={3}>3-смена</option>
            </select>
            <input
              type="number"
              placeholder="Окуучу саны"
              value={newClass.student_count}
              onChange={e => setNewClass({ ...newClass, student_count: Number(e.target.value) })}
              className={inputCls}
            />
            <button
              onClick={async () => {
                if (!newClass.name.trim()) {
                  showFeedback('err', 'Класстын аталышын жазыңыз (мис: 9В)');
                  return;
                }
                try {
                  await apiFetch('/api/admin/classes', { method: 'POST', body: JSON.stringify(newClass) });
                  setNewClass({ name: '', grade: 1, shift: 1, student_count: 28 });
                  await loadMetadata();
                  showFeedback('ok', 'Класс ийгиликтүү кошулду!');
                } catch (err) {
                  showFeedback('err', `Ката: ${(err as Error).message}`);
                }
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> {t(lang, 'add')}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
            {classes.map(c => (
              <div key={c.id} className="p-3 rounded-xl border border-slate-700/20 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold truncate">{c.name}</div>
                  <div className="text-xs opacity-60">{c.shift}-смена • {c.student_count} ок.</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setEditingClass({ ...c })}
                    title="Өзгөртүү"
                    className="text-indigo-500 hover:bg-indigo-500/10 p-1.5 rounded-lg cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/admin/classes/${c.id}`, { method: 'DELETE' });
                        await loadMetadata();
                        showFeedback('ok', `${c.name} өчүрүлдү`);
                      } catch (err) {
                        showFeedback('err', `Ката: ${(err as Error).message}`);
                      }
                    }}
                    className="text-rose-500 hover:bg-rose-500/10 p-1.5 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Subjects Management */}
      {subTab === 'subjects' && (
        <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              placeholder="Предмет аты"
              value={newSubject.name}
              onChange={e => setNewSubject({ ...newSubject, name: e.target.value })}
              className={inputCls}
            />
            <input
              placeholder="Кыскача аты"
              value={newSubject.short_name}
              onChange={e => setNewSubject({ ...newSubject, short_name: e.target.value })}
              className={inputCls}
            />
            <input
              type="color"
              value={newSubject.color}
              onChange={e => setNewSubject({ ...newSubject, color: e.target.value })}
              className="h-10 w-full rounded-xl cursor-pointer"
            />
            <button
              onClick={async () => {
                if (!newSubject.name.trim()) {
                  showFeedback('err', 'Предметтин аталышын жазыңыз');
                  return;
                }
                try {
                  await apiFetch('/api/admin/subjects', { method: 'POST', body: JSON.stringify(newSubject) });
                  setNewSubject({ name: '', short_name: '', color: '#3B82F6' });
                  await loadMetadata();
                  showFeedback('ok', 'Предмет ийгиликтүү кошулду!');
                } catch (err) {
                  showFeedback('err', `Ката: ${(err as Error).message}`);
                }
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> {t(lang, 'add')}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {subjects.map(s => (
              <div key={s.id} className="p-3 rounded-xl border border-slate-700/20 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ background: s.color }} />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{s.name}</div>
                    <div className="text-xs opacity-60 truncate">{s.short_name}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setEditingSubject({ ...s })}
                    title="Өзгөртүү"
                    className="text-indigo-500 hover:bg-indigo-500/10 p-1.5 rounded-lg cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/admin/subjects/${s.id}`, { method: 'DELETE' });
                        await loadMetadata();
                        showFeedback('ok', `${s.name} өчүрүлдү`);
                      } catch (err) {
                        showFeedback('err', `Ката: ${(err as Error).message}`);
                      }
                    }}
                    className="text-rose-500 hover:bg-rose-500/10 p-1.5 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Teachers Management */}
      {subTab === 'teachers' && (
        <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              placeholder="Толук аты-жөнү"
              value={newTeacher.full_name}
              onChange={e => setNewTeacher({ ...newTeacher, full_name: e.target.value })}
              className={inputCls}
            />
            <input
              placeholder="Кыскача (мис: Алимова А.)"
              value={newTeacher.short_name}
              onChange={e => setNewTeacher({ ...newTeacher, short_name: e.target.value })}
              className={inputCls}
            />
            <input
              placeholder="Телефон"
              value={newTeacher.phone}
              onChange={e => setNewTeacher({ ...newTeacher, phone: e.target.value })}
              className={inputCls}
            />
            <button
              onClick={async () => {
                if (!newTeacher.full_name.trim()) {
                  showFeedback('err', 'Мугалимдин толук аты-жөнүн жазыңыз');
                  return;
                }
                try {
                  await apiFetch('/api/admin/teachers', { method: 'POST', body: JSON.stringify(newTeacher) });
                  setNewTeacher({ full_name: '', short_name: '', phone: '' });
                  await loadMetadata();
                  showFeedback('ok', 'Мугалим ийгиликтүү кошулду!');
                } catch (err) {
                  showFeedback('err', `Ката: ${(err as Error).message}`);
                }
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> {t(lang, 'add')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {teachers.map(tr => (
              <div key={tr.id} className="p-3 rounded-xl border border-slate-700/20 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">{tr.full_name}</div>
                  <div className="text-xs opacity-60 truncate">{tr.short_name} • {tr.phone}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setEditingTeacher({ ...tr })}
                    title="Өзгөртүү"
                    className="text-indigo-500 hover:bg-indigo-500/10 p-1.5 rounded-lg cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/admin/teachers/${tr.id}`, { method: 'DELETE' });
                        await loadMetadata();
                        showFeedback('ok', `${tr.full_name} өчүрүлдү`);
                      } catch (err) {
                        showFeedback('err', `Ката: ${(err as Error).message}`);
                      }
                    }}
                    className="text-rose-500 hover:bg-rose-500/10 p-1.5 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Classrooms Management */}
      {subTab === 'rooms' && (
        <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              placeholder="Кабинет (мис: 204)"
              value={newRoom.name}
              onChange={e => setNewRoom({ ...newRoom, name: e.target.value })}
              className={inputCls}
            />
            <input
              placeholder="Корпус"
              value={newRoom.building}
              onChange={e => setNewRoom({ ...newRoom, building: e.target.value })}
              className={inputCls}
            />
            <input
              type="number"
              placeholder="Кабат"
              value={newRoom.floor}
              onChange={e => setNewRoom({ ...newRoom, floor: Number(e.target.value) })}
              className={inputCls}
            />
            <input
              type="number"
              placeholder="Сыйымдуулук"
              value={newRoom.capacity}
              onChange={e => setNewRoom({ ...newRoom, capacity: Number(e.target.value) })}
              className={inputCls}
            />
            <button
              onClick={async () => {
                if (!newRoom.name.trim()) {
                  showFeedback('err', 'Кабинеттин номерин/аталышын жазыңыз');
                  return;
                }
                try {
                  await apiFetch('/api/admin/classrooms', { method: 'POST', body: JSON.stringify(newRoom) });
                  setNewRoom({ name: '', building: 'Башкы корпус', floor: 1, capacity: 30 });
                  await loadMetadata();
                  showFeedback('ok', 'Кабинет ийгиликтүү кошулду!');
                } catch (err) {
                  showFeedback('err', `Ката: ${(err as Error).message}`);
                }
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> {t(lang, 'add')}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
            {rooms.map(rm => (
              <div key={rm.id} className="p-3 rounded-xl border border-slate-700/20 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate">{rm.name}</div>
                  <div className="text-xs opacity-60 truncate">{rm.building}, {rm.floor}-к.</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setEditingRoom({ ...rm })}
                    title="Өзгөртүү"
                    className="text-indigo-500 hover:bg-indigo-500/10 p-1.5 rounded-lg cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/admin/classrooms/${rm.id}`, { method: 'DELETE' });
                        await loadMetadata();
                        showFeedback('ok', `${rm.name} өчүрүлдү`);
                      } catch (err) {
                        showFeedback('err', `Ката: ${(err as Error).message}`);
                      }
                    }}
                    className="text-rose-500 hover:bg-rose-500/10 p-1.5 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edit Class Modal */}
      {editingClass && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 ${card}`}>
            <h3 className="font-bold text-lg">Классты өзгөртүү: {editingClass.name}</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold opacity-70">Класс аты</label>
                <input
                  value={editingClass.name}
                  onChange={e => setEditingClass({ ...editingClass, name: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-semibold opacity-70">Параллель</label>
                  <input
                    type="number"
                    value={editingClass.grade}
                    onChange={e => setEditingClass({ ...editingClass, grade: Number(e.target.value) })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold opacity-70">Смена</label>
                  <select
                    value={editingClass.shift}
                    onChange={e => setEditingClass({ ...editingClass, shift: Number(e.target.value) })}
                    className={inputCls}
                  >
                    <option value={1}>1-смена</option>
                    <option value={2}>2-смена</option>
                    <option value={3}>3-смена</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold opacity-70">Окуучу</label>
                  <input
                    type="number"
                    value={editingClass.student_count}
                    onChange={e => setEditingClass({ ...editingClass, student_count: Number(e.target.value) })}
                    className={inputCls}
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditingClass(null)}
                className="px-4 py-2 rounded-xl border border-slate-500/30 text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                onClick={async () => {
                  try {
                    await apiFetch(`/api/admin/classes/${editingClass.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify(editingClass)
                    });
                    setEditingClass(null);
                    await loadMetadata();
                    await loadTimetable();
                    showFeedback('ok', 'Класс ийгиликтүү жаңыртылды!');
                  } catch (err) {
                    showFeedback('err', `Ката: ${(err as Error).message}`);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Subject Modal */}
      {editingSubject && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 ${card}`}>
            <h3 className="font-bold text-lg">Предметти өзгөртүү</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold opacity-70">Предмет аты</label>
                <input
                  value={editingSubject.name}
                  onChange={e => setEditingSubject({ ...editingSubject, name: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-xs font-semibold opacity-70">Кыскача аты</label>
                <input
                  value={editingSubject.short_name}
                  onChange={e => setEditingSubject({ ...editingSubject, short_name: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-xs font-semibold opacity-70">Түсү</label>
                <input
                  type="color"
                  value={editingSubject.color}
                  onChange={e => setEditingSubject({ ...editingSubject, color: e.target.value })}
                  className="h-10 w-full rounded-xl cursor-pointer"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditingSubject(null)}
                className="px-4 py-2 rounded-xl border border-slate-500/30 text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                onClick={async () => {
                  try {
                    await apiFetch(`/api/admin/subjects/${editingSubject.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify(editingSubject)
                    });
                    setEditingSubject(null);
                    await loadMetadata();
                    await loadTimetable();
                    showFeedback('ok', 'Предмет ийгиликтүү жаңыртылды!');
                  } catch (err) {
                    showFeedback('err', `Ката: ${(err as Error).message}`);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Teacher Modal */}
      {editingTeacher && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 ${card}`}>
            <h3 className="font-bold text-lg">Мугалимди өзгөртүү</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold opacity-70">Толук аты-жөнү</label>
                <input
                  value={editingTeacher.full_name}
                  onChange={e => setEditingTeacher({ ...editingTeacher, full_name: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-xs font-semibold opacity-70">Кыскача</label>
                <input
                  value={editingTeacher.short_name}
                  onChange={e => setEditingTeacher({ ...editingTeacher, short_name: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-xs font-semibold opacity-70">Телефон</label>
                <input
                  value={editingTeacher.phone}
                  onChange={e => setEditingTeacher({ ...editingTeacher, phone: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditingTeacher(null)}
                className="px-4 py-2 rounded-xl border border-slate-500/30 text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                onClick={async () => {
                  try {
                    await apiFetch(`/api/admin/teachers/${editingTeacher.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify(editingTeacher)
                    });
                    setEditingTeacher(null);
                    await loadMetadata();
                    await loadTimetable();
                    showFeedback('ok', 'Мугалимдин маалыматы жаңыртылды!');
                  } catch (err) {
                    showFeedback('err', `Ката: ${(err as Error).message}`);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Classroom Modal */}
      {editingRoom && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 ${card}`}>
            <h3 className="font-bold text-lg">Кабинетти өзгөртүү</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold opacity-70">Кабинет</label>
                <input
                  value={editingRoom.name}
                  onChange={e => setEditingRoom({ ...editingRoom, name: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-xs font-semibold opacity-70">Корпус</label>
                <input
                  value={editingRoom.building}
                  onChange={e => setEditingRoom({ ...editingRoom, building: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold opacity-70">Кабат</label>
                  <input
                    type="number"
                    value={editingRoom.floor}
                    onChange={e => setEditingRoom({ ...editingRoom, floor: Number(e.target.value) })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold opacity-70">Сыйымдуулук</label>
                  <input
                    type="number"
                    value={editingRoom.capacity}
                    onChange={e => setEditingRoom({ ...editingRoom, capacity: Number(e.target.value) })}
                    className={inputCls}
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditingRoom(null)}
                className="px-4 py-2 rounded-xl border border-slate-500/30 text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                onClick={async () => {
                  try {
                    await apiFetch(`/api/admin/classrooms/${editingRoom.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify(editingRoom)
                    });
                    setEditingRoom(null);
                    await loadMetadata();
                    await loadTimetable();
                    showFeedback('ok', 'Кабинет ийгиликтүү жаңыртылды!');
                  } catch (err) {
                    showFeedback('err', `Ката: ${(err as Error).message}`);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Timetable Cell Modal */}
      {editingCell && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 ${card}`}>
            <h3 className="font-bold text-lg">
              {editingCell.classItem.name} • {editingCell.lessonNumber}-{t(lang, 'lesson')} ({getDayName(lang, day)})
            </h3>

            {cellError && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-500 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {cellError}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold opacity-70">{t(lang, 'subject')}</label>
                <select
                  value={editingCell.subject_id}
                  onChange={e => setEditingCell({ ...editingCell, subject_id: e.target.value })}
                  className={inputCls}
                >
                  <option value="">— Тандоо —</option>
                  {subjects.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold opacity-70">{t(lang, 'teacher')}</label>
                <select
                  value={editingCell.teacher_id}
                  onChange={e => setEditingCell({ ...editingCell, teacher_id: e.target.value })}
                  className={inputCls}
                >
                  <option value="">— Тандоо —</option>
                  {teachers.map(tr => (
                    <option key={tr.id} value={tr.id}>{tr.full_name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold opacity-70">{t(lang, 'classroom')}</label>
                <select
                  value={editingCell.classroom_id}
                  onChange={e => setEditingCell({ ...editingCell, classroom_id: e.target.value })}
                  className={inputCls}
                >
                  <option value="">— Тандоо —</option>
                  {rooms.map(r => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold opacity-70">{t(lang, 'status')}</label>
                <select
                  value={editingCell.status}
                  onChange={e =>
                    setEditingCell({ ...editingCell, status: e.target.value as 'normal' | 'substitution' | 'cancelled' })
                  }
                  className={inputCls}
                >
                  <option value="normal">{t(lang, 'normal')}</option>
                  <option value="substitution">{t(lang, 'substitution')}</option>
                  <option value="cancelled">{t(lang, 'cancelled')}</option>
                </select>
              </div>

              {editingCell.status === 'substitution' && (
                <div>
                  <label className="text-xs font-semibold opacity-70">{t(lang, 'subTeacher')}</label>
                  <select
                    value={editingCell.substitute_teacher_id}
                    onChange={e => setEditingCell({ ...editingCell, substitute_teacher_id: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">— Тандоо —</option>
                    {teachers.map(tr => (
                      <option key={tr.id} value={tr.id}>{tr.full_name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold opacity-70">{t(lang, 'note')}</label>
                <input
                  value={editingCell.note}
                  onChange={e => setEditingCell({ ...editingCell, note: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setEditingCell(null)}
                className="px-4 py-2 rounded-xl border border-slate-500/30 text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                onClick={saveCell}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
