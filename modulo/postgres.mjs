// Adaptador para Postgres (Neon, Supabase, RDS, propio…).
// Recibe un Pool de «pg» o de «@neondatabase/serverless», o cualquier objeto con query(texto, parametros).
import { Aviso } from './nucleo.mjs';
const q = n => '"' + n.replace(/"/g, '""') + '"';

const BIT = `CREATE SCHEMA IF NOT EXISTS respaldos;
CREATE TABLE respaldos.bitacora(num bigint PRIMARY KEY, fecha text NOT NULL, usuario text NOT NULL, accion text NOT NULL, resultado text NOT NULL, respaldo text NOT NULL, detalle text NOT NULL, origen text NOT NULL, operacion text NOT NULL, previo text NOT NULL, sello text NOT NULL);
CREATE FUNCTION respaldos.inmutable() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'La bitácora es inmutable: no se modifica, no se borra y no se vacía'; END $f$;
CREATE TRIGGER inmutable_fila BEFORE UPDATE OR DELETE ON respaldos.bitacora FOR EACH ROW EXECUTE FUNCTION respaldos.inmutable();
CREATE TRIGGER inmutable_tabla BEFORE TRUNCATE ON respaldos.bitacora FOR EACH STATEMENT EXECUTE FUNCTION respaldos.inmutable();
ALTER TABLE respaldos.bitacora ENABLE ALWAYS TRIGGER inmutable_fila;
ALTER TABLE respaldos.bitacora ENABLE ALWAYS TRIGGER inmutable_tabla`;
/** SQL de instalación, por si el usuario de la app no puede crear tablas y lo corre quien administra la base. */
export const SQL_BITACORA = BIT + ';';

async function anotar(sql, hacer) {
  await sql(`SELECT pg_advisory_xact_lock(720250101)`); // un renglón a la vez
  const t = (await sql(`SELECT count(*)::int n FROM pg_trigger WHERE tgrelid='respaldos.bitacora'::regclass AND tgname IN ('inmutable_fila','inmutable_tabla') AND tgenabled='A'`))[0].n;
  if (t !== 2) throw new Aviso('La protección de la bitácora está desactivada. No se hace nada hasta restablecerla.');
  const u = (await sql('SELECT * FROM respaldos.bitacora ORDER BY num DESC LIMIT 1'))[0];
  const f = await hacer(u ? { ...u, num: Number(u.num) } : null), c = ['num', 'fecha', 'usuario', 'accion', 'resultado', 'respaldo', 'detalle', 'origen', 'operacion', 'previo', 'sello'];
  await sql(`INSERT INTO respaldos.bitacora(${c.join(',')}) VALUES(${c.map((x, i) => `$${i + 1}::text${x === 'num' ? '::bigint' : ''}`).join(',')})`, c.map(x => String(f[x])));
  return f;
}

export function postgres(pool, { esquemas = ['public'], excluir = [] } = {}) {
  const fuera = new Set([...excluir.map(x => x.includes('.') ? x : 'public.' + x), 'respaldos.bitacora']);
  let lista = false;
  const conexion = async fn => {
    const c = pool.connect ? await pool.connect() : pool, sql = async (t, p) => (await c.query(t, p)).rows; let fallo;
    try { await sql('BEGIN'); const r = await fn(sql); await sql('COMMIT'); return r; }
    catch (e) {
      try { await sql('ROLLBACK'); } catch (x) { fallo = x; }
      if (e.code === '42501') throw new Aviso('El usuario de la base no puede preparar o usar la bitácora. Quien administra la base debe correr SQL_BITACORA y dar permiso de leer y agregar.');
      throw e;
    } finally { if (pool.connect) c.release(fallo); }
  };
  const preparar = async () => {
    if (lista) return;
    await conexion(async sql => {
      await sql('SELECT pg_advisory_xact_lock(720250101)');
      if (!(await sql(`SELECT to_regclass('respaldos.bitacora')::text t`))[0].t) for (const x of BIT.split(/;\n/)) await sql(x);
    });
    lista = true;
  };
  return {
    async anotar(hacer) { await preparar(); return conexion(sql => anotar(sql, hacer)); },
    async leerBitacora() { await preparar(); return conexion(async sql => (await sql('SELECT * FROM respaldos.bitacora')).map(x => ({ ...x, num: Number(x.num) }))); },
    async transaccion({ escribe, deshacer = false }, fn) {
      const c = pool.connect ? await pool.connect() : pool, sql = async (t, p) => (await c.query(t, p)).rows;
      let fallo = null;
      try {
        await sql(escribe ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        // texto exacto, igual en cualquier servidor. row_security=off: si una regla ocultaría renglones, falla en vez de respaldar a medias
        await sql(`SELECT set_config('timezone','UTC',true),set_config('datestyle','ISO, YMD',true),set_config('intervalstyle','postgres',true),set_config('extra_float_digits','1',true),set_config('row_security','off',true),set_config('lock_timeout','5000',true)`);
        const mapa = await estructura(sql, esquemas, fuera);
        if (escribe) { exige(mapa); if (mapa.tablas.length) await sql(`LOCK TABLE ${mapa.tablas.map(t => 'ONLY ' + t.sql).join(',')} IN SHARE ROW EXCLUSIVE MODE`); await sql('SET CONSTRAINTS ALL DEFERRED'); }
        const r = await fn({ leer: () => leer(sql, mapa), escribir: s => escribir(sql, mapa, s), anotar: h => anotar(sql, h) });
        // las reglas diferidas se revisan aquí, también en la prueba que se deshace
        if (escribe) await sql('SET CONSTRAINTS ALL IMMEDIATE');
        if (deshacer) await sql('ROLLBACK');
        else try { await sql('COMMIT'); } catch (e) { fallo = e; throw new Aviso('Se perdió la conexión al confirmar. Revisa la base antes de intentar otra vez.'); }
        return r;
      } catch (e) {
        try { await sql('ROLLBACK'); } catch (x) { fallo = x; }
        if (e instanceof Aviso) throw e;
        if (e.code === '55P03') throw new Aviso('La base está ocupada. No se cambió nada; intenta en un momento.');
        if (e.code === '42501') throw new Aviso('El usuario de la base no tiene permiso para ver o cambiar todas las tablas (o una regla RLS oculta renglones). No se hizo nada.');
        if (/^23/.test(e.code || '')) throw new Aviso('Una regla de la base no permite dejar los datos como en el respaldo. No se cambió nada.');
        if (e.code === 'P0001') throw new Aviso(`Un disparador de la base lo impidió: «${e.message}». No se cambió nada. Si esa tabla es inmutable, ponla en «excluir».`);
        throw e;
      } finally { if (pool.connect) c.release(fallo || undefined); }
    },
  };
}

async function estructura(sql, esquemas, fuera) {
  const antes = (await sql(`SELECT current_setting('search_path') p`))[0].p;
  await sql(`SELECT set_config('search_path','pg_catalog',true)`); // así los tipos salen con su esquema completo
  const cols = await sql(`SELECT c.oid::text oid, n.nspname esq, c.relname tab, a.attname col, format_type(a.atttypid,a.atttypmod) tipo, a.attnotnull nn, a.attgenerated::text gen
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    WHERE c.relkind='r' AND c.relpersistence<>'t' AND n.nspname IN (SELECT json_array_elements_text($1::text::json))
      AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')
    ORDER BY n.nspname,c.relname,a.attname COLLATE "C"`, [JSON.stringify(esquemas)]);
  const fks = await sql(`SELECT conrelid::text hija, confrelid::text madre, conrelid::regclass::text nh, confrelid::regclass::text nm, condeferrable dif, n.nspname||'.'||c.relname completo FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE contype='f'`);
  const seqs = await sql(`SELECT schemaname esq, sequencename nom, last_value::text val FROM pg_sequences WHERE schemaname IN (SELECT json_array_elements_text($1::text::json)) ORDER BY 1,2`, [JSON.stringify(esquemas)]);
  await sql(`SELECT set_config('search_path',$1,true)`, [antes]);
  const m = new Map();
  for (const x of cols) {
    const n = x.esq + '.' + x.tab; if (fuera.has(n)) continue;
    if (!m.has(x.oid)) m.set(x.oid, { oid: x.oid, n, sql: q(x.esq) + '.' + q(x.tab), cols: [] });
    if (!x.gen) m.get(x.oid).cols.push({ n: x.col, tipo: x.tipo, nn: x.nn });
  }
  const pend = new Map(m), orden = [], avisos = [];
  const dentro = fks.filter(f => m.has(f.hija) && m.has(f.madre) && f.hija !== f.madre);
  while (pend.size) { // primero las madres, después las hijas
    const libres = [...pend.values()].filter(t => !dentro.some(f => f.hija === t.oid && pend.has(f.madre) && !f.dif));
    if (!libres.length) { avisos.push(`Estas tablas se referencian en círculo y no se podrán restaurar: ${[...pend.values()].map(t => t.n).join(', ')}.`); orden.push(...pend.values()); break; }
    for (const t of libres) { orden.push(t); pend.delete(t.oid); }
  }
  for (const f of fks.filter(f => !m.has(f.hija) && m.has(f.madre))) avisos.push(`La tabla ${f.completo} está fuera del respaldo pero depende de ${f.nm}: no se podrá restaurar sin incluirla.`);
  return { tablas: orden, avisos, seqs, esquema: JSON.stringify([...m.values()].map(t => [t.n, t.cols.map(c => [c.n, c.tipo, c.nn])]).sort((a, b) => a[0] < b[0] ? -1 : 1)) };
}
function exige(mapa) { if (mapa.avisos.length) throw new Aviso(mapa.avisos.join(' ') + ' No se cambió nada.'); }

async function leer(sql, mapa) {
  const tablas = {};
  for (const t of mapa.tablas) {
    const r = await sql(`SELECT ${t.cols.length ? `json_build_array(${t.cols.length > 90 ? '' : t.cols.map(c => q(c.n) + '::text').join(',')})::text f` : `'[]' f`} FROM ONLY ${t.sql}`.replace('json_build_array()', `to_json(ARRAY[${t.cols.map(c => q(c.n) + '::text').join(',')}])`));
    tablas[t.n] = { cols: t.cols.map(c => c.n), filas: r.map(x => JSON.parse(x.f)) };
  }
  return { v: 1, motor: 'postgres', esquema: mapa.esquema, tablas, secuencias: mapa.seqs, avisos: mapa.avisos };
}
async function escribir(sql, mapa, s) {
  for (const t of [...mapa.tablas].reverse()) await sql(`DELETE FROM ONLY ${t.sql}`);
  for (const t of mapa.tablas) {
    const d = s.tablas[t.n]; if (!d || !d.filas.length) continue;
    const de = t.cols.map(c => `(f->>${d.cols.indexOf(c.n)})::${c.tipo}`);
    await sql(t.cols.length ? `INSERT INTO ${t.sql}(${t.cols.map(c => q(c.n)).join(',')}) OVERRIDING SYSTEM VALUE SELECT ${de.join(',')} FROM json_array_elements($1::text::json) f` : `INSERT INTO ${t.sql} SELECT FROM json_array_elements($1::text::json) f`, [JSON.stringify(d.filas)]);
  }
  // los contadores solo suben: así nunca se repite un número ya usado
  for (const x of s.secuencias || []) if (x.val !== null) {
    const hoy = mapa.seqs.find(y => y.esq === x.esq && y.nom === x.nom);
    if (hoy && (hoy.val === null || BigInt(hoy.val) < BigInt(x.val))) await sql(`SELECT setval($1::text::regclass,$2::text::bigint,true)`, [q(x.esq) + '.' + q(x.nom), x.val]);
  }
}
