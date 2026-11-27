import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface ExtractedGroupItem {
  groupNumber: number; // 0 = whole class, 1 = group 1, 2 = group 2
  subject: string;
  teacher: string;
  rawText: string;
}

export interface ExtractedLessonCell {
  dayOfWeek: number; // 1..6
  lessonNumber: number;
  startTime: string;
  endTime: string;
  isEmpty: boolean;
  subject: string;
  teacher: string;
  groups: ExtractedGroupItem[];
  isFlagged: boolean;
  flagReason: string;
  sourcePage: number;
}

export interface ExtractedClassSchedule {
  grade: number;
  className: string;       // Exact identifier (e.g. "3А", "3А(12)", "1(12)-И-Назарова Розияхон Элмуродовна")
  displayName: string;     // Public Smart TV name (hides individual student name!)
  classTeacher: string;
  curriculumType: 'standard' | '12-year' | 'individual';
  isIndividual: boolean;
  studentName: string;
  suggestedShift: 1 | 2 | 3;
  sourceFile: string;
  sourcePage: number;
  entries: ExtractedLessonCell[];
}

export interface ExtractedPdfResult {
  filename: string;
  pagesCount: number;
  classes: ExtractedClassSchedule[];
  warnings: Array<{
    className: string;
    dayOfWeek?: number;
    lessonNumber?: number;
    reason: string;
    sourcePage: number;
  }>;
  totalEntries: number;
}

interface TextItem {
  str: string;
  x: number;
  y: number;
  w: number;
}

interface ColBounds {
  lessonMaxX: number;
  timeMaxX: number;
  days: Array<{ day: number; minX: number; maxX: number }>;
}

const TEACHER_RE =
  /^[А-ЯЁӨҮҢ][а-яёөүңА-ЯЁӨҮҢ\-]+(?:\s+[Кк]изи|\s+[Кк]ызы)?\s+[А-ЯЁӨҮҢ]\.\s*(?:[А-ЯЁӨҮҢ]\.?)?$/;
const TIME_RE = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/;
const GROUP_RE = /\(\s*(\d+)\s*[- ]?\s*(?:групп[аыв]|топ)\s*\)/i;

function normalizeSpaces(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/\s+\./g, '.').trim();
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function parseClassHeader(line: string): {
  grade: number;
  className: string;
  displayName: string;
  classTeacher: string;
  curriculumType: 'standard' | '12-year' | 'individual';
  isIndividual: boolean;
  studentName: string;
} | null {
  const clean = normalizeSpaces(line);
  // Individual: 1(12)-И-Назарова Розияхон Элмуродовна - Юлдашева М. М.
  // or 7-И-Раимбердиева Оишахон - Собирова Г. Н.
  const indMatch = clean.match(/^(\d{1,2}(?:\(12\))?)-И-(.+?)\s+-\s+(.+)$/);
  if (indMatch) {
    const prefix = indMatch[1];
    const studentName = indMatch[2].trim();
    const classTeacher = indMatch[3].trim();
    const grade = parseInt(prefix, 10);
    return {
      grade,
      className: `${prefix}-И-${studentName}`,
      displayName: `${prefix}-И (${classTeacher})`,
      classTeacher,
      curriculumType: 'individual',
      isIndividual: true,
      studentName
    };
  }

  // Regular / 12-year: 1А(12) - Мамасидик кызы М. | 1В (12) - Толонова М. М. | 3А - Худайберганова М. А.
  const regMatch = clean.match(/^(\d{1,2}[А-ЯЁA-Z])\s*(\(12\))?\s*-\s*(.+)$/);
  if (regMatch) {
    const base = regMatch[1].trim();
    const yr12 = regMatch[2] ? '(12)' : '';
    const className = `${base}${yr12}`;
    const classTeacher = regMatch[3].trim();
    const grade = parseInt(base, 10);
    return {
      grade,
      className,
      displayName: className,
      classTeacher,
      curriculumType: yr12 ? '12-year' : 'standard',
      isIndividual: false,
      studentName: ''
    };
  }

  return null;
}

