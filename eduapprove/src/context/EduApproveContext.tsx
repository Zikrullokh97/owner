'use client';

import React, { createContext, useContext, useState } from 'react';
import {
  INITIAL_15_CATEGORIES,
  type DocumentStatus,
  type Locale,
  type PageId,
  type UserRole
} from '@/lib/i18n';
import {
  INITIAL_ASSIGNMENTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_DOCUMENTS,
  INITIAL_NOTIFICATIONS,
  INITIAL_USERS,
  type EduAssignment,
  type EduAuditLog,
  type EduDocument,
  type EduNotification,
  type EduUser
} from '@/lib/mockData';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'warning' | 'danger' | 'info';
}

interface EduApproveContextValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  darkMode: boolean;
  setDarkMode: (d: boolean) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (c: boolean) => void;
  role: UserRole;
  setRole: (r: UserRole) => void;
  activePage: PageId;
  navigate: (p: PageId, docId?: string) => void;
  selectedDocId: string;
  setSelectedDocId: (id: string) => void;
  documents: EduDocument[];
  users: EduUser[];
  categories: typeof INITIAL_15_CATEGORIES;
  assignments: EduAssignment[];
  notifications: EduNotification[];
  auditLogs: EduAuditLog[];
  toasts: ToastItem[];
  pushToast: (t: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
  maxUploadSizeMb: number;
  setMaxUploadSizeMb: (mb: number) => void;
  // Interactive workflow actions
  createDocument: (input: {
    title: string;
    description: string;
    categoryId: string;
    subject: string;
    grade: string;
    academicYear: string;
    period: string;
    reviewerName: string;
    fileName: string;
    fileExtension: 'pdf' | 'docx' | 'xlsx' | 'png' | 'jpg';
    fileSizeMb: number;
    asDraft: boolean;
  }) => EduDocument;
  approveDocument: (docId: string, comment: string) => void;
  returnDocument: (docId: string, comment: string) => void;
  rejectDocument: (docId: string, reason: string) => void;
  uploadNewVersion: (docId: string, fileName: string, changelogNote: string) => void;
  archiveDocument: (docId: string) => void;
  deleteDraftDocument: (docId: string) => void;
  markAllNotificationsRead: () => void;
  markNotificationRead: (id: string) => void;
  addUser: (u: Omit<EduUser, 'id' | 'registeredAt' | 'lastLoginAt'>) => void;
  toggleUserActive: (id: string) => void;
  createAssignment: (a: Omit<EduAssignment, 'id' | 'submittedCount' | 'notSubmittedCount' | 'lateCount' | 'approvedCount' | 'returnedCount'>) => void;
  toggleCategoryDirectorRequirement: (catId: string) => void;
}

const EduApproveContext = createContext<EduApproveContextValue | null>(null);

