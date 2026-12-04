// Antigravity Wrapped: read-only loader for conversation_summaries.db and annotations/*.pbtxt.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const IGNORED_BASENAMES = new Set([
  '', '.', '..', 'users', 'home', '.gemini', '.agents', '.agent', 'antigravity',
  'appdata', 'local', 'roaming', 'temp', 'tmp', 'downloads', 'desktop', 'documents',
  'system32', 'windows', 'program files', 'program files (x86)',
]);

/**
 * Converts a file:// URI into a clean local path (handling Windows drive letters and % encodings).
 */
export function decodeFileUri(uri) {
  if (!uri || typeof uri !== 'string') return null;
  let s = uri.trim();
  if (s.startsWith('file://')) s = s.slice(7);
  try { s = decodeURIComponent(s); } catch {}
  s = s.replace(/^\/([A-Za-z]:)/, '$1').replace(/\\/g, '/').replace(/\/+$/, '');
  return s || null;
}

/**
 * Extracts a clean project folder basename from a local path, ignoring system/home roots.
 */
export function projectFromPath(p) {
  if (!p || typeof p !== 'string') return null;
  const clean = p.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!clean) return null;
  const home = os.homedir().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (clean.toLowerCase() === home) return null;
  const base = path.posix.basename(clean).replace(/[-_][0-9a-f]{6,}$/i, '');
  if (!base || IGNORED_BASENAMES.has(base.toLowerCase()) || /^[A-Za-z]:$/.test(base)) return null;
  return base;
}

function unescapePbtxtString(s) {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

async function queryDb(dbPath) {
  const qSummaries = 'SELECT conversation_id, title, workspace_uris, parent_conversation_id, nesting_depth, step_count, last_modified_time FROM conversation_summaries';
  const qParents = 'SELECT conversation_id, parent_id FROM conversation_parents';

  // Strategy 1: built-in node:sqlite (Node 22.5+)
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath, { open: true, readOnly: true });
    try {
      const summaries = db.prepare(qSummaries).all();
      let parents = [];
      try { parents = db.prepare(qParents).all(); } catch {}
      return { summaries, parents };
    } finally {
      db.close();
    }
  } catch {}

  // Strategy 2: sqlite3 CLI
  try {
    const sOut = execFileSync('sqlite3', ['-readonly', '-json', dbPath, qSummaries], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    let pOut = '[]';
    try { pOut = execFileSync('sqlite3', ['-readonly', '-json', dbPath, qParents], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch {}
    return {
      summaries: JSON.parse(sOut || '[]'),
      parents: JSON.parse(pOut || '[]'),
    };
  } catch {}

  // Strategy 3: Python sqlite3 stdlib (cross-platform fallback for Node 18-21)
  const pyCode = [
    'import sqlite3, json, sys, urllib.request',
    'uri = "file:" + urllib.request.pathname2url(sys.argv[1]) + "?mode=ro"',
    'conn = sqlite3.connect(uri, uri=True)',
    'conn.row_factory = sqlite3.Row',
    'cur = conn.cursor()',
    'summaries = [dict(r) for r in cur.execute(sys.argv[2]).fetchall()]',
    'parents = []',
    'try: parents = [dict(r) for r in cur.execute(sys.argv[3]).fetchall()]',
    'except Exception: pass',
    'print(json.dumps({"summaries": summaries, "parents": parents}))',
  ].join('\n');
  for (const py of ['python3', 'python']) {
    try {
      const out = execFileSync(py, ['-c', pyCode, dbPath, qSummaries, qParents], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const parsed = JSON.parse(out || '{}');
      if (Array.isArray(parsed.summaries)) return parsed;
    } catch {}
  }

  return { summaries: [], parents: [] };
}

/**
 * Loads per-conversation metadata (title, workspace project, parent/subagent status)
 * from conversation_summaries.db and annotations/*.pbtxt. Never modifies any Antigravity files.
 */
export async function loadMetadata(agDir) {
  const metaById = {};
  const ensure = id => (metaById[id] ||= {
    title: null,
    workspacePath: null,
    projectName: null,
    isSubagent: false,
    parentId: null,
    planExecute: false,
  });

  const dbPath = path.join(agDir, 'conversation_summaries.db');
  if (fs.existsSync(dbPath)) {
    const { summaries, parents } = await queryDb(dbPath);
    for (const r of summaries) {
      const m = ensure(r.conversation_id);
      if (r.title) m.title = String(r.title).trim();
      if (r.parent_conversation_id) {
        m.parentId = r.parent_conversation_id;
        m.isSubagent = true;
      }
      if (Number(r.nesting_depth) > 0) m.isSubagent = true;
      if (r.workspace_uris) {
        let uris = [];
        try { uris = JSON.parse(r.workspace_uris); } catch {}
        if (Array.isArray(uris) && uris.length) {
          const decoded = decodeFileUri(uris[0]);
          if (decoded) {
            m.workspacePath = decoded;
            m.projectName = projectFromPath(decoded);
          }
        }
      }
    }
    for (const p of parents) {
      const m = ensure(p.conversation_id);
      if (p.parent_id) {
        m.parentId ||= p.parent_id;
        m.isSubagent = true;
      }
    }
  }

  const annDir = path.join(agDir, 'annotations');
  if (fs.existsSync(annDir)) {
    let files;
    try { files = fs.readdirSync(annDir); } catch { files = []; }
    for (const f of files) {
      if (!f.endsWith('.pbtxt')) continue;
      const id = f.slice(0, -6);
      let txt;
      try { txt = fs.readFileSync(path.join(annDir, f), 'utf8'); } catch { continue; }
      const m = ensure(id);
      const tm = txt.match(/title:"((?:\\.|[^"\\])*)"/);
      if (tm && !m.title) m.title = unescapePbtxtString(tm[1]).trim();
      if (/plan_execute\s*:\s*true/.test(txt)) m.planExecute = true;
    }
  }

  return metaById;
}