function parseCellLines(lines: string[]): {
  isEmpty: boolean;
  subject: string;
  teacher: string;
  groups: ExtractedGroupItem[];
  ambiguousReason: string;
} {
  const cleaned = lines.map(normalizeSpaces).filter(Boolean);
  if (cleaned.length === 0 || (cleaned.length === 1 && (cleaned[0] === '—' || cleaned[0] === '-'))) {
    return { isEmpty: true, subject: '', teacher: '', groups: [], ambiguousReason: '' };
  }

  // Build (subject, teacher) pairs by splitting whenever a teacher line is encountered
  const pairs: Array<{ subjectLines: string[]; teacher: string }> = [];
  let buf: string[] = [];

  for (const line of cleaned) {
    if (line === '—' || line === '-') continue;
    if (TEACHER_RE.test(line)) {
      pairs.push({ subjectLines: buf, teacher: line });
      buf = [];
    } else {
      buf.push(line);
    }
  }
  if (buf.length > 0) {
    pairs.push({ subjectLines: buf, teacher: '' });
  }

  if (pairs.length === 0) {
    return { isEmpty: true, subject: '', teacher: '', groups: [], ambiguousReason: '' };
  }

  const groups: ExtractedGroupItem[] = [];
  let ambiguousReason = '';

  for (const p of pairs) {
    const subjRaw = normalizeSpaces(p.subjectLines.join(' '));
    const gMatch = subjRaw.match(GROUP_RE);
    const groupNum = gMatch ? Number(gMatch[1]) : 0;
    if (!p.teacher && subjRaw) {
      ambiguousReason = ambiguousReason || 'Мугалим көрсөтүлгөн эмес';
    }
    groups.push({
      groupNumber: groupNum,
      subject: subjRaw,
      teacher: p.teacher,
      rawText: `${subjRaw}${p.teacher ? ' — ' + p.teacher : ''}`
    });
  }

  if (groups.length > 1 && groups.every(g => g.groupNumber === 0)) {
    ambiguousReason = ambiguousReason || 'Бир уячада топ номери жок бир нече сабак бар';
  }

  const primary = groups[0];
  const combinedSubject =
    groups.length === 1 ? primary.subject : groups.map(g => g.subject).filter(Boolean).join(' / ');
  const combinedTeacher =
    groups.length === 1 ? primary.teacher : groups.map(g => g.teacher).filter(Boolean).join(' / ');

  return {
    isEmpty: false,
    subject: combinedSubject,
    teacher: combinedTeacher,
    groups,
    ambiguousReason
  };
}

function assignDayColumn(x: number, bounds: ColBounds): number | null {
  for (const d of bounds.days) {
    if (x >= d.minX && x < d.maxX) return d.day;
  }
  return null;
}

