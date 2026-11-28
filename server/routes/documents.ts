import { Router } from 'express';
import multer from 'multer';
import { requireAuth, PRIVILEGED_ADMIN_ROLES, STAFF_ADMIN_ROLES, type AuthenticatedRequest } from '../auth.js';
import { getDb } from '../db.js';

export function documentsRouter() {
  const router = Router();
  const upload = multer({ limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1, fieldSize: 1024 } }).single('file');
  router.use(requireAuth, (req: AuthenticatedRequest, res, next) => {
    const user = getDb().prepare('SELECT role, active, username FROM users WHERE id=?').get(req.user!.userId) as
      { role: string; active: number; username: string } | undefined;
    if (!user?.active || user.username !== req.user!.username || (user.role !== 'teacher' && !STAFF_ADMIN_ROLES.has(user.role))) {
      res.sendStatus(403);
      return;
    }
    res.locals.reviewer = PRIVILEGED_ADMIN_ROLES.has(user.role);
    res.locals.owner = req.user!.userId;
    next();
  });

  router.get('/', (_req, res) => {
    const rows = getDb().prepare(`SELECT d.id, d.title, d.owner_id, COALESCE(t.full_name,u.username) AS author,
      v.version, v.filename, v.submitted_at, v.approved_at, a.username AS approver
      FROM documents d JOIN document_versions v ON v.document_id=d.id
      JOIN users u ON u.id=d.owner_id LEFT JOIN teachers t ON t.id=u.teacher_id
      LEFT JOIN users a ON a.id=v.approved_by WHERE d.owner_id=? OR ?=1 ORDER BY d.id DESC,v.version DESC`)
      .all(res.locals.owner, Number(res.locals.reviewer));
    res.json({ rows, reviewer: res.locals.reviewer, userId: res.locals.owner });
  });

  router.post(['/', '/:id/versions'], (req, res, next) => {
    upload(req, res, err => err ? res.status(400).json({ error: 'Bitta fayl tanlang (maksimal 5 MB).' }) : next());
  }, (req, res) => {
    const file = req.file;
    const title = String(req.body?.title || '').trim();
    if (!file?.size || (!req.params.id && (!title || title.length > 200))) {
      res.status(400).json({ error: 'Fayl va hujjat nomi talab qilinadi (200 belgigacha).' });
      return;
    }
    const db = getDb();
    const owner = res.locals.owner;
    const id = db.transaction(() => {
      let id = Number(req.params.id);
      if (req.params.id) {
        if (!db.prepare('SELECT id FROM documents WHERE id=? AND owner_id=?').get(id, owner)) return null;
      } else {
        id = Number(db.prepare('INSERT INTO documents (owner_id,title) VALUES (?,?)').run(owner,title).lastInsertRowid);
      }
      db.prepare(`INSERT INTO document_versions (document_id,version,filename,content)
        SELECT ?,COALESCE(MAX(version),0)+1,?,? FROM document_versions WHERE document_id=?`)
        .run(id,file.originalname,file.buffer,id);
      return id;
    })();
    if (id === null) res.sendStatus(404);
    else res.status(201).json({ id });
  });

  router.get('/:id/:version/file', (req,res) => {
    const file = getDb().prepare(`SELECT filename,content FROM document_versions v JOIN documents d ON d.id=v.document_id
      WHERE d.id=? AND v.version=? AND (d.owner_id=? OR ?=1)`)
      .get(req.params.id,req.params.version,res.locals.owner,Number(res.locals.reviewer)) as { filename:string; content:Uint8Array } | undefined;
    if (!file) { res.sendStatus(404); return; }
    res.set('Cache-Control','private, no-store').attachment(file.filename).type('application/octet-stream').send(Buffer.from(file.content));
  });

  router.post('/:id/:version/approve', (req,res) => {
    if (!res.locals.reviewer) { res.sendStatus(403); return; }
    const result = getDb().prepare(`UPDATE document_versions SET approved_by=?,approved_at=CURRENT_TIMESTAMP
      WHERE document_id=? AND version=? AND approved_at IS NULL
      AND version=(SELECT MAX(version) FROM document_versions WHERE document_id=?)
      AND document_id IN (SELECT id FROM documents WHERE owner_id<>?)`)
      .run(res.locals.owner,req.params.id,req.params.version,req.params.id,res.locals.owner);
    if (!result.changes) { res.status(409).json({ error: 'Bu versiyani tasdiqlash mumkin emas.' }); return; }
    res.json({ ok:true });
  });
  return router;
}
