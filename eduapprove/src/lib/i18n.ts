export type Locale = 'kg' | 'ru' | 'uz';

export type UserRole = 'TEACHER' | 'DEPUTY_DIRECTOR' | 'DIRECTOR' | 'ADMIN';

export type DocumentStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'IN_REVIEW'
  | 'RETURNED'
  | 'RESUBMITTED'
  | 'PENDING_DIRECTOR'
  | 'APPROVED'
  | 'REJECTED'
  | 'ARCHIVED';

export type PageId =
  | 'landing'
  | 'login'
  | 'forgot-password'
  | 'teacher-dashboard'
  | 'deputy-dashboard'
  | 'director-dashboard'
  | 'admin-dashboard'
  | 'my-documents'
  | 'new-document'
  | 'document-details'
  | 'review-center'
  | 'returned-documents'
  | 'approved-documents'
  | 'document-archive'
  | 'assignments'
  | 'calendar'
  | 'notifications'
  | 'analytics'
  | 'reports'
  | 'user-management'
  | 'school-settings'
  | 'document-categories'
  | 'workflow-settings'
  | 'profile-settings'
  | 'audit-log'
  | 'help-center'
  | 'public-qr-verify'
  | 'access-denied'
  | 'not-found'
  | 'server-error';

export const LOCALE_NAMES: Record<Locale, string> = {
  kg: 'Кыргызча (KG)',
  ru: 'Русский (RU)',
  uz: 'O‘zbekcha (UZ)'
};

export const ROLE_LABELS: Record<Locale, Record<UserRole, string>> = {
  kg: {
    TEACHER: 'Мугалим (TEACHER)',
    DEPUTY_DIRECTOR: 'Окуу бөлүмүнүн башчысы — Завуч (DEPUTY_DIRECTOR)',
    DIRECTOR: 'Мектеп директору (DIRECTOR)',
    ADMIN: 'Системалык администратор (ADMIN)'
  },
  ru: {
    TEACHER: 'Учитель (TEACHER)',
    DEPUTY_DIRECTOR: 'Завуч по учебной части (DEPUTY_DIRECTOR)',
    DIRECTOR: 'Директор школы (DIRECTOR)',
    ADMIN: 'Системный администратор (ADMIN)'
  },
  uz: {
    TEACHER: 'O‘qituvchi (TEACHER)',
    DEPUTY_DIRECTOR: 'O‘quv ishlari bo‘yicha zavuch (DEPUTY_DIRECTOR)',
    DIRECTOR: 'Maktab direktori (DIRECTOR)',
    ADMIN: 'Tizim administratori (ADMIN)'
  }
};

export const STATUS_LABELS: Record<Locale, Record<DocumentStatus | 'OVERDUE', string>> = {
  kg: {
    DRAFT: 'Каралама',
    SUBMITTED: 'Жөнөтүлгөн',
    IN_REVIEW: 'Текшерилүүдө',
    RETURNED: 'Оңдоого кайтарылган',
    RESUBMITTED: 'Кайра жөнөтүлгөн',
    PENDING_DIRECTOR: 'Директордун бекитүүсүндө',
    APPROVED: 'Бекитилген',
    REJECTED: 'Четке кагылган',
    ARCHIVED: 'Архивделген',
    OVERDUE: 'Мөөнөтү өткөн'
  },
  ru: {
    DRAFT: 'Черновик',
    SUBMITTED: 'Отправлен',
    IN_REVIEW: 'На проверке',
    RETURNED: 'Возвращён на доработку',
    RESUBMITTED: 'Повторно отправлен',
    PENDING_DIRECTOR: 'На утверждении директора',
    APPROVED: 'Утверждён',
    REJECTED: 'Отклонён',
    ARCHIVED: 'В архиве',
    OVERDUE: 'Просрочен'
  },
  uz: {
    DRAFT: 'Qoralama',
    SUBMITTED: 'Yuborilgan',
    IN_REVIEW: 'Tekshirilmoqda',
    RETURNED: 'Tuzatishga qaytarilgan',
    RESUBMITTED: 'Qayta yuborilgan',
    PENDING_DIRECTOR: 'Direktor tasdig‘ida',
    APPROVED: 'Tasdiqlangan',
    REJECTED: 'Rad etilgan',
    ARCHIVED: 'Arxivlangan',
    OVERDUE: 'Muddati o‘tgan'
  }
};

