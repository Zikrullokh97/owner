import { type DocumentStatus, type Locale, type PageId, type UserRole } from './i18n';

export interface DocumentVersionItem {
  versionNumber: number;
  fileName: string;
  fileExtension: 'pdf' | 'docx' | 'xlsx' | 'png' | 'jpg';
  fileSizeMb: number;
  sha256Hash: string;
  uploadedAt: string;
  changelogNote: string;
  stampedPdfReady: boolean;
}

export interface ApprovalHistoryItem {
  id: string;
  versionNumber: number;
  approverName: string;
  approverRole: UserRole;
  approverPosition: string;
  decision: 'APPROVED' | 'RETURNED' | 'REJECTED';
  comment: string;
  approvalIdentifier: string;
  fileSha256Hash: string;
  timestamp: string;
  providerType: 'INTERNAL_APPROVAL';
}

export interface DocumentCommentItem {
  id: string;
  authorName: string;
  authorRole: UserRole;
  versionNumber: number;
  message: string;
  createdAt: string;
  type: 'REVIEW_NOTE' | 'RETURN_REASON' | 'REJECT_REASON' | 'TEACHER_REPLY';
}

export interface EduDocument {
  id: string;
  docNumber: string; // e.g. EDA-2026-000001
  title: string; // Original user-uploaded title (never auto-translated!)
  description: string;
  categoryId: string;
  subject: string;
  department: string;
  grade: string;
  academicYear: string;
  period: string;
  authorId: string;
  authorName: string;
  reviewerId: string;
  reviewerName: string;
  status: DocumentStatus;
  dueDate: string;
  isOverdue: boolean; // Separate computed indicator, never replaces primary status
  requiresDirectorApproval: boolean;
  currentVersion: number;
  verificationToken: string;
  createdAt: string;
  updatedAt: string;
  versions: DocumentVersionItem[];
  approvals: ApprovalHistoryItem[];
  comments: DocumentCommentItem[];
}

export interface EduUser {
  id: string;
  firstName: string;
  lastName: string;
  middleName: string;
  username: string;
  email: string;
  phone: string;
  role: UserRole;
  position: string;
  subject: string;
  department: string;
  assignedDeputyName: string;
  active: boolean;
  mustChangePassword: boolean;
  registeredAt: string;
  lastLoginAt: string;
}

export interface EduAssignment {
  id: string;
  title: string;
  categoryId: string;
  description: string;
  startDate: string;
  dueDate: string;
  targetGroup: string;
  department: string;
  isMandatory: boolean;
  templateFileName: string;
  totalAssigned: number;
  submittedCount: number;
  notSubmittedCount: number;
  lateCount: number;
  approvedCount: number;
  returnedCount: number;
}

export interface EduNotification {
  id: string;
  type:
    | 'DOC_SUBMITTED'
    | 'DOC_IN_REVIEW'
    | 'DOC_APPROVED'
    | 'DOC_RETURNED'
    | 'COMMENT_ADDED'
    | 'DUE_SOON'
    | 'OVERDUE'
    | 'NEW_ASSIGNMENT'
    | 'DIRECTOR_APPROVAL_NEEDED';
  title: Record<Locale, string>;
  body: Record<Locale, string>;
  documentId?: string;
  docNumber?: string;
  createdAt: string;
  isRead: boolean;
}

export interface EduAuditLog {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: UserRole;
  action:
    | 'LOGIN'
    | 'LOGOUT'
    | 'LOGIN_FAILED'
    | 'DOC_CREATE'
    | 'FILE_UPLOAD'
    | 'DOC_SUBMIT'
    | 'DOC_APPROVE'
    | 'DOC_RETURN'
    | 'DOC_REJECT'
    | 'DOC_DOWNLOAD'
    | 'ROLE_CHANGE'
    | 'SETTINGS_UPDATE'
    | 'DOC_ARCHIVE';
  resourceId: string;
  ipAddress: string;
  details: string;
}