export const EduApproveProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocale] = useState<Locale>('kg'); // KG default per Section 5
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [role, setRoleState] = useState<UserRole>('TEACHER');
  const [activePage, setActivePage] = useState<PageId>('teacher-dashboard');
  const [selectedDocId, setSelectedDocId] = useState<string>('doc-1');

  const [documents, setDocuments] = useState<EduDocument[]>(INITIAL_DOCUMENTS);
  const [users, setUsers] = useState<EduUser[]>(INITIAL_USERS);
  const [categories, setCategories] = useState(INITIAL_15_CATEGORIES);
  const [assignments, setAssignments] = useState<EduAssignment[]>(INITIAL_ASSIGNMENTS);
  const [notifications, setNotifications] = useState<EduNotification[]>(INITIAL_NOTIFICATIONS);
  const [auditLogs, setAuditLogs] = useState<EduAuditLog[]>(INITIAL_AUDIT_LOGS);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [maxUploadSizeMb, setMaxUploadSizeMb] = useState<number>(50);

  const pushToast = (t: Omit<ToastItem, 'id'>) => {
    const id = `tst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts(prev => [{ ...t, id }, ...prev.slice(0, 3)]);
    setTimeout(() => {
      setToasts(prev => prev.filter(item => item.id !== id));
    }, 4500);
  };

  const dismissToast = (id: string) => {
    setToasts(prev => prev.filter(item => item.id !== id));
  };

  const setRole = (newRole: UserRole) => {
    setRoleState(newRole);
    if (newRole === 'TEACHER') setActivePage('teacher-dashboard');
    else if (newRole === 'DEPUTY_DIRECTOR') setActivePage('deputy-dashboard');
    else if (newRole === 'DIRECTOR') setActivePage('director-dashboard');
    else if (newRole === 'ADMIN') setActivePage('admin-dashboard');
  };

  const navigate = (p: PageId, docId?: string) => {
    if (docId) setSelectedDocId(docId);
    setActivePage(p);
  };

  const appendAudit = (action: EduAuditLog['action'], resourceId: string, details: string) => {
    const actorName =
      role === 'TEACHER'
        ? 'Маматкодирова А. З.'
        : role === 'DEPUTY_DIRECTOR'
        ? 'Сулайманкулова Ф. С.'
        : role === 'DIRECTOR'
        ? 'Турсунбаев Б. К.'
        : 'Кадыров Э. Т.';
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    setAuditLogs(prev => [
      {
        id: `aud-${Date.now()}`,
        timestamp: nowStr,
        actorName,
        actorRole: role,
        action,
        resourceId,
        ipAddress: '192.168.16.45',
        details
      },
      ...prev
    ]);
  };

  const createDocument: EduApproveContextValue['createDocument'] = input => {
    const nextNum = documents.length + 1;
    const docNumber = `EDA-2026-${String(nextNum).padStart(6, '0')}`;
    const cat = categories.find(c => c.id === input.categoryId);
    const sha = Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    const nowStr = '2026-11-28 10:35';
    const newDoc: EduDocument = {
      id: `doc-${Date.now()}`,
      docNumber,
      title: input.title,
      description: input.description,
      categoryId: input.categoryId,
      subject: input.subject,
      department: 'Филология усулдук бирикмеси',
      grade: input.grade,
      academicYear: input.academicYear,
      period: input.period,
      authorId: 'usr-teacher-1',
      authorName: 'Маматкодирова А. З.',
      reviewerId: 'usr-deputy-1',
      reviewerName: input.reviewerName,
      status: input.asDraft ? 'DRAFT' : 'SUBMITTED',
      dueDate: '2026-12-05',
      isOverdue: false,
      requiresDirectorApproval: Boolean(cat?.requiresDirector),
      currentVersion: 1,
      verificationToken: `vrf_2026_${docNumber.toLowerCase().replace(/-/g, '_')}_${sha.slice(0, 10)}`,
      createdAt: nowStr,
      updatedAt: nowStr,
      versions: [
        {
          versionNumber: 1,
          fileName: input.fileName,
          fileExtension: input.fileExtension,
          fileSizeMb: input.fileSizeMb,
          sha256Hash: sha,
          uploadedAt: nowStr,
          changelogNote: input.asDraft ? 'Каралама катары сакталды' : 'Завучка текшерүүгө жөнөтүлдү',
          stampedPdfReady: false
        }
      ],
      approvals: [],
      comments: []
    };

    setDocuments(prev => [newDoc, ...prev]);
    setSelectedDocId(newDoc.id);
    appendAudit(
      input.asDraft ? 'DOC_CREATE' : 'DOC_SUBMIT',
      docNumber,
      `${input.asDraft ? 'DRAFT' : 'SUBMITTED'}: ${input.fileName} (SHA-256: ${sha.slice(0, 12)}...)`
    );

    pushToast({
      title: input.asDraft
        ? `Каралама сакталды (${docNumber})`
        : `Документ завучка жөнөтүлдү (${docNumber})`,
      description: input.title,
      variant: 'success'
    });

    return newDoc;
  };

  const approveDocument = (docId: string, comment: string) => {
    if (role === 'ADMIN') {
      pushToast({
        title: 'Уруксат берилген жок (RBAC)',
        description: 'Системалык администратор педагогикалык документтерди беките албайт.',
        variant: 'danger'
      });
      return;
    }

    setDocuments(prev =>
      prev.map(doc => {
        if (doc.id !== docId) return doc;
        // Idempotency check: prevent duplicate approval of already APPROVED document
        if (doc.status === 'APPROVED') return doc;

        const isDeputy = role === 'DEPUTY_DIRECTOR';
        const nextStatus: DocumentStatus =
          isDeputy && doc.requiresDirectorApproval ? 'PENDING_DIRECTOR' : 'APPROVED';
        const aprId = `APR-2026-${Math.random().toString(16).slice(2, 8).toUpperCase()}`;
        const latestVer = doc.versions[doc.versions.length - 1];
        const approverName = isDeputy ? 'Сулайманкулова Ф. С.' : 'Турсунбаев Б. К.';
        const approverPos = isDeputy ? 'Окуу-тарбия иштери боюнча завуч' : 'Мектеп директору';

        const updatedVersions = doc.versions.map((v, idx) =>
          idx === doc.versions.length - 1 && nextStatus === 'APPROVED'
            ? { ...v, stampedPdfReady: true }
            : v
        );

        appendAudit(
          'DOC_APPROVE',
          doc.docNumber,
          `${aprId} (${nextStatus}) — Версия v${doc.currentVersion}, SHA-256: ${latestVer.sha256Hash.slice(0, 14)}...`
        );

        pushToast({
          title:
            nextStatus === 'PENDING_DIRECTOR'
              ? `Завуч тастыктады → Директорго жөнөтүлдү (${doc.docNumber})`
              : `Документ расмий бекитилди + QR PDF даяр (${doc.docNumber})`,
          description: `Тастыктоо коду: ${aprId}`,
          variant: 'success'
        });

        return {
          ...doc,
          status: nextStatus,
          updatedAt: '2026-11-28 10:36',
          versions: updatedVersions,
          approvals: [
            ...doc.approvals,
            {
              id: `apr-${Date.now()}`,
              versionNumber: doc.currentVersion,
              approverName,
              approverRole: role,
              approverPosition: approverPos,
              decision: 'APPROVED',
              comment: comment || 'Талапка жооп берет. Бекитилди.',
              approvalIdentifier: aprId,
              fileSha256Hash: latestVer.sha256Hash,
              timestamp: '2026-11-28 10:36',
              providerType: 'INTERNAL_APPROVAL'
            }
          ]
        };
      })
    );
  };

  const returnDocument = (docId: string, comment: string) => {
    if (!comment.trim()) {
      pushToast({
        title: 'Комментарий милдеттүү!',
        description: 'Документти оңдоого кайтарууда себебин жана сунуштарды жазуу талап кылынат.',
        variant: 'warning'
      });
      return;
    }

    setDocuments(prev =>
      prev.map(doc => {
        if (doc.id !== docId) return doc;
        const aprId = `APR-2026-${Math.random().toString(16).slice(2, 8).toUpperCase()}`;
        const latestVer = doc.versions[doc.versions.length - 1];
        appendAudit('DOC_RETURN', doc.docNumber, `RETURNED (v${doc.currentVersion}): ${comment}`);
        pushToast({
          title: `Документ оңдоого кайтарылды (${doc.docNumber})`,
          description: comment,
          variant: 'warning'
        });
        return {
          ...doc,
          status: 'RETURNED',
          updatedAt: '2026-11-28 10:37',
          approvals: [
            ...doc.approvals,
            {
              id: `apr-${Date.now()}`,
              versionNumber: doc.currentVersion,
              approverName: 'Сулайманкулова Ф. С.',
              approverRole: 'DEPUTY_DIRECTOR',
              approverPosition: 'Окуу-тарбия иштери боюнча завуч',
              decision: 'RETURNED',
              comment,
              approvalIdentifier: aprId,
              fileSha256Hash: latestVer.sha256Hash,
              timestamp: '2026-11-28 10:37',
              providerType: 'INTERNAL_APPROVAL'
            }
          ],
          comments: [
            ...doc.comments,
            {
              id: `cmt-${Date.now()}`,
              authorName: 'Сулайманкулова Ф. С.',
              authorRole: 'DEPUTY_DIRECTOR',
              versionNumber: doc.currentVersion,
              message: comment,
              createdAt: '2026-11-28 10:37',
              type: 'RETURN_REASON'
            }
          ]
        };
      })
    );
  };

  const rejectDocument = (docId: string, reason: string) => {
    if (!reason.trim()) {
      pushToast({
        title: 'Четке кагуу себеби милдеттүү!',
        description: 'Негизделген себепти жазыңыз.',
        variant: 'danger'
      });
      return;
    }
    setDocuments(prev =>
      prev.map(doc => {
        if (doc.id !== docId) return doc;
        appendAudit('DOC_REJECT', doc.docNumber, `REJECTED: ${reason}`);
        pushToast({
          title: `Документ четке кагылды (${doc.docNumber})`,
          description: reason,
          variant: 'danger'
        });
        return {
          ...doc,
          status: 'REJECTED',
          updatedAt: '2026-11-28 10:38',
          comments: [
            ...doc.comments,
            {
              id: `cmt-${Date.now()}`,
              authorName: 'Сулайманкулова Ф. С.',
              authorRole: role,
              versionNumber: doc.currentVersion,
              message: reason,
              createdAt: '2026-11-28 10:38',
              type: 'REJECT_REASON'
            }
          ]
        };
      })
    );
  };

  const uploadNewVersion = (docId: string, fileName: string, changelogNote: string) => {
    setDocuments(prev =>
      prev.map(doc => {
        if (doc.id !== docId) return doc;
        const nextVer = doc.currentVersion + 1;
        const sha = Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
        appendAudit(
          'FILE_UPLOAD',
          doc.docNumber,
          `Жаңы версия v${nextVer} жүктөлдү (${fileName}) → RESUBMITTED`
        );
        pushToast({
          title: `Версия v${nextVer} жүктөлдү жана кайра жөнөтүлдү`,
          description: `${doc.docNumber}: мурунку v1–v${doc.currentVersion} тарыхта өзгөрүүсүз сакталды`,
          variant: 'success'
        });
        return {
          ...doc,
          status: 'RESUBMITTED',
          currentVersion: nextVer,
          isOverdue: false,
          updatedAt: '2026-11-28 10:39',
          versions: [
            ...doc.versions,
            {
              versionNumber: nextVer,
              fileName,
              fileExtension: 'pdf',
              fileSizeMb: 2.1,
              sha256Hash: sha,
              uploadedAt: '2026-11-28 10:39',
              changelogNote: changelogNote || `Завучтун сунуштары боюнча оңдолгон v${nextVer} версиясы`,
              stampedPdfReady: false
            }
          ]
        };
      })
    );
  };

  const archiveDocument = (docId: string) => {
    setDocuments(prev =>
      prev.map(doc => {
        if (doc.id !== docId) return doc;
        appendAudit('DOC_ARCHIVE', doc.docNumber, 'Документ электрондук архивге которулду');
        pushToast({
          title: `Документ архивделди (${doc.docNumber})`,
          variant: 'info'
        });
        return { ...doc, status: 'ARCHIVED', updatedAt: '2026-11-28 10:40' };
      })
    );
  };

  const deleteDraftDocument = (docId: string) => {
    const target = documents.find(d => d.id === docId);
    if (!target || target.status !== 'DRAFT') {
      pushToast({
        title: 'Өчүрүүгө тыюу салынган!',
        description: 'DELETE операциясы бир гана DRAFT (Каралама) статусундагы документтер үчүн уруксат этилет.',
        variant: 'danger'
      });
      return;
    }
    setDocuments(prev => prev.filter(d => d.id !== docId));
    pushToast({
      title: `Каралама өчүрүлдү (${target.docNumber})`,
      variant: 'info'
    });
  };

  const markAllNotificationsRead = () => {
    setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    pushToast({ title: 'Бардык билдирмелер окулду деп белгиленди', variant: 'info' });
  };

  const markNotificationRead = (id: string) => {
    setNotifications(prev => prev.map(n => (n.id === id ? { ...n, isRead: true } : n)));
  };

  const addUser: EduApproveContextValue['addUser'] = u => {
    const newUser: EduUser = {
      ...u,
      id: `usr-${Date.now()}`,
      registeredAt: '2026-11-28',
      lastLoginAt: 'Кире элек (Жаңы)'
    };
    setUsers(prev => [newUser, ...prev]);
    appendAudit('ROLE_CHANGE', newUser.username, `Жаңы колдонуучу кошулду: ${newUser.lastName} ${newUser.firstName} (${newUser.role})`);
    pushToast({
      title: `Колдонуучу кошулду: ${newUser.lastName} ${newUser.firstName}`,
      description: 'Биринчи киргенде убактылуу сырсөздү алмаштыруу талап кылынат',
      variant: 'success'
    });
  };

  const toggleUserActive = (id: string) => {
    setUsers(prev =>
      prev.map(u => {
        if (u.id !== id) return u;
        const nextActive = !u.active;
        appendAudit('ROLE_CHANGE', u.username, nextActive ? 'Аккаунт активдештирилди' : 'Аккаунт блоктолду');
        pushToast({
          title: `${u.lastName} ${u.firstName}: ${nextActive ? 'Активдүү' : 'Блоктолду'}`,
          variant: nextActive ? 'success' : 'warning'
        });
        return { ...u, active: nextActive };
      })
    );
  };

  const createAssignment: EduApproveContextValue['createAssignment'] = a => {
    const newAsg: EduAssignment = {
      ...a,
      id: `asg-${Date.now()}`,
      submittedCount: 0,
      notSubmittedCount: a.totalAssigned,
      lateCount: 0,
      approvedCount: 0,
      returnedCount: 0
    };
    setAssignments(prev => [newAsg, ...prev]);
    pushToast({
      title: 'Жаңы тапшырма түзүлдү жана мугалимдерге билдирме жөнөтүлдү',
      description: newAsg.title,
      variant: 'success'
    });
  };

  const toggleCategoryDirectorRequirement = (catId: string) => {
    setCategories(prev =>
      prev.map(c => (c.id === catId ? { ...c, requiresDirector: !c.requiresDirector } : c))
    );
    appendAudit('SETTINGS_UPDATE', catId, 'Директордун акыркы бекитүү талабы өзгөртүлдү');
    pushToast({
      title: 'Категориянын бекитүү маршруту жаңыртылды',
      variant: 'info'
    });
  };

  return (
    <EduApproveContext.Provider
      value={{
        locale,
        setLocale,
        darkMode,
        setDarkMode,
        sidebarCollapsed,
        setSidebarCollapsed,
        role,
        setRole,
        activePage,
        navigate,
        selectedDocId,
        setSelectedDocId,
        documents,
        users,
        categories,
        assignments,
        notifications,
        auditLogs,
        toasts,
        pushToast,
        dismissToast,
        maxUploadSizeMb,
        setMaxUploadSizeMb,
        createDocument,
        approveDocument,
        returnDocument,
        rejectDocument,
        uploadNewVersion,
        archiveDocument,
        deleteDraftDocument,
        markAllNotificationsRead,
        markNotificationRead,
        addUser,
        toggleUserActive,
        createAssignment,
        toggleCategoryDirectorRequirement
      }}
    >
      <div className={darkMode ? 'dark' : ''}>{children}</div>
    </EduApproveContext.Provider>
  );
};

export function useEduApprove(): EduApproveContextValue {
  const ctx = useContext(EduApproveContext);
  if (!ctx) throw new Error('useEduApprove must be used inside EduApproveProvider');
  return ctx;
}