export const PAGE_TITLES: Record<Locale, Record<PageId, string>> = {
  kg: {
    'landing': '1. Башкы тааныштыруу барагы (Landing Page)',
    'login': '2. Системага кирүү (Login)',
    'forgot-password': '3. Сырсөздү калыбына келтирүү',
    'teacher-dashboard': '4. Мугалимдин панели',
    'deputy-dashboard': '5. Завучтун панели',
    'director-dashboard': '6. Директордун панели',
    'admin-dashboard': '7. Администратордун панели',
    'my-documents': '8. Менин документтерим',
    'new-document': '9. Жаңы документ түзүү (Wizard)',
    'document-details': '10. Документтин чоо-жайы жана көрүүчү',
    'review-center': '11. Текшерүү борбору (Завуч)',
    'returned-documents': '12. Оңдоого кайтарылган документтер',
    'approved-documents': '13. Бекитилген документтер',
    'document-archive': '14. Электрондук архив',
    'assignments': '15. Документ тапшыруу тапшырмалары',
    'calendar': '16. Мөөнөттөр календары',
    'notifications': '17. Билдирмелер борбору',
    'analytics': '18. Директордун аналитикасы',
    'reports': '19. Отчёттор жана экспорт',
    'user-management': '20. Колдонуучуларды башкаруу',
    'school-settings': '21. Мектеп жөндөөлөрү',
    'document-categories': '22. Документ категориялары (15 түр)',
    'workflow-settings': '23. Бекитүү маршруту жана ЭРИ',
    'profile-settings': '24.Жеке профиль жөндөөлөрү',
    'audit-log': '25. Коопсуздук жана Аудит журналы',
    'help-center': '26. Жардам жана нускамалар борбору',
    'public-qr-verify': '27. Ачык QR текшерүү барагы (/verify/:token)',
    'access-denied': '28. Уруксат жок (403 Access Denied)',
    'not-found': '29. Барак табылган жок (404 Not Found)',
    'server-error': '30. Сервердик ката (500 Error Page)'
  },
  ru: {
    'landing': '1. Главная презентационная страница (Landing Page)',
    'login': '2. Вход в систему (Login)',
    'forgot-password': '3. Восстановление пароля',
    'teacher-dashboard': '4. Дашборд учителя',
    'deputy-dashboard': '5. Дашборд завуча',
    'director-dashboard': '6. Дашборд директора',
    'admin-dashboard': '7. Дашборд администратора',
    'my-documents': '8. Мои документы',
    'new-document': '9. Создание документа (Wizard)',
    'document-details': '10. Просмотр и детали документа',
    'review-center': '11. Центр проверки (Завуч)',
    'returned-documents': '12. Возвращённые на доработку',
    'approved-documents': '13. Утверждённые документы',
    'document-archive': '14. Электронный архив',
    'assignments': '15. Задания на сдачу документов',
    'calendar': '16. Календарь сроков сдачи',
    'notifications': '17. Центр уведомлений',
    'analytics': '18. Аналитика директора',
    'reports': '19. Отчёты и экспорт',
    'user-management': '20. Управление пользователями',
    'school-settings': '21. Настройки школы',
    'document-categories': '22. Категории документов (15 типов)',
    'workflow-settings': '23. Маршруты согласования и ЭЦП',
    'profile-settings': '24. Настройки профиля',
    'audit-log': '25. Журнал аудита безопасности',
    'help-center': '26. Центр помощи и инструкций',
    'public-qr-verify': '27. Публичная QR-проверка (/verify/:token)',
    'access-denied': '28. Доступ запрещён (403 Access Denied)',
    'not-found': '29. Страница не найдена (404 Not Found)',
    'server-error': '30. Ошибка сервера (500 Error Page)'
  },
  uz: {
    'landing': '1. Bosh tanishtiruv sahifasi (Landing Page)',
    'login': '2. Tizimga kirish (Login)',
    'forgot-password': '3. Parolni tiklash',
    'teacher-dashboard': '4. O‘qituvchi dashboardi',
    'deputy-dashboard': '5. Zavuch dashboardi',
    'director-dashboard': '6. Direktor dashboardi',
    'admin-dashboard': '7. Administrator dashboardi',
    'my-documents': '8. Mening hujjatlarim',
    'new-document': '9. Yangi hujjat yaratish (Wizard)',
    'document-details': '10. Hujjat tafsilotlari va Viewer',
    'review-center': '11. Tekshirish markazi (Zavuch)',
    'returned-documents': '12. Tuzatishga qaytarilgan hujjatlar',
    'approved-documents': '13. Tasdiqlangan hujjatlar',
    'document-archive': '14. Elektron arxiv',
    'assignments': '15. Hujjat topshirish vazifalari',
    'calendar': '16. Topshirish muddatlari kalendari',
    'notifications': '17. Xabarnomalar markazi',
    'analytics': '18. Direktor statistikasi va analitika',
    'reports': '19. Hisobotlar va eksport',
    'user-management': '20. Foydalanuvchilarni boshqarish',
    'school-settings': '21. Maktab sozlamalari',
    'document-categories': '22. Hujjat kategoriyalari (15 tur)',
    'workflow-settings': '23. Tasdiqlash jarayoni va ERI',
    'profile-settings': '24. Profil sozlamalari',
    'audit-log': '25. Xavfsizlik va Audit Log',
    'help-center': '26. Yordam va qo‘llanmalar markazi',
    'public-qr-verify': '27. Ochiq QR tekshiruv sahifasi (/verify/:token)',
    'access-denied': '28. Ruxsat yo‘q (403 Access Denied)',
    'not-found': '29. Sahifa topilmadi (404 Not Found)',
    'server-error': '30. Server xatoligi (500 Error Page)'
  }
};