export const INITIAL_USERS: EduUser[] = [
  {
    id: 'usr-teacher-1',
    firstName: 'Айнура',
    lastName: 'Маматкодирова',
    middleName: 'Закировна',
    username: 'a.mamatkodirova',
    email: 'a.mamatkodirova@gafurgulyam.edu.kg',
    phone: '+996 555 214 890',
    role: 'TEACHER',
    position: 'Кыргыз тили жана адабияты мугалими',
    subject: 'Кыргыз тили жана адабияты',
    department: 'Филология усулдук бирикмеси',
    assignedDeputyName: 'Сулайманкулова Ф. С.',
    active: true,
    mustChangePassword: false,
    registeredAt: '2026-08-25',
    lastLoginAt: '2026-11-28 09:42'
  },
  {
    id: 'usr-teacher-2',
    firstName: 'Зикруллох',
    lastName: 'Мирталифов',
    middleName: 'Зокиржонович',
    username: 'z.mirtalifov',
    email: 'z.mirtalifov@gafurgulyam.edu.kg',
    phone: '+996 550 812 345',
    role: 'TEACHER',
    position: 'Физика жана информатика мугалими',
    subject: 'Физика',
    department: 'Табигый-математикалык УБ',
    assignedDeputyName: 'Сулайманкулова Ф. С.',
    active: true,
    mustChangePassword: false,
    registeredAt: '2026-08-25',
    lastLoginAt: '2026-11-28 09:55'
  },
  {
    id: 'usr-teacher-3',
    firstName: 'Азамжон',
    lastName: 'Нурдинов',
    middleName: 'Нематович',
    username: 'a.nurdinov',
    email: 'a.nurdinov@gafurgulyam.edu.kg',
    phone: '+996 772 341 908',
    role: 'TEACHER',
    position: 'Математика жана алгебра мугалими',
    subject: 'Алгебра',
    department: 'Табигый-математикалык УБ',
    assignedDeputyName: 'Сулайманкулова Ф. С.',
    active: true,
    mustChangePassword: false,
    registeredAt: '2026-08-26',
    lastLoginAt: '2026-11-28 08:30'
  },
  {
    id: 'usr-teacher-4',
    firstName: 'Гулмира',
    lastName: 'Имамова',
    middleName: 'Маматовна',
    username: 'g.imamova',
    email: 'g.imamova@gafurgulyam.edu.kg',
    phone: '+996 700 129 440',
    role: 'TEACHER',
    position: 'Химия жана биология мугалими',
    subject: 'Химия',
    department: 'Табигый-математикалык УБ',
    assignedDeputyName: 'Сулайманкулова Ф. С.',
    active: true,
    mustChangePassword: true,
    registeredAt: '2026-08-27',
    lastLoginAt: '2026-11-27 16:15'
  },
  {
    id: 'usr-deputy-1',
    firstName: 'Феруза',
    lastName: 'Сулайманкулова',
    middleName: 'Сабировна',
    username: 'f.sulaymankulova',
    email: 'zavuch@gafurgulyam.edu.kg',
    phone: '+996 557 901 122',
    role: 'DEPUTY_DIRECTOR',
    position: 'Окуу-тарбия иштери боюнча директордун орун басары (Завуч)',
    subject: 'Кыргыз адабияты',
    department: 'Окуу бөлүмү',
    assignedDeputyName: '—',
    active: true,
    mustChangePassword: false,
    registeredAt: '2026-08-20',
    lastLoginAt: '2026-11-28 10:01'
  },
  {
    id: 'usr-director-1',
    firstName: 'Бахтияр',
    lastName: 'Турсунбаев',
    middleName: 'Каримович',
    username: 'director',
    email: 'director@gafurgulyam.edu.kg',
    phone: '+996 551 770 001',
    role: 'DIRECTOR',
    position: 'Мектеп директору',
    subject: 'Тарых',
    department: 'Администрация',
    assignedDeputyName: '—',
    active: true,
    mustChangePassword: false,
    registeredAt: '2026-08-18',
    lastLoginAt: '2026-11-28 09:10'
  },
  {
    id: 'usr-admin-1',
    firstName: 'Эрлан',
    lastName: 'Кадыров',
    middleName: 'Токтосунович',
    username: 'sysadmin',
    email: 'it-admin@gafurgulyam.edu.kg',
    phone: '+996 705 888 999',
    role: 'ADMIN',
    position: 'Системалык администратор / МКТ адиси',
    subject: 'Информатика',
    department: 'IT жана Коопсуздук',
    assignedDeputyName: '—',
    active: true,
    mustChangePassword: false,
    registeredAt: '2026-08-15',
    lastLoginAt: '2026-11-28 10:05'
  }
];

