// Adaptador para SQLite. abrir() devuelve una conexión nueva de node:sqlite o better-sqlite3.
import { Aviso } from './nucleo.mjs';
const q = n => '"' + n.replace(/"/g, '""') + '"';
// solo se aceptan valores con la forma exacta que produce quote() de SQLite
const VALOR = /^(NULL|-?\d+(\.\d+)?(e[+-]?\d+)?|-?9\.0e\+999|X'([0-9A-F]{2})*'|'([^'\0]|'')*')$/i;

export function sqlite(abrir, { excluir = [] } = {}) {
  let cola = Promise.resolve();
  const correr = async ({ escribe, deshacer = false }, fn) => {
    const d = abrir();
    try {
      d.exec('PRAGMA busy_timeout=4000'); d.exec('PRAGMA foreign_keys=ON');
      d.exec(escribe ? 'BEGIN IMMEDIATE' : 'BEGIN');
      const mapa = estructura(d, new Set(excluir));
      if (escribe) { if (mapa.avisos.length) throw new Aviso(mapa.avisos.join(' ') + ' No se cambió nada.'); d.exec('PRAGMA defer_foreign_keys=ON'); }
      const r = await fn({ leer: async () => leer(d, mapa), escribir: async s => escribir(d, mapa, s) });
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
  return { transaccion: (o, fn) => { const p = cola.then(() => correr(o, fn)); cola = p.catch(() => {}); return p; } };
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