export const INITIAL_15_CATEGORIES: Array<{
  id: string;
  code: string;
  order: number;
  requiresDirector: boolean;
  subjectScope: string;
  gradeScope: string;
  periodScope: string;
  name: Record<Locale, string>;
}> = [
  {
    id: 'cat-1',
    code: 'KTP',
    order: 1,
    requiresDirector: true,
    subjectScope: 'Бардык предметтер',
    gradeScope: '1–11',
    periodScope: 'Жылдык / Чейректик',
    name: {
      kg: '1. Календардык-тематикалык план (КТП)',
      ru: '1. Календарно-тематический план (КТП)',
      uz: '1. Kalendar-tematik reja — KTP'
    }
  },
  {
    id: 'cat-2',
    code: 'DAILY_PLAN',
    order: 2,
    requiresDirector: false,
    subjectScope: 'Бардык предметтер',
    gradeScope: '1–11',
    periodScope: 'Күнүмдүк',
    name: {
      kg: '2. Күнүмдүк сабактын планы (Конспект)',
      ru: '2. Поурочный план урока',
      uz: '2. Kundalik dars rejasi'
    }
  },
  {
    id: 'cat-3',
    code: 'OPEN_LESSON',
    order: 3,
    requiresDirector: false,
    subjectScope: 'Бардык предметтер',
    gradeScope: '1–11',
    periodScope: 'Чейректик',
    name: {
      kg: '3. Ачык сабактын иштелмеси',
      ru: '3. Разработка открытого урока',
      uz: '3. Ochiq dars ishlanmasi'
    }
  },
  {
    id: 'cat-4',
    code: 'CONTROL_WORK',
    order: 4,
    requiresDirector: false,
    subjectScope: 'Негизги предметтер',
    gradeScope: '2–11',
    periodScope: 'Чейректик',
    name: {
      kg: '4. Текшерүү иштери (Контролдук иш)',
      ru: '4. Контрольные работы',
      uz: '4. Nazorat ishlari'
    }
  },
  {
    id: 'cat-5',
    code: 'TEST_MATERIALS',
    order: 5,
    requiresDirector: false,
    subjectScope: 'Бардык предметтер',
    gradeScope: '5–11',
    periodScope: 'Чейректик',
    name: {
      kg: '5. Тесттик материалдар',
      ru: '5. Тестовые материалы',
      uz: '5. Test materiallari'
    }
  },
  {
    id: 'cat-6',
    code: 'QUARTER_REPORT',
    order: 6,
    requiresDirector: true,
    subjectScope: 'Бардык предметтер',
    gradeScope: '1–11',
    periodScope: '1–4-чейрек',
    name: {
      kg: '6. Чейректик отчёт',
      ru: '6. Четвертной отчёт',
      uz: '6. Choraklik hisobot'
    }
  },
  {
    id: 'cat-7',
    code: 'ANNUAL_REPORT',
    order: 7,
    requiresDirector: true,
    subjectScope: 'Бардык предметтер',
    gradeScope: '1–11',
    periodScope: 'Жылдык',
    name: {
      kg: '7. Жылдык отчёт',
      ru: '7. Годовой отчёт',
      uz: '7. Yillik hisobot'
    }
  },
  {
    id: 'cat-8',
    code: 'QUALITY_ANALYSIS',
    order: 8,
    requiresDirector: true,
    subjectScope: 'Бардык предметтер',
    gradeScope: '1–11',
    periodScope: 'Чейректик / Жылдык',
    name: {
      kg: '8. Билим сапатынын анализи',
      ru: '8. Анализ качества знаний',
      uz: '8. Bilim sifati tahlili'
    }
  },
  {
    id: 'cat-9',
    code: 'METHOD_DEV',
    order: 9,
    requiresDirector: false,
    subjectScope: 'Усулдук бирикмелер',
    gradeScope: '1–11',
    periodScope: 'Жылдык',
    name: {
      kg: '9. Усулдук иштелмелер',
      ru: '9. Методические разработки',
      uz: '9. Metodik ishlanmalar'
    }
  },
  {
    id: 'cat-10',
    code: 'UPBRINGING_PLAN',
    order: 10,
    requiresDirector: true,
    subjectScope: 'Тарбия иштери',
    gradeScope: '1–11',
    periodScope: 'Жылдык',
    name: {
      kg: '10. Тарбиялык иштердин планы',
      ru: '10. План воспитательной работы',
      uz: '10. Tarbiyaviy ishlar rejasi'
    }
  },
  {
    id: 'cat-11',
    code: 'HOMEROOM_DOCS',
    order: 11,
    requiresDirector: false,
    subjectScope: 'Класс жетекчилик',
    gradeScope: '1–11',
    periodScope: 'Чейректик',
    name: {
      kg: '11. Класс жетекчинин документтери',
      ru: '11. Документы классного руководителя',
      uz: '11. Sinf rahbari hujjatlari'
    }
  },
  {
    id: 'cat-12',
    code: 'OLYMPIAD_MAT',
    order: 12,
    requiresDirector: false,
    subjectScope: 'Предметтик олимпиада',
    gradeScope: '7–11',
    periodScope: 'Жылдык',
    name: {
      kg: '12. Олимпиадалык материалдар',
      ru: '12. Олимпиадные материалы',
      uz: '12. Olimpiada materiallari'
    }
  },
  {
    id: 'cat-13',
    code: 'PROTOCOLS',
    order: 13,
    requiresDirector: true,
    subjectScope: 'Усулдук кеңешме',
    gradeScope: 'Жалпы мектеп',
    periodScope: 'Чейректик',
    name: {
      kg: '13. Протоколдор (Усулдук бирикме)',
      ru: '13. Протоколы заседаний МО',
      uz: '13. Bayonnomalar'
    }
  },
  {
    id: 'cat-14',
    code: 'INDIVIDUAL_PLAN',
    order: 14,
    requiresDirector: true,
    subjectScope: 'Инклюзивдик / Жеке окуу',
    gradeScope: '1–11',
    periodScope: 'Жылдык',
    name: {
      kg: '14. Жеке билим берүү планы (ИУП)',
      ru: '14. Индивидуальный учебный план',
      uz: '14. Individual ta’lim rejasi'
    }
  },
  {
    id: 'cat-15',
    code: 'OTHER_DOCS',
    order: 15,
    requiresDirector: false,
    subjectScope: 'Жалпы',
    gradeScope: '1–11',
    periodScope: 'Бардык мезгил',
    name: {
      kg: '15. Башка документтер',
      ru: '15. Прочие документы',
      uz: '15. Boshqa hujjatlar'
    }
  }
];