export const INITIAL_DOCUMENTS: EduDocument[] = [
  {
    id: 'doc-1',
    docNumber: 'EDA-2026-000001',
    title: '11-А жана 11-Б класстары үчүн Кыргыз адабияты боюнча 2026–2027-окуу жылына КТП',
    description: 'Кыргыз Республикасынын Билим берүү жана илим министрлигинин жаңы мамлекеттик стандартынын негизинде түзүлгөн 68 сааттык КТП.',
    categoryId: 'cat-1',
    subject: 'Кыргыз тили жана адабияты',
    department: 'Филология усулдук бирикмеси',
    grade: '11-А, 11-Б',
    academicYear: '2026–2027',
    period: 'Жылдык (I–IV чейрек)',
    authorId: 'usr-teacher-1',
    authorName: 'Маматкодирова А. З.',
    reviewerId: 'usr-deputy-1',
    reviewerName: 'Сулайманкулова Ф. С.',
    status: 'APPROVED',
    dueDate: '2026-09-10',
    isOverdue: false,
    requiresDirectorApproval: true,
    currentVersion: 2,
    verificationToken: 'vrf_2026_gg_ktp11_9f8a7c6b5d4e3f2a',
    createdAt: '2026-09-02 10:15',
    updatedAt: '2026-09-05 14:30',
    versions: [
      {
        versionNumber: 1,
        fileName: 'KTP_Kyrgyz_Adabiyaty_11_klass_v1.docx',
        fileExtension: 'docx',
        fileSizeMb: 1.8,
        sha256Hash: '3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b',
        uploadedAt: '2026-09-02 10:15',
        changelogNote: 'Баштапкы версия жүктөлдү',
        stampedPdfReady: false
      },
      {
        versionNumber: 2,
        fileName: 'KTP_Kyrgyz_Adabiyaty_11_klass_v2_final.pdf',
        fileExtension: 'pdf',
        fileSizeMb: 2.4,
        sha256Hash: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
        uploadedAt: '2026-09-04 16:40',
        changelogNote: 'Завучтун сунушу боюнча Ч. Айтматовдун чыгармаларына 2 саат кошулду',
        stampedPdfReady: true
      }
    ],
    approvals: [
      {
        id: 'apr-1',
        versionNumber: 1,
        approverName: 'Сулайманкулова Ф. С.',
        approverRole: 'DEPUTY_DIRECTOR',
        approverPosition: 'Окуу-тарбия иштери боюнча завуч',
        decision: 'RETURNED',
        comment: '3-чейректеги сааттардын саны окуу планынан 2 саатка айырмаланып турат. Түзөтүп кайра жөнөтүңүз.',
        approvalIdentifier: 'APR-2026-104A2B',
        fileSha256Hash: '3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b',
        timestamp: '2026-09-03 11:20',
        providerType: 'INTERNAL_APPROVAL'
      },
      {
        id: 'apr-2',
        versionNumber: 2,
        approverName: 'Сулайманкулова Ф. С.',
        approverRole: 'DEPUTY_DIRECTOR',
        approverPosition: 'Окуу-тарбия иштери боюнча завуч',
        decision: 'APPROVED',
        comment: 'Мамлекеттик стандартка толук жооп берет. Директордун бекитүүсүнө сунушталды.',
        approvalIdentifier: 'APR-2026-7C91E4',
        fileSha256Hash: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
        timestamp: '2026-09-05 11:05',
        providerType: 'INTERNAL_APPROVAL'
      },
      {
        id: 'apr-3',
        versionNumber: 2,
        approverName: 'Турсунбаев Б. К.',
        approverRole: 'DIRECTOR',
        approverPosition: 'Мектеп директору',
        decision: 'APPROVED',
        comment: '2026–2027-окуу жылына расмий бекитилди.',
        approvalIdentifier: 'APR-2026-99D4F1',
        fileSha256Hash: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
        timestamp: '2026-09-05 14:30',
        providerType: 'INTERNAL_APPROVAL'
      }
    ],
    comments: [
      {
        id: 'cmt-1',
        authorName: 'Сулайманкулова Ф. С.',
        authorRole: 'DEPUTY_DIRECTOR',
        versionNumber: 1,
        message: '3-чейректеги сааттардын саны окуу планынан 2 саатка айырмаланып турат. Түзөтүп кайра жөнөтүңүз.',
        createdAt: '2026-09-03 11:20',
        type: 'RETURN_REASON'
      },
      {
        id: 'cmt-2',
        authorName: 'Маматкодирова А. З.',
        authorRole: 'TEACHER',
        versionNumber: 2,
        message: 'Сааттар такталды жана v2 версиясы жүктөлдү.',
        createdAt: '2026-09-04 16:41',
        type: 'TEACHER_REPLY'
      }
    ]
  },
  {
    id: 'doc-2',
    docNumber: 'EDA-2026-000002',
    title: 'Физика 11-А класс: Электромагниттик индукция кубулушу (Ачык сабактын иштелмеси)',
    description: 'STEM лабораториялык тажрыйбалар жана интерактивдүү симуляция менен ачык сабактын толук планы.',
    categoryId: 'cat-3',
    subject: 'Физика',
    department: 'Табигый-математикалык УБ',
    grade: '11-А',
    academicYear: '2026–2027',
    period: 'II чейрек',
    authorId: 'usr-teacher-2',
    authorName: 'Мирталифов З. З.',
    reviewerId: 'usr-deputy-1',
    reviewerName: 'Сулайманкулова Ф. С.',
    status: 'IN_REVIEW',
    dueDate: '2026-11-30',
    isOverdue: false,
    requiresDirectorApproval: false,
    currentVersion: 1,
    verificationToken: 'vrf_2026_gg_phys11_2b4c6d8e0f1a3b5c',
    createdAt: '2026-11-27 15:20',
    updatedAt: '2026-11-28 08:45',
    versions: [
      {
        versionNumber: 1,
        fileName: 'Achyk_Sabak_Fizika_11A_Induksiya.pdf',
        fileExtension: 'pdf',
        fileSizeMb: 3.6,
        sha256Hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        uploadedAt: '2026-11-27 15:20',
        changelogNote: 'Ачык сабактын презентациясы жана конспектиси',
        stampedPdfReady: false
      }
    ],
    approvals: [],
    comments: [
      {
        id: 'cmt-3',
        authorName: 'Сулайманкулова Ф. С.',
        authorRole: 'DEPUTY_DIRECTOR',
        versionNumber: 1,
        message: 'Документ текшерүүгө алынды. Баалоо критерийлери абдан жакшы түзүлгөн.',
        createdAt: '2026-11-28 08:45',
        type: 'REVIEW_NOTE'
      }
    ]
  },
  {
    id: 'doc-3',
    docNumber: 'EDA-2026-000003',
    title: 'Алгебра 10-А, 10-Б класстар: II чейректик текшерүү иштеринин жыйнагы',
    description: 'Тригонометриялык теңдемелер жана функциялар боюнча 4 варианттуу текшерүү иши.',
    categoryId: 'cat-4',
    subject: 'Алгебра',
    department: 'Табигый-математикалык УБ',
    grade: '10-А, 10-Б',
    academicYear: '2026–2027',
    period: 'II чейрек',
    authorId: 'usr-teacher-3',
    authorName: 'Нурдинов А. Н.',
    reviewerId: 'usr-deputy-1',
    reviewerName: 'Сулайманкулова Ф. С.',
    status: 'RETURNED',
    dueDate: '2026-11-26',
    isOverdue: true,
    requiresDirectorApproval: false,
    currentVersion: 1,
    verificationToken: 'vrf_2026_gg_alg10_5d7e9f1a2b3c4d5e',
    createdAt: '2026-11-24 14:10',
    updatedAt: '2026-11-26 17:00',
    versions: [
      {
        versionNumber: 1,
        fileName: 'Algebra_10_Teksheruu_Ishi_Q2.docx',
        fileExtension: 'docx',
        fileSizeMb: 1.2,
        sha256Hash: '4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a',
        uploadedAt: '2026-11-24 14:10',
        changelogNote: 'Баштапкы 2 вариант',
        stampedPdfReady: false
      }
    ],
    approvals: [
      {
        id: 'apr-4',
        versionNumber: 1,
        approverName: 'Сулайманкулова Ф. С.',
        approverRole: 'DEPUTY_DIRECTOR',
        approverPosition: 'Окуу-тарбия иштери боюнча завуч',
        decision: 'RETURNED',
        comment: 'Жооптордун ачкычы (критерийлери) жана 3–4-варианттар кошулбай калган. Толуктап кайра жүктөңүз.',
        approvalIdentifier: 'APR-2026-33F8B2',
        fileSha256Hash: '4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a',
        timestamp: '2026-11-26 17:00',
        providerType: 'INTERNAL_APPROVAL'
      }
    ],
    comments: [
      {
        id: 'cmt-4',
        authorName: 'Сулайманкулова Ф. С.',
        authorRole: 'DEPUTY_DIRECTOR',
        versionNumber: 1,
        message: 'Жооптордун ачкычы (критерийлери) жана 3–4-варианттар кошулбай калган. Толуктап кайра жүктөңүз.',
        createdAt: '2026-11-26 17:00',
        type: 'RETURN_REASON'
      }
    ]
  },
  {
    id: 'doc-4',
    docNumber: 'EDA-2026-000004',
    title: 'Химия 9-А, 9-Б, 9-В: I чейректин билим сапатынын анализи жана мониторинги',
    description: '9-класстардын химия предмети боюнча жетишүүсү, сапаттык көрсөткүчү (68.4%) жана коррекциялык план.',
    categoryId: 'cat-8',
    subject: 'Химия',
    department: 'Табигый-математикалык УБ',
    grade: '9-А, 9-Б, 9-В',
    academicYear: '2026–2027',
    period: 'I чейрек',
    authorId: 'usr-teacher-4',
    authorName: 'Имамова Г. М.',
    reviewerId: 'usr-deputy-1',
    reviewerName: 'Сулайманкулова Ф. С.',
    status: 'PENDING_DIRECTOR',
    dueDate: '2026-11-29',
    isOverdue: false,
    requiresDirectorApproval: true,
    currentVersion: 1,
    verificationToken: 'vrf_2026_gg_chem9_8a9b0c1d2e3f4a5b',
    createdAt: '2026-11-25 11:30',
    updatedAt: '2026-11-27 16:50',
    versions: [
      {
        versionNumber: 1,
        fileName: 'Himiya_9klass_Bilim_Sapaty_Q1.xlsx',
        fileExtension: 'xlsx',
        fileSizeMb: 0.95,
        sha256Hash: 'ef2d127de37b942baad06145e54b0c619a1f22327b2ebbcfbec78f5564afe39d',
        uploadedAt: '2026-11-25 11:30',
        changelogNote: 'Чейректик своддук таблица жана диаграммалар',
        stampedPdfReady: false
      }
    ],
    approvals: [
      {
        id: 'apr-5',
        versionNumber: 1,
        approverName: 'Сулайманкулова Ф. С.',
        approverRole: 'DEPUTY_DIRECTOR',
        approverPosition: 'Окуу-тарбия иштери боюнча завуч',
        decision: 'APPROVED',
        comment: 'Цифралар электрондук журнал менен дал келет. Директордун акыркы бекитүүсүнө жөнөтүлдү.',
        approvalIdentifier: 'APR-2026-55C1D9',
        fileSha256Hash: 'ef2d127de37b942baad06145e54b0c619a1f22327b2ebbcfbec78f5564afe39d',
        timestamp: '2026-11-27 16:50',
        providerType: 'INTERNAL_APPROVAL'
      }
    ],
    comments: []
  },
  {
    id: 'doc-5',
    docNumber: 'EDA-2026-000005',
    title: 'Кыргыз тили 8-А класс: Сүйлөмдүн бир өңчөй мүчөлөрү (Күнүмдүк сабактын планы)',
    description: 'Кыргыз тилинен 45 мүнөттүк күнүмдүк сабактын иштелмеси жана таркатма карточкалар.',
    categoryId: 'cat-2',
    subject: 'Кыргыз тили жана адабияты',
    department: 'Филология усулдук бирикмеси',
    grade: '8-А',
    academicYear: '2026–2027',
    period: 'II чейрек',
    authorId: 'usr-teacher-1',
    authorName: 'Маматкодирова А. З.',
    reviewerId: 'usr-deputy-1',
    reviewerName: 'Сулайманкулова Ф. С.',
    status: 'SUBMITTED',
    dueDate: '2026-11-29',
    isOverdue: false,
    requiresDirectorApproval: false,
    currentVersion: 1,
    verificationToken: 'vrf_2026_gg_kyrg8_1c2d3e4f5a6b7c8d',
    createdAt: '2026-11-28 08:20',
    updatedAt: '2026-11-28 08:20',
    versions: [
      {
        versionNumber: 1,
        fileName: 'Konspekt_8A_Bir_Onchoy_Mucholor.pdf',
        fileExtension: 'pdf',
        fileSizeMb: 1.4,
        sha256Hash: '7902699be42c8a8e46fbbb4501726517e86b22c56a189f7625a6da49081b2451',
        uploadedAt: '2026-11-28 08:20',
        changelogNote: 'Баштапкы жөнөтүү',
        stampedPdfReady: false
      }
    ],
    approvals: [],
    comments: []
  },
  {
    id: 'doc-6',
    docNumber: 'EDA-2026-000006',
    title: '9-Б класс жетекчисинин II чейрекке карата тарбиялык иштер планы',
    description: 'Ата-энелер чогулушу, коопсуздук сааттары жана маданий иш-чаралар планы.',
    categoryId: 'cat-10',
    subject: 'Тарбия иштери',
    department: 'Филология усулдук бирикмеси',
    grade: '9-Б',
    academicYear: '2026–2027',
    period: 'II чейрек',
    authorId: 'usr-teacher-1',
    authorName: 'Маматкодирова А. З.',
    reviewerId: 'usr-deputy-1',
    reviewerName: 'Сулайманкулова Ф. С.',
    status: 'DRAFT',
    dueDate: '2026-12-02',
    isOverdue: false,
    requiresDirectorApproval: true,
    currentVersion: 1,
    verificationToken: 'vrf_2026_gg_tarb9_9e0f1a2b3c4d5e6f',
    createdAt: '2026-11-28 09:30',
    updatedAt: '2026-11-28 09:30',
    versions: [
      {
        versionNumber: 1,
        fileName: 'Tarbiyalyk_Plan_9B_Q2_draft.docx',
        fileExtension: 'docx',
        fileSizeMb: 0.85,
        sha256Hash: '2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae',
        uploadedAt: '2026-11-28 09:30',
        changelogNote: 'Каралама сакталды',
        stampedPdfReady: false
      }
    ],
    approvals: [],
    comments: []
  }
];

