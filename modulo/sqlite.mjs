// Adaptador para SQLite. abrir() devuelve una conexión nueva de node:sqlite o better-sqlite3.
import { Aviso } from './nucleo.mjs';
const q = n => '"' + n.replace(/"/g, '""') + '"';
// solo se aceptan valores con la forma exacta que produce quote() de SQLite
const VALOR = /^(NULL|-?\d+(\.\d+)?(e[+-]?\d+)?|-?9\.0e\+999|X'([0-9A-F]{2})*'|'([^'\0]|'')*')$/i;

const T = 'respaldos_bitacora', COLS = ['num', 'fecha', 'usuario', 'accion', 'resultado', 'respaldo', 'detalle', 'origen', 'operacion', 'previo', 'sello'];
const NO = "BEGIN SELECT RAISE(ABORT,'La bitácora es inmutable'); END";
const GUARDAS = { modificar: `BEFORE UPDATE ON ${T} ${NO}`, borrar: `BEFORE DELETE ON ${T} ${NO}`, reemplazar: `BEFORE INSERT ON ${T} WHEN EXISTS(SELECT 1 FROM ${T} WHERE num=NEW.num) ${NO}` };
function preparar(d) {
  if (d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(T)) return;
  d.exec(`CREATE TABLE ${T}(${COLS.map(c => c === 'num' ? 'num INTEGER PRIMARY KEY' : c + ' TEXT NOT NULL').join(',')})`);
  for (const [n, g] of Object.entries(GUARDAS)) d.exec(`CREATE TRIGGER ${T}_${n} ${g}`);
}
async function anotar(d, hacer) {
  preparar(d);
  for (const [n, g] of Object.entries(GUARDAS)) if (d.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?").get(`${T}_${n}`)?.sql !== `CREATE TRIGGER ${T}_${n} ${g}`) throw new Aviso('La protección de la bitácora está desactivada. No se hace nada hasta restablecerla.');
  const f = await hacer(d.prepare(`SELECT * FROM ${T} ORDER BY num DESC LIMIT 1`).get() || null);
  d.prepare(`INSERT INTO ${T} VALUES(${COLS.map(() => '?').join(',')})`).run(...COLS.map(c => f[c])); return f;
}

/** bitacora: opcional, conexión a otra base para guardarla aparte. */
export function sqlite(abrir, { excluir = [], bitacora } = {}) {
  let cola = Promise.resolve();
  const correr = async ({ escribe, deshacer = false }, fn) => {
    const d = abrir();
    try {
      d.exec('PRAGMA busy_timeout=4000'); d.exec('PRAGMA foreign_keys=ON');
      d.exec(escribe ? 'BEGIN IMMEDIATE' : 'BEGIN');
      const mapa = estructura(d, new Set([...excluir, T]));
      if (escribe) { if (mapa.avisos.length) throw new Aviso(mapa.avisos.join(' ') + ' No se cambió nada.'); d.exec('PRAGMA defer_foreign_keys=ON'); }
      const r = await fn({ leer: async () => leer(d, mapa), escribir: async s => escribir(d, mapa, s), anotar: h => bitacora ? aparte(h) : anotar(d, h) });
      if (escribe && d.prepare('PRAGMA foreign_key_check').all().length) throw new Aviso('Las relaciones entre tablas no quedarían completas. No se cambió nada.');
      d.exec(deshacer || !escribe ? 'ROLLBACK' : 'COMMIT');
      return r;
    } catch (e) {
      try { d.exec('ROLLBACK'); } catch {}
      if (e instanceof Aviso) throw e;
      if (/locked|busy/i.test(e.message)) throw new Aviso('La base está ocupada. No se cambió nada; intenta en un momento.');
      if (/constraint/i.test(e.message) || (e.errcode & 255) === 19 || /^SQLITE_CONSTRAINT/.test(e.code || '')) throw new Aviso('Una regla o un disparador de la base no permite dejar los datos como en el respaldo. No se cambió nada.');
      throw e;
    } finally { d.close(); }
  };
  const aparte = async (hacer, abre = bitacora) => {
    const d = abre();
    try { d.exec('PRAGMA busy_timeout=4000'); d.exec('BEGIN IMMEDIATE'); const f = await anotar(d, hacer); d.exec('COMMIT'); return f; }
    catch (e) { try { d.exec('ROLLBACK'); } catch {} if (/locked|busy/i.test(e.message)) throw new Aviso('La base está ocupada. No se cambió nada; intenta en un momento.'); throw e; }
    finally { d.close(); }
  };
  const turno = f => { const p = cola.then(f); cola = p.catch(() => {}); return p; };
  return {
    transaccion: (o, fn) => turno(() => correr(o, fn)),
    anotar: h => turno(() => aparte(h, bitacora || abrir)),
    leerBitacora: () => turno(async () => { const d = (bitacora || abrir)(); try { return d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(T) ? d.prepare(`SELECT * FROM ${T}`).all() : []; } finally { d.close(); } }),
  };
}
function estructura(d, fuera) {
  const l = d.prepare("SELECT name, type FROM pragma_table_list WHERE schema='main' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND type IN ('table','virtual','shadow') ORDER BY name").all();
  const avisos = [], tablas = [], dentro = new Set(l.filter(x => x.type === 'table' && !fuera.has(x.name)).map(x => x.name));
  for (const x of l) {
    if (x.type !== 'table') { if (x.type === 'virtual' && !fuera.has(x.name)) avisos.push(`La tabla virtual ${x.name} no se respalda: ponla en «excluir» y reconstrúyela.`); continue; }
    if (!dentro.has(x.name)) {
      for (const f of d.prepare('SELECT DISTINCT "table" t FROM pragma_foreign_key_list(?)').all(x.name)) if (dentro.has(f.t)) avisos.push(`La tabla ${x.name} está fuera del respaldo pero depende de ${f.t}.`);
      continue;
    }
    tablas.push({ n: x.name, cols: d.prepare('SELECT name n, type tipo, "notnull" nn FROM pragma_table_xinfo(?) WHERE hidden=0 ORDER BY name').all(x.name).map(c => ({ n: c.n, tipo: c.tipo, nn: Number(c.nn) })) });
  }
  return { tablas, avisos, esquema: JSON.stringify(tablas) };
}
function leer(d, mapa) {
  const tablas = {};
  for (const t of mapa.tablas) tablas[t.n] = { cols: t.cols.map(c => c.n), filas: d.prepare(`SELECT ${t.cols.map((c, i) => `quote(${q(c.n)}) c${i}`).join(',')} FROM ${q(t.n)}`).all().map(f => t.cols.map((c, i) => f['c' + i])) };
  return { v: 1, motor: 'sqlite', esquema: mapa.esquema, tablas, avisos: mapa.avisos };
}
function escribir(d, mapa, s) {
  for (const t of mapa.tablas) d.exec(`DELETE FROM ${q(t.n)}`);
  for (const t of mapa.tablas) {
    const x = s.tablas[t.n]; if (!x) continue;
    const pos = t.cols.map(c => x.cols.indexOf(c.n));
    for (const f of x.filas) {
      if (!f.every(v => typeof v === 'string' && VALOR.test(v))) throw new Aviso('El respaldo trae un valor que no se reconoce. No se cambió nada.');
      d.exec(`INSERT INTO ${q(t.n)}(${t.cols.map(c => q(c.n)).join(',')}) VALUES(${pos.map(i => f[i]).join(',')})`);
    }
  }
}