export const UI_TEXT: Record<
  Locale,
  {
    appName: string;
    appTagline: string;
    schoolName: string;
    academicYear: string;
    searchPlaceholder: string;
    createNewDoc: string;
    allPagesCatalog: string;
    switchRole: string;
    internalApprovalNotice: string;
    originalTextPreserved: string;
    edusphereReadyBadge: string;
  }
> = {
  kg: {
    appName: 'EduApprove',
    appTagline: 'Кыргызстандын мектептери үчүн электрондук документ жүгүртүү жана бекитүү платформасы',
    schoolName: 'Гафур Гулям атындагы жалпы орто билим берүү мектеби',
    academicYear: '2026–2027-окуу жылы',
    searchPlaceholder: 'Документ ID (EDA-2026-...), аталышы же мугалим боюнча издөө...',
    createNewDoc: 'Жаңы документ түзүү',
    allPagesCatalog: 'Бардык 30 баракчанын каталогу',
    switchRole: 'Учурдагы роль',
    internalApprovalNotice: 'Ички электрондук бекитүү (Мамлекеттик ЭСК/ЭЦП эмес — SHA-256 + QR текшерүү)',
    originalTextPreserved: 'Мугалим жүктөгөн документтин түпнуска тексти автоматтык түрдө өзгөртүлбөйт',
    edusphereReadyBadge: 'EduSphere Pro API интеграциясына даяр'
  },
  ru: {
    appName: 'EduApprove',
    appTagline: 'Платформа электронного документооборота и утверждения для школ Кыргызстана',
    schoolName: 'Общеобразовательная средняя школа имени Гафура Гуляма',
    academicYear: '2026–2027 учебный год',
    searchPlaceholder: 'Поиск по ID документа (EDA-2026-...), названию или учителю...',
    createNewDoc: 'Создать документ',
    allPagesCatalog: 'Каталог всех 30 страниц',
    switchRole: 'Текущая роль',
    internalApprovalNotice: 'Внутреннее электронное утверждение (не заменяет гос. ЭЦП — SHA-256 + QR верификация)',
    originalTextPreserved: 'Оригинальный текст загруженного документа не изменяется при смене языка',
    edusphereReadyBadge: 'Готов к API-интеграции с EduSphere Pro'
  },
  uz: {
    appName: 'EduApprove',
    appTagline: 'Qirg‘iziston umumta’lim maktablari uchun elektron hujjat aylanishi va tasdiqlash platformasi',
    schoolName: 'G‘afur G‘ulom nomidagi umumiy o‘rta ta’lim maktabi',
    academicYear: '2026–2027 o‘quv yili',
    searchPlaceholder: 'Hujjat ID (EDA-2026-...), nomi yoki o‘qituvchi bo‘yicha qidirish...',
    createNewDoc: 'Yangi hujjat yaratish',
    allPagesCatalog: 'Barcha 30 ta sahifa katalogi',
    switchRole: 'Joriy rol',
    internalApprovalNotice: 'Ichki elektron tasdiqlash (Davlat ERI emas — SHA-256 + QR tekshiruv)',
    originalTextPreserved: 'Foydalanuvchi yuklagan hujjatning asl matni avtomatik o‘zgartirilmaydi',
    edusphereReadyBadge: 'EduSphere Pro API integratsiyasiga tayyor'
  }
};