export const INITIAL_ASSIGNMENTS: EduAssignment[] = [
  {
    id: 'asg-1',
    title: 'II чейректик текшерүү жана тесттик материалдарды тапшыруу',
    categoryId: 'cat-4',
    description: 'Бардык предметтик мугалимдер II чейрек үчүн текшерүү иштеринин варианттарын жана баалоо критерийлерин жүктөшү зарыл.',
    startDate: '2026-11-15',
    dueDate: '2026-11-30',
    targetGroup: '5–11-класстардын предметтик мугалимдери',
    department: 'Бардык усулдук бирикмелер',
    isMandatory: true,
    templateFileName: 'Shablon_Teksheruu_Ishi_2026.docx',
    totalAssigned: 54,
    submittedCount: 46,
    notSubmittedCount: 8,
    lateCount: 3,
    approvedCount: 38,
    returnedCount: 5
  },
  {
    id: 'asg-2',
    title: 'Декабрь айындагы ачык сабактардын иштелмелери',
    categoryId: 'cat-3',
    description: 'Усулдук жумалыктын алкагында өтүлүүчү ачык сабактардын план-конспектилерин бекитүүгө жөнөтүү.',
    startDate: '2026-11-20',
    dueDate: '2026-12-05',
    targetGroup: 'Табигый-математикалык жана Филология УБ',
    department: 'Табигый-математикалык УБ',
    isMandatory: true,
    templateFileName: 'Shablon_Achyk_Sabak_STEM.pdf',
    totalAssigned: 28,
    submittedCount: 19,
    notSubmittedCount: 9,
    lateCount: 0,
    approvedCount: 14,
    returnedCount: 2
  },
  {
    id: 'asg-3',
    title: 'Мектеп ичиндеги предметтик олимпиада тапшырмалары',
    categoryId: 'cat-12',
    description: '7–11-класстар үчүн мектептик этаптын олимпиадалык тапшырмалары жана чечимдери.',
    startDate: '2026-11-22',
    dueDate: '2026-12-10',
    targetGroup: 'Олимпиада комиссиясынын мүчөлөрү',
    department: 'Окуу бөлүмү',
    isMandatory: false,
    templateFileName: 'Olimpiada_Talaptary_2026.pdf',
    totalAssigned: 18,
    submittedCount: 15,
    notSubmittedCount: 3,
    lateCount: 1,
    approvedCount: 12,
    returnedCount: 1
  }
];

