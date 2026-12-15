import type { CompatDatabase } from './sqliteCompat.js';
import { hashPassword } from './auth.js';
import { ensureDefaultAudioFiles } from './audioGen.js';
import { getSetting, setSetting, logActivity } from './db.js';
import { getBishkekNow } from './timeUtils.js';

export function seedIfNeeded(db: CompatDatabase) {
  const { startId, endId } = ensureDefaultAudioFiles(db);

  // Ensure default admin exists
  const adminExists = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  if (!adminExists) {
    db.prepare('INSERT INTO users (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)').run(
      'admin',
      hashPassword('admin123'),
      'admin',
      getBishkekNow().iso
    );
  }

  // Ensure core settings exist
  if (!getSetting(db, 'school_name')) {
    setSetting(db, 'school_name', 'Гафур Гулям атындагы жалпы орто билим берүү мектеби');
    setSetting(db, 'timezone', 'Asia/Bishkek');
    setSetting(db, 'default_language', 'ky');
    setSetting(db, 'bell_volume', '85');
    setSetting(db, 'bell_max_duration_sec', '10');
    setSetting(db, 'bells_enabled', '1');
    setSetting(db, 'student_count_total', '1200');
  }

  const classCount = (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c;
  if (classCount > 0) return;

  const nowIso = getBishkekNow().iso;

  const tx = db.transaction(() => {
    // 1. Classes across 3 shifts (21 demo classes, supports up to 45)
    const demoClasses: Array<[string, number, 1 | 2 | 3, number, number]> = [
      // Shift 1 (08:00 - 12:45)
      ['1А', 1, 1, 30, 1],
      ['1Б', 1, 1, 29, 2],
      ['2А', 2, 1, 31, 3],
      ['2Б', 2, 1, 28, 4],
      ['5А', 5, 1, 32, 5],
      ['5Б', 5, 1, 30, 6],
      ['9А', 9, 1, 29, 7],
      ['9Б', 9, 1, 28, 8],
      ['10А', 10, 1, 27, 9],
      ['11А', 11, 1, 26, 10],
      // Shift 2 (13:00 - 17:45)
      ['3А', 3, 2, 30, 11],
      ['3Б', 3, 2, 29, 12],
      ['4А', 4, 2, 31, 13],
      ['4Б', 4, 2, 28, 14],
      ['6А', 6, 2, 30, 15],
      ['6Б', 6, 2, 29, 16],
      ['7А', 7, 2, 28, 17],
      // Shift 3 (17:55 - 21:55 or evening/extra shift)
      ['7Б', 7, 3, 28, 18],
      ['8А', 8, 3, 29, 19],
      ['8Б', 8, 3, 27, 20],
      ['10Б', 10, 3, 26, 21]
    ];

    const insertClass = db.prepare(
      'INSERT INTO classes (name, grade, shift, student_count, display_order) VALUES (?, ?, ?, ?, ?)'
    );
    const classIdsByShift: Record<number, number[]> = { 1: [], 2: [], 3: [] };
    for (const [name, grade, shift, count, order] of demoClasses) {
      const r = insertClass.run(name, grade, shift, count, order);
      classIdsByShift[shift].push(Number(r.lastInsertRowid));
    }

    // 2. Subjects
    const demoSubjects: Array<[string, string, string]> = [
      ['Кыргыз тили', 'Кырг. тил', '#2563EB'],
      ['Кыргыз адабияты', 'Кырг. ад.', '#3B82F6'],
      ['Математика', 'Матем.', '#4F46E5'],
      ['Алгебра', 'Алгебра', '#4338CA'],
      ['Геометрия', 'Геом.', '#6366F1'],
      ['Физика', 'Физика', '#0284C7'],
      ['Химия', 'Химия', '#0D9488'],
      ['Биология', 'Биол.', '#16A34A'],
      ['Тарых', 'Тарых', '#D97706'],
      ['География', 'Геогр.', '#059669'],
      ['Англис тили', 'Англ.', '#7C3AED'],
      ['Орус тили', 'Орус тил', '#E11D48'],
      ['Өзбек тили', 'Өзб. тил', '#0891B2'],
      ['Информатика', 'Информ.', '#0F766E'],
      ['Дене тарбия', 'Дене т.', '#EA580C'],
      ['Музыка', 'Музыка', '#9333EA'],
      ['Мекен таануу', 'Мекен т.', '#65A30D']
    ];
    const insertSubj = db.prepare('INSERT INTO subjects (name, short_name, color) VALUES (?, ?, ?)');
    const subjectIds: number[] = [];
    for (const [name, shortName, color] of demoSubjects) {
      const r = insertSubj.run(name, shortName, color);
      subjectIds.push(Number(r.lastInsertRowid));
    }

    // 3. Teachers
    const demoTeachers: Array<[string, string, string]> = [
      ['Абдуллаева Гүлнара', 'Абдуллаева Г.', '+996 555 101101'],
      ['Маматов Бактыбек', 'Маматов Б.', '+996 555 101102'],
      ['Каримова Зулфия', 'Каримова З.', '+996 555 101103'],
      ['Токтогулов Нурбек', 'Токтогулов Н.', '+996 555 101104'],
      ['Исмаилова Дилноза', 'Исмаилова Д.', '+996 555 101105'],
      ['Сулайманов Эрлан', 'Сулайманов Э.', '+996 555 101106'],
      ['Алимова Айгүл', 'Алимова А.', '+996 555 101107'],
      ['Рахматов Шерзод', 'Рахматов Ш.', '+996 555 101108'],
      ['Турсунова Мээрим', 'Турсунова М.', '+996 555 101109'],
      ['Жороев Талант', 'Жороев Т.', '+996 555 101110'],
      ['Юлдашева Наргиза', 'Юлдашева Н.', '+996 555 101111'],
      ['Садыков Алмаз', 'Садыков А.', '+996 555 101112'],
      ['Бекмуратова Салтанат', 'Бекмуратова С.', '+996 555 101113'],
      ['Эргешов Данияр', 'Эргешов Д.', '+996 555 101114']
    ];
    const insertTeacher = db.prepare('INSERT INTO teachers (full_name, short_name, phone) VALUES (?, ?, ?)');
    const teacherIds: number[] = [];
    for (const [fullName, shortName, phone] of demoTeachers) {
      const r = insertTeacher.run(fullName, shortName, phone);
      teacherIds.push(Number(r.lastInsertRowid));
    }

    // 4. Classrooms
    const demoRooms: Array<[string, string, number, number]> = [
      ['101', 'Башкы корпус', 1, 32],
      ['102', 'Башкы корпус', 1, 30],
      ['103', 'Башкы корпус', 1, 30],
      ['104', 'Башкы корпус', 1, 32],
      ['105', 'Башкы корпус', 1, 30],
      ['201', 'Башкы корпус', 2, 32],
      ['202', 'Башкы корпус', 2, 30],
      ['203', 'Башкы корпус', 2, 30],
      ['204', 'Башкы корпус', 2, 28],
      ['205', 'Башкы корпус', 2, 32],
      ['301', 'Башкы корпус', 3, 30],
      ['302', 'Башкы корпус', 3, 28],
      ['303', 'Башкы корпус', 3, 30],
      ['Инф-1', 'Башкы корпус', 2, 24],
      ['Спорт зал', 'Спорт блок', 1, 45]
    ];
    const insertRoom = db.prepare('INSERT INTO classrooms (name, building, floor, capacity) VALUES (?, ?, ?, ?)');
    const roomIds: number[] = [];
    for (const [name, building, floor, cap] of demoRooms) {
      const r = insertRoom.run(name, building, floor, cap);
      roomIds.push(Number(r.lastInsertRowid));
    }

    // 5. Timetable entries (Mon-Sat, 3 shifts, 6 lessons, conflict-free per shift+day+lesson!)
    const insertTT = db.prepare(`
      INSERT INTO timetable_entries
        (class_id, day_of_week, shift, lesson_number, subject_id, teacher_id, classroom_id, status, substitute_teacher_id, note, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const shift of [1, 2, 3] as const) {
      const clsIds = classIdsByShift[shift];
      for (let day = 1; day <= 6; day++) {
        for (let lesson = 1; lesson <= 6; lesson++) {
          clsIds.forEach((cid, idx) => {
            // Skip 6th lesson on Saturday for a realistic schedule
            if (day === 6 && lesson === 6) return;
            const subjId = subjectIds[(idx + day * 2 + lesson) % subjectIds.length];
            // Offset teacher & room by class index + lesson so no two classes in same shift+day+lesson collide
            const teacherId = teacherIds[(idx + lesson + day) % teacherIds.length];
            const roomId = roomIds[(idx + lesson) % roomIds.length];

            let status: 'normal' | 'substitution' | 'cancelled' = 'normal';
            let subTeacherId: number | null = null;
            let note = '';

            if (day === 3 && lesson === 4 && idx === 1 && shift === 1) {
              status = 'substitution';
              subTeacherId = teacherIds[(idx + lesson + day + 3) % teacherIds.length];
              note = 'Мугалим ооруп калганына байланыштуу алмаштыруу';
            } else if (day === 3 && lesson === 6 && idx === 3 && shift === 1) {
              status = 'cancelled';
              note = 'Сабак убактылуу токтотулду';
            }

            insertTT.run(cid, day, shift, lesson, subjId, teacherId, roomId, status, subTeacherId, note, nowIso);
          });
        }
      }
    }

    // 6. Bell schedules for all 3 shifts
    const shiftSchedules: Record<1 | 2 | 3, Array<[number, string, string]>> = {
      1: [
        [1, '08:00', '08:45'],
        [2, '08:50', '09:35'],
        [3, '09:40', '10:25'],
        [4, '10:35', '11:20'],
        [5, '11:25', '12:10'],
        [6, '12:15', '13:00']
      ],
      2: [
        [1, '13:00', '13:45'],
        [2, '13:50', '14:35'],
        [3, '14:40', '15:20'],
        [4, '15:25', '16:05'],
        [5, '16:10', '16:50'],
        [6, '16:55', '17:35']
      ],
      3: [
        [1, '18:30', '19:10'],
        [2, '19:15', '19:55'],
        [3, '20:00', '20:40'],
        [4, '20:45', '21:25'],
        [5, '21:30', '22:10'],
        [6, '22:15', '22:55']
      ]
    };

    const insertBell = db.prepare(`
      INSERT INTO bell_schedules (shift, lesson_number, start_time, end_time, start_sound_id, end_sound_id, enabled)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `);
    for (const shift of [1, 2, 3] as const) {
      for (const [lessonNum, st, et] of shiftSchedules[shift]) {
        insertBell.run(shift, lessonNum, st, et, startId, endId);
      }
    }

    // 7. Holiday exceptions (example Kyrgyzstan holidays)
    db.prepare('INSERT INTO holiday_exceptions (date, title, shift, is_working_day) VALUES (?, ?, 0, 0)').run(
      '2026-03-21',
      'Нооруз майрамы'
    );
    db.prepare('INSERT INTO holiday_exceptions (date, title, shift, is_working_day) VALUES (?, ?, 0, 0)').run(
      '2026-08-31',
      'Эгемендүүлүк күнү'
    );

    // 8. 3 Monitors (/display/1, /display/2, /display/3)
    const insertMon = db.prepare(`
      INSERT INTO monitors (monitor_number, name, location, resolution, classes_per_page, page_interval_sec, shift_mode, class_ids_json, enabled)
      VALUES (?, ?, ?, ?, ?, ?, 'auto', '[]', 1)
    `);
    insertMon.run(1, 'Монитор №1 (Борбордук холл)', '1-кабат, борбордук кире бериш (VGA)', '1920x1080', 12, 12);
    insertMon.run(2, 'Монитор №2 (Алыскы корпус A)', '2-кабат, 100м алыскы блок (Android Box)', '1366x768', 12, 12);
    insertMon.run(3, 'Монитор №3 (Алыскы корпус B)', '3-кабат, 100м алыскы блок (Android Box)', '1920x1080', 14, 15);

    // 9. 2 Audio Devices (/audio/1, /audio/2)
    const insertAudioDev = db.prepare(`
      INSERT INTO audio_devices (device_number, name, zone_id, zone_name, device_type, is_primary, enabled, volume, max_duration_sec)
      VALUES (?, ?, ?, ?, ?, 1, 1, 85, 10)
    `);
    insertAudioDev.run(1, 'Борбордук компьютер (Коңгуроо 1)', 1, '1-зона: Башкы корпус', 'central');
    insertAudioDev.run(2, 'Android Box Аудио (Коңгуроо 2)', 2, '2-зона: Алыскы корпус (100м)', 'android_box');

    // 10. Sample announcement
    db.prepare(`
      INSERT INTO announcements (title, message, priority, audio_file_id, target_monitors_json, target_zones_json, start_at, end_at, active, created_at)
      VALUES (?, ?, 'normal', NULL, '[1,2,3]', '[1,2]', ?, ?, 1, ?)
    `).run(
      'Кош келиңиздер!',
      'Гафур Гулям атындагы жалпы орто билим берүү мектебинин акылдуу жадыбал жана коңгуроо системасы иштеп жатат.',
      '2026-01-01T00:00',
      '2027-12-31T23:59',
      nowIso
    );

    logActivity(db, 'info', 'system', 'Баштапкы демо маалыматтар ийгиликтүү жүктөлдү', {
      classes: demoClasses.length,
      teachers: demoTeachers.length,
      subjects: demoSubjects.length
    });
  });

  tx();
}