export async function extractPdfSchedule(buffer: Buffer, filename: string): Promise<ExtractedPdfResult> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), verbosity: 0 }).promise;
  const pagesCount = doc.numPages;

  const classes: ExtractedClassSchedule[] = [];
  const warnings: ExtractedPdfResult['warnings'] = [];

  interface RawRow {
    lessonNumber: number | null;
    startTime: string;
    endTime: string;
    dayLines: Record<number, string[]>;
    sourcePage: number;
  }

  interface ClassAccumulator {
    meta: NonNullable<ReturnType<typeof parseClassHeader>>;
    sourcePage: number;
    rows: RawRow[];
    orphanTail: Record<number, string[]> | null;
  }

  let currentAcc: ClassAccumulator | null = null;
  let currentBounds: ColBounds = {
    lessonMaxX: 52,
    timeMaxX: 105,
    days: [
      { day: 1, minX: 105, maxX: 250 },
      { day: 2, minX: 250, maxX: 393 },
      { day: 3, minX: 393, maxX: 535 },
      { day: 4, minX: 535, maxX: 678 },
      { day: 5, minX: 678, maxX: 900 }
    ]
  };

  const finalizeAccumulator = (acc: ClassAccumulator) => {
    const entries: ExtractedLessonCell[] = [];
    let prevEndMin = -1;
    let firstStartMin = 24 * 60;

    for (const r of acc.rows) {
      if (r.lessonNumber === null || !r.startTime || !r.endTime) continue;
      const stMin = toMinutes(r.startTime);
      const etMin = toMinutes(r.endTime);
      if (stMin < firstStartMin) firstStartMin = stMin;

      const dur = etMin - stMin;
      let timeFlag = '';
      if (dur < 20 || dur > 60) {
        timeFlag = `Адаттан тыш убакыт (${dur} мүнөт: ${r.startTime}-${r.endTime})`;
      } else if (prevEndMin > 0 && stMin < prevEndMin) {
        timeFlag = `Сабактардын убактысы кесилишет (${r.startTime} < мурунку аягы)`;
      }
      prevEndMin = Math.max(prevEndMin, etMin);

      for (let d = 1; d <= 5; d++) {
        const parsed = parseCellLines(r.dayLines[d] || []);
        const flagReason = [timeFlag, parsed.ambiguousReason].filter(Boolean).join('; ');
        const isFlagged = Boolean(flagReason);

        if (isFlagged && !parsed.isEmpty) {
          warnings.push({
            className: acc.meta.className,
            dayOfWeek: d,
            lessonNumber: r.lessonNumber,
            reason: flagReason,
            sourcePage: r.sourcePage
          });
        }

        entries.push({
          dayOfWeek: d,
          lessonNumber: r.lessonNumber,
          startTime: r.startTime,
          endTime: r.endTime,
          isEmpty: parsed.isEmpty,
          subject: parsed.subject,
          teacher: parsed.teacher,
          groups: parsed.groups,
          isFlagged,
          flagReason,
          sourcePage: r.sourcePage
        });
      }
      // Also support Saturday (day 6) if present
      if (r.dayLines[6] && r.dayLines[6].length > 0) {
        const parsed = parseCellLines(r.dayLines[6]);
        entries.push({
          dayOfWeek: 6,
          lessonNumber: r.lessonNumber,
          startTime: r.startTime,
          endTime: r.endTime,
          isEmpty: parsed.isEmpty,
          subject: parsed.subject,
          teacher: parsed.teacher,
          groups: parsed.groups,
          isFlagged: Boolean(parsed.ambiguousReason),
          flagReason: parsed.ambiguousReason,
          sourcePage: r.sourcePage
        });
      }
    }

    const suggestedShift: 1 | 2 | 3 = firstStartMin < 12 * 60 + 30 ? 1 : firstStartMin < 17 * 60 + 30 ? 2 : 3;

    classes.push({
      grade: acc.meta.grade,
      className: acc.meta.className,
      displayName: acc.meta.displayName,
      classTeacher: acc.meta.classTeacher,
      curriculumType: acc.meta.curriculumType,
      isIndividual: acc.meta.isIndividual,
      studentName: acc.meta.studentName,
      suggestedShift,
      sourceFile: filename,
      sourcePage: acc.sourcePage,
      entries
    });
  };

  for (let pNum = 1; pNum <= pagesCount; pNum++) {
    const page = await doc.getPage(pNum);
    const tc = await page.getTextContent();
    const rawItems: TextItem[] = (tc.items as Array<{ str?: string; transform?: number[]; width?: number }>)
      .filter(i => i.str && i.str.trim())
      .map(i => ({
        str: i.str!.trim(),
        x: i.transform![4],
        y: i.transform![5],
        w: i.width || 0
      }));

    // Group into visual Y-bands (tolerance 3.5px)
    rawItems.sort((a, b) => b.y - a.y || a.x - b.x);
    const yLines: Array<{ y: number; items: TextItem[] }> = [];
    for (const it of rawItems) {
      const last = yLines[yLines.length - 1];
      if (last && Math.abs(last.y - it.y) <= 3.5) {
        last.items.push(it);
      } else {
        yLines.push({ y: it.y, items: [it] });
      }
    }
    for (const yl of yLines) yl.items.sort((a, b) => a.x - b.x);

    let inTableOnPage = false;
    let pendingTopCont: Record<number, string[]> | null = null;
    let isBeforeFirstNumberedRowOnPage = true;

    for (let idx = 0; idx < yLines.length; idx++) {
      const line = yLines[idx];
      const fullText = normalizeSpaces(line.items.map(i => i.str).join(' '));

      // Check for Table Header ("Саат" + "Дүйшөмбү")
      if (fullText.includes('Саат') && fullText.includes('Дүйшөмбү')) {
        inTableOnPage = true;
        isBeforeFirstNumberedRowOnPage = true;

        // Compute dynamic column bounds from header items
        const saat = line.items.find(i => i.str.includes('Саат'));
        const dayNames: Array<[number, string]> = [
          [1, 'Дүйшөмбү'],
          [2, 'Шейшемби'],
          [3, 'Шаршемби'],
          [4, 'Бейшемби'],
          [5, 'Жума'],
          [6, 'Ишемби']
        ];
        const foundDays = dayNames
          .map(([d, name]) => {
            const it = line.items.find(i => i.str.includes(name));
            return it ? { day: d, center: it.x + it.w / 2 } : null;
          })
          .filter((x): x is { day: number; center: number } => x !== null);

        if (saat && foundDays.length >= 5) {
          const avgColWidth =
            (foundDays[foundDays.length - 1].center - foundDays[0].center) / (foundDays.length - 1);
          const timeMaxX = Math.max(
            Math.round(saat.x + saat.w + 12),
            Math.round(foundDays[0].center - avgColWidth / 2) - 2
          );
          const daysBounds: ColBounds['days'] = [];
          for (let k = 0; k < foundDays.length; k++) {
            const minX =
              k === 0
                ? timeMaxX
                : Math.round((foundDays[k - 1].center + foundDays[k].center) / 2) - 2;
            const maxX =
              k === foundDays.length - 1
                ? 9999
                : Math.round((foundDays[k].center + foundDays[k + 1].center) / 2) - 2;
            daysBounds.push({ day: foundDays[k].day, minX, maxX });
          }
          currentBounds = { lessonMaxX: 50, timeMaxX, days: daysBounds };
        }
        continue;
      }

      // Skip lone "к" from "Саба\nк" header
      if (fullText === 'к' && line.items[0].x < 50) continue;

      // Check for Class Header
      const clsHeader = parseClassHeader(fullText);
      if (clsHeader) {
        if (currentAcc) {
          finalizeAccumulator(currentAcc);
        }
        currentAcc = {
          meta: clsHeader,
          sourcePage: pNum,
          rows: [],
          orphanTail: null
        };
        inTableOnPage = false;
        isBeforeFirstNumberedRowOnPage = true;
        continue;
      }

      if (!inTableOnPage || !currentAcc) continue;

      // Inside a table: check if this line has a time range or lesson number
      const timeItem = line.items.find(i => i.x < currentBounds.timeMaxX && TIME_RE.test(i.str));
      const numItem = line.items.find(i => i.x < currentBounds.lessonMaxX && /^\d{1,2}$/.test(i.str));

      if (timeItem) {
        const tm = timeItem.str.match(TIME_RE)!;
        const lessonNum = numItem ? Number(numItem.str) : (currentAcc.rows.length > 0 ? (currentAcc.rows[currentAcc.rows.length - 1].lessonNumber || 0) + 1 : 1);

        // If we had orphanTail from previous page AND we are on the first numbered row of this page, merge orphanTail into this row!
        const newRow: RawRow = {
          lessonNumber: lessonNum,
          startTime: tm[1].padStart(5, '0'),
          endTime: tm[2].padStart(5, '0'),
          dayLines: { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] },
          sourcePage: pNum
        };

        if (isBeforeFirstNumberedRowOnPage && currentAcc.orphanTail) {
          // Check if the new row on this page only has teachers (meaning orphanTail was its subjects, like 3Б(12) p2->p3)
          const newRowItemsText = line.items.filter(it => it !== timeItem && it !== numItem).map(it => it.str);
          const newRowLooksLikeTeachersOnly = newRowItemsText.length > 0 && newRowItemsText.every(s => TEACHER_RE.test(normalizeSpaces(s)));
          if (newRowLooksLikeTeachersOnly) {
            for (let d = 1; d <= 6; d++) {
              if (currentAcc.orphanTail[d]?.length) newRow.dayLines[d].push(...currentAcc.orphanTail[d]);
            }
          } else if (currentAcc.rows.length > 0) {
            const prevRow = currentAcc.rows[currentAcc.rows.length - 1];
            for (let d = 1; d <= 6; d++) {
              if (currentAcc.orphanTail[d]?.length) prevRow.dayLines[d].push(...currentAcc.orphanTail[d]);
            }
          }
          currentAcc.orphanTail = null;
        } else if (isBeforeFirstNumberedRowOnPage && pendingTopCont && currentAcc.rows.length > 0) {
          // Previous page's last row was complete with number+time, and top of this page had continuation lines (e.g. teachers)
          const prevRow = currentAcc.rows[currentAcc.rows.length - 1];
          for (let d = 1; d <= 6; d++) {
            if (pendingTopCont[d]?.length) {
              prevRow.dayLines[d].push(...pendingTopCont[d]);
            }
          }
          pendingTopCont = null;
        }

        isBeforeFirstNumberedRowOnPage = false;

        for (const it of line.items) {
          if (it === timeItem || it === numItem) continue;
          const d = assignDayColumn(it.x, currentBounds);
          if (d) newRow.dayLines[d].push(it.str);
        }
        currentAcc.rows.push(newRow);
      } else {
        // Non-time line inside table
        const lineDayMap: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
        for (const it of line.items) {
          const d = assignDayColumn(it.x, currentBounds);
          if (d) lineDayMap[d].push(it.str);
        }

        const hasAnyDayText = Object.values(lineDayMap).some(arr => arr.length > 0);
        if (!hasAnyDayText) continue;

        if (isBeforeFirstNumberedRowOnPage) {
          // Continuation from previous page
          if (!pendingTopCont) pendingTopCont = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
          for (let d = 1; d <= 6; d++) pendingTopCont[d].push(...lineDayMap[d]);
        } else if (currentAcc.rows.length > 0) {
          // Check if this is at the very bottom of the page and looks like a brand-new row without time yet
          const prevRow = currentAcc.rows[currentAcc.rows.length - 1];
          // Check if prevRow already has teachers in its cells -> if so, these bottom lines are an orphanTail for next page's row!
          const prevHasTeachers = Object.values(prevRow.dayLines).some(arr => arr.some(s => TEACHER_RE.test(normalizeSpaces(s))));
          const isNearBottom = line.y < 38;

          if (prevHasTeachers && isNearBottom && pNum < pagesCount) {
            if (!currentAcc.orphanTail) currentAcc.orphanTail = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
            for (let d = 1; d <= 6; d++) currentAcc.orphanTail[d].push(...lineDayMap[d]);
          } else {
            for (let d = 1; d <= 6; d++) prevRow.dayLines[d].push(...lineDayMap[d]);
          }
        }
      }
    }

    // End of page: if pendingTopCont wasn't flushed (e.g. page 5 of grade 3 where ONLY teachers are on page 5!), attach to prevRow
    if (pendingTopCont && currentAcc && currentAcc.rows.length > 0) {
      const prevRow = currentAcc.rows[currentAcc.rows.length - 1];
      for (let d = 1; d <= 6; d++) {
        if (pendingTopCont[d]?.length) prevRow.dayLines[d].push(...pendingTopCont[d]);
      }
      pendingTopCont = null;
    }
  }

  if (currentAcc) {
    finalizeAccumulator(currentAcc);
  }

  const totalEntries = classes.reduce((acc, c) => acc + c.entries.filter(e => !e.isEmpty).length, 0);

  return {
    filename,
    pagesCount,
    classes,
    warnings,
    totalEntries
  };
}

export async function extractPdfFromPath(filePath: string): Promise<ExtractedPdfResult> {
  const buf = fs.readFileSync(filePath);
  const filename = filePath.split(/[\\/]/).pop() || 'unknown.pdf';
  return extractPdfSchedule(buf, filename);
}