export const INITIAL_NOTIFICATIONS: EduNotification[] = [
  {
    id: 'ntf-1',
    type: 'DOC_APPROVED',
    title: {
      kg: 'Документ расмий бекитилди (EDA-2026-000001)',
      ru: 'Документ официально утверждён (EDA-2026-000001)',
      uz: 'Hujjat rasman tasdiqlandi (EDA-2026-000001)'
    },
    body: {
      kg: 'Сиздин 11-А, 11-Б класстар үчүн КТП документиңиз директор тарабынан бекитилип, QR-код менен архивге жайгаштырылды.',
      ru: 'Ваш КТП для 11-А, 11-Б классов утверждён директором и помещён в электронный архив с QR-кодом.',
      uz: 'Sizning 11-A, 11-B sinflar uchun KTP hujjatingiz direktor tomonidan tasdiqlanib, QR-kod bilan arxivga joylandi.'
    },
    documentId: 'doc-1',
    docNumber: 'EDA-2026-000001',
    createdAt: '2026-11-28 09:15',
    isRead: false
  },
  {
    id: 'ntf-2',
    type: 'DOC_RETURNED',
    title: {
      kg: 'Документ оңдоого кайтарылды (EDA-2026-000003)',
      ru: 'Документ возвращён на доработку (EDA-2026-000003)',
      uz: 'Hujjat tuzatishga qaytarildi (EDA-2026-000003)'
    },
    body: {
      kg: 'Завуч Сулайманкулова Ф. С. комментарий калтырды: 3–4-варианттарды жана жооптордун ачкычын кошуп кайра жүктөңүз.',
      ru: 'Завуч Сулайманкулова Ф. С. оставила комментарий: добавьте 3–4 варианты и ключи ответов.',
      uz: 'Zavuch Sulaymankulova F. S. izoh qoldirdi: 3–4-variantlar va javoblar kalitini qo‘shib qayta yuklang.'
    },
    documentId: 'doc-3',
    docNumber: 'EDA-2026-000003',
    createdAt: '2026-11-28 08:50',
    isRead: false
  },
  {
    id: 'ntf-3',
    type: 'DIRECTOR_APPROVAL_NEEDED',
    title: {
      kg: 'Директордун акыркы бекитүүсү талап кылынат (EDA-2026-000004)',
      ru: 'Требуется финальное утверждение директора (EDA-2026-000004)',
      uz: 'Direktorning yakuniy tasdig‘i talab qilinmoqda (EDA-2026-000004)'
    },
    body: {
      kg: 'Химия предмети боюнча I чейректин билим сапатынын анализи завуч тарабынан текшерилип, директордун тастыктоосуна өттү.',
      ru: 'Анализ качества знаний по химии за I четверть проверен завучем и ожидает утверждения директора.',
      uz: 'Kimyo fani bo‘yicha I chorak bilim sifati tahlili zavuch tomonidan tekshirilib, direktor tasdig‘iga o‘tdi.'
    },
    documentId: 'doc-4',
    docNumber: 'EDA-2026-000004',
    createdAt: '2026-11-27 16:51',
    isRead: false
  },
  {
    id: 'ntf-4',
    type: 'DUE_SOON',
    title: {
      kg: 'Тапшыруу мөөнөтү жакындап калды (30-ноябрь)',
      ru: 'Приближается срок сдачи задания (30 ноября)',
      uz: 'Topshirish muddati yaqinlashmoqda (30-noyabr)'
    },
    body: {
      kg: 'II чейректик текшерүү иштерин тапшыруу мөөнөтүнө 2 күн калды.',
      ru: 'До окончания срока сдачи контрольных работ за II четверть осталось 2 дня.',
      uz: 'II chorak nazorat ishlarini topshirish muddatiga 2 kun qoldi.'
    },
    createdAt: '2026-11-28 08:00',
    isRead: true
  }
];

export const INITIAL_AUDIT_LOGS: EduAuditLog[] = [
  {
    id: 'aud-1',
    timestamp: '2026-11-28 10:05:12',
    actorName: 'Кадыров Э. Т.',
    actorRole: 'ADMIN',
    action: 'LOGIN',
    resourceId: 'usr-admin-1',
    ipAddress: '192.168.16.10',
    details: 'Auth.js HttpOnly сессиясы түзүлдү (2FA текшерилди)'
  },
  {
    id: 'aud-2',
    timestamp: '2026-11-28 08:45:03',
    actorName: 'Сулайманкулова Ф. С.',
    actorRole: 'DEPUTY_DIRECTOR',
    action: 'DOC_SUBMIT',
    resourceId: 'EDA-2026-000002',
    ipAddress: '192.168.16.24',
    details: 'Документ IN_REVIEW статусуна өткөрүлдү (Версия v1)'
  },
  {
    id: 'aud-3',
    timestamp: '2026-11-28 08:20:44',
    actorName: 'Маматкодирова А. З.',
    actorRole: 'TEACHER',
    action: 'FILE_UPLOAD',
    resourceId: 'EDA-2026-000005',
    ipAddress: '192.168.16.45',
    details: 'MinIO S3 private bucket: Konspekt_8A_Bir_Onchoy_Mucholor.pdf (SHA-256: 7902699b...2451)'
  },
  {
    id: 'aud-4',
    timestamp: '2026-11-27 16:50:19',
    actorName: 'Сулайманкулова Ф. С.',
    actorRole: 'DEPUTY_DIRECTOR',
    action: 'DOC_APPROVE',
    resourceId: 'EDA-2026-000004',
    ipAddress: '192.168.16.24',
    details: 'InternalApprovalProvider: APR-2026-55C1D9 → PENDING_DIRECTOR'
  },
  {
    id: 'aud-5',
    timestamp: '2026-11-26 17:00:08',
    actorName: 'Сулайманкулова Ф. С.',
    actorRole: 'DEPUTY_DIRECTOR',
    action: 'DOC_RETURN',
    resourceId: 'EDA-2026-000003',
    ipAddress: '192.168.16.24',
    details: 'RETURNED статусу: милдеттүү комментарий сакталды (Версия v1)'
  }
];
