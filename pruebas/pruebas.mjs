// node --no-warnings pruebas/pruebas.mjs   (bases desechables; nada real)
// Para probar también Postgres: PGLITE=<ruta a @electric-sql/pglite/dist/index.js>
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url'; import crypto from 'node:crypto';
import { crearRespaldos, crearRutas } from '../modulo/nucleo.mjs'; import { carpeta } from '../modulo/almacen-carpeta.mjs'; import { github } from '../modulo/almacen-github.mjs';
import { sqlite } from '../modulo/sqlite.mjs'; import { postgres } from '../modulo/postgres.mjs';
let n = 0, mal = 0; const ok = (t, c, d = '') => { n++; if (!c) mal++; console.log(c ? '  bien' : '  MAL ', t, c ? '' : d); };
const falla = async f => { try { await f(); return ''; } catch (e) { return e.message; } };
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'resp-')), clave = crypto.randomBytes(32).toString('hex'), otra = crypto.randomBytes(32).toString('hex');

// ---- GitHub simulado en memoria
function ghFalso() {
  const A = new Map(), g = { A, privado: true, commits: [], choque: 0, ua: new Set() };
  g.pedir = async (u, o = {}) => {
    g.ua.add(o.headers['user-agent']); const p = new URL(u).pathname, r = (s, b) => new Response(typeof b === 'object' && !(b instanceof Uint8Array) ? JSON.stringify(b) : b, { status: s });
    if (/repos\/a\/b$/.test(p)) return r(200, { private: g.privado });
    const b = /git\/blobs\/(.+)$/.exec(p); if (b) return r(200, [...A.values()].find(x => x.sha === b[1]).d);
    const f = /contents\/(.+)$/.exec(p)[1];
    if (o.method === 'PUT') { const c = JSON.parse(o.body); if (g.choque && f === 'historial.json') { g.choque--; return r(409, {}); } const v = A.get(f); if (v && v.sha !== c.sha) return r(409, {}); const d = new Uint8Array(Buffer.from(c.content, 'base64')); A.set(f, { d, sha: crypto.createHash('sha1').update(d).update(f).digest('hex') }); g.commits.push(c.message); return r(201, {}); }
    return A.has(f) ? r(200, { sha: A.get(f).sha }) : r(404, {});
  }; return g;
}
// ---- recorrido común a cualquier base
async function recorrido(nombre, base, ej, cuenta, T1, T2) {
  console.log(nombre); const almacen = carpeta(path.join(T, nombre)), R = crearRespaldos({ base, almacen, clave });
  const a = await R.crear('primero', 'Ana'); ok('respalda todas las tablas', a.tablas[T1] === 2 && a.tablas[T2] === 1, JSON.stringify(a));
  const antes = await base.transaccion({ escribe: false }, t => t.leer());
  await ej(`DELETE FROM citas`); await ej(`DELETE FROM exp WHERE id=2`); await ej(`INSERT INTO exp(id,nota) VALUES(9,'nueva')`);
  const v = await R.revisar(a.id); ok('anticipa lo que vuelve y lo que se quita', v.efecto[T1].mas === 1 && v.efecto[T1].menos === 1 && v.efecto[T2].mas === 1 && !v.igual, JSON.stringify(v));
  ok('sin la palabra no restaura', /RESTAURAR/.test(await falla(() => R.restaurar(a.id, 'si'))));
  await R.probar(a.id); ok('probar restaura y deshace', await cuenta('citas') === 0 && (await R.lista()).length === 1);
  const r = await R.restaurar(a.id, 'RESTAURAR', 'Ana'); const desp = await base.transaccion({ escribe: false }, t => t.leer());
  ok('restaura idéntico (acentos, fechas, números, binarios, nulos)', JSON.stringify(Object.values(antes.tablas).map(t => t.filas.map(f => JSON.stringify(f)).sort())) === JSON.stringify(Object.values(desp.tablas).map(t => t.filas.map(f => JSON.stringify(f)).sort())), JSON.stringify(desp));
  const l = await R.lista(); ok('copia automática previa y encadenada', l[0].tipo === 'seguridad' && l[0].padre === a.id && l[0].num === r.seguridad && l[0].tablas[T2] === 0);
  ok('reconoce que ya está igual', (await R.revisar(a.id)).igual);
  await R.restaurar(l[0].id, 'RESTAURAR'); ok('se puede deshacer la restauración', await cuenta('citas') === 0);
  const dos = await Promise.all([R.crear('x'), R.crear('y')]); ok('dos respaldos a la vez no se pisan', dos[0].num !== dos[1].num && (await R.lista()).length === 5);
  const f = path.join(T, nombre, 'respaldos', a.id + '.resp'), crudo = fs.readFileSync(f);
  ok('guardado cifrado', !crudo.includes('ñandú') && !crudo.includes('uno'));
  ok('con otra clave no abre', /otra clave/.test(await falla(() => crearRespaldos({ base, almacen, clave: otra }).restaurar(a.id, 'RESTAURAR'))));
  crudo[40] ^= 1; fs.writeFileSync(f, crudo); ok('rechaza un respaldo modificado', /dañado/.test(await falla(() => R.restaurar(a.id, 'RESTAURAR')))); crudo[40] ^= 1; fs.writeFileSync(f, crudo);
  fs.copyFileSync(f, path.join(T, nombre, 'respaldos', l[0].id + '.resp')); ok('rechaza un respaldo cambiado por otro', /dañado/.test(await falla(() => R.restaurar(l[0].id, 'RESTAURAR'))));
  ok('rechaza rutas ajenas', /no válido/.test(await falla(() => R.restaurar('../../x', 'RESTAURAR'))));
  await ej('ALTER TABLE exp ADD COLUMN extra TEXT'); ok('si cambió la estructura, no toca nada', /estructura/.test(await falla(() => R.restaurar(a.id, 'RESTAURAR'))) && await cuenta('citas') === 0);
  return R;
}
try {
  // ---- SQLite
  const { DatabaseSync } = await import('node:sqlite'); const A = path.join(T, 'a.db'), db = new DatabaseSync(A);
  db.exec(`CREATE TABLE exp(id INTEGER PRIMARY KEY,nota TEXT); CREATE TABLE citas(id INTEGER PRIMARY KEY, e INTEGER REFERENCES exp(id) ON DELETE CASCADE, b BLOB, r REAL, n TEXT, g TEXT GENERATED ALWAYS AS (n||'!'));INSERT INTO exp VALUES(1,'uno'),(2,'ñandú''s; DROP TABLE exp;--');INSERT INTO citas(id,e,b,r) VALUES(9007199254740993,2,x'00ff',0.1)`);
  const bs = sqlite(() => new DatabaseSync(A)), c = async t => db.prepare(`SELECT count(*) c FROM ${t}`).get().c;
  const R = await recorrido('sqlite', bs, async s => db.exec(s), c, 'exp', 'citas');
  db.exec("BEGIN IMMEDIATE; INSERT INTO exp(id,nota) VALUES(50,'z')"); const s1 = (await R.lista())[0]; const m = await falla(() => R.restaurar(s1.id, 'RESTAURAR')); db.exec('ROLLBACK'); ok('base ocupada: avisa', /ocupada/.test(m), m);
  const x = await R.crear('con extra'); db.exec("CREATE TRIGGER t BEFORE DELETE ON exp BEGIN SELECT RAISE(ABORT,'inmutable'); END"); const k = await c('exp'); ok('disparador que lo impide: no queda a medias', /disparador/.test(await falla(() => R.restaurar(x.id, 'RESTAURAR'))) && await c('exp') === k);
  const ex = crearRespaldos({ base: sqlite(() => new DatabaseSync(A), { excluir: ['citas'] }), almacen: carpeta(path.join(T, 'ex')), clave }), e1 = await ex.crear('sin citas');
  ok('avisa si lo excluido depende de lo respaldado', e1.avisos.length === 1 && /fuera/.test(await falla(() => ex.restaurar(e1.id, 'RESTAURAR'))));

  // ---- GitHub
  console.log('github'); db.exec('DROP TRIGGER t'); const g = ghFalso(), G = crearRespaldos({ base: bs, almacen: github({ repo: 'a/b', token: 'x', pedir: g.pedir }), clave });
  g.choque = 1; const g1 = await G.crear('en github'); ok('cada respaldo es un commit y reintenta si hay choque', g.commits.includes('#1 en github') && g1.num === 1, g.commits.join());
  db.exec('DELETE FROM exp'); await G.restaurar(g1.id, 'RESTAURAR'); ok('restaura desde GitHub', await c('exp') === k);
  g.privado = false; const nA = g.A.size; ok('si el repositorio es público, se niega', /público/.test(await falla(() => G.crear('z'))) && g.A.size === nA);
  ok('no manda correos en el User-Agent', [...g.ua].join() === 'modulo-respaldos');

  // ---- rutas
  console.log('rutas'); let quien = null; const h = crearRutas({ respaldos: R, autorizar: async () => quien }), p = (r, o = {}) => h(new Request('https://mi.app/api/respaldos/' + r, o)), post = (r, b, hh = {}) => p(r, { method: 'POST', headers: { 'content-type': 'application/json', host: 'mi.app', ...hh }, body: JSON.stringify(b) });
  ok('sin administrar: 403', (await p('lista')).status === 403 && (await post('crear', {})).status === 403); quien = 'Ana';
  ok('administrando: lista', (await p('lista')).status === 200); ok('crea con el nombre de quien lo hizo', (await (await post('crear', { mensaje: 'hola' })).json()).usuario === 'Ana');
  ok('otra página no puede ordenar', (await post('crear', {}, { origin: 'https://malo.com' })).status === 403 && (await post('crear', {}, { 'sec-fetch-site': 'cross-site' })).status === 403);
  ok('formulario simple no puede ordenar', (await post('restaurar', {}, { 'content-type': 'text/plain' })).status === 403);
  ok('restaurar exige la palabra en el servidor', (await post('restaurar', { id: s1.id })).status === 409); ok('GET no restaura', (await p('restaurar')).status === 404);
  ok('error interno no revela detalles', !/secreto/.test(await (await crearRutas({ respaldos: { lista() { throw Error('secreto'); } }, autorizar: () => 'a' })(new Request('https://x/lista'))).text()));
  ok('autorizar es obligatorio', /autorizar/.test(await falla(async () => crearRutas({ respaldos: R })))); ok('clave débil se rechaza', /64/.test(await falla(() => crearRespaldos({ base: bs, almacen: carpeta(path.join(T, 'q')), clave: '123' }).crear('x'))));
  ok('tope de tamaño', /MB/.test(await falla(() => crearRespaldos({ base: bs, almacen: carpeta(path.join(T, 'q')), clave, maxMB: 0 }).crear('x')))); db.close();

  // ---- Postgres real (PGlite)
  if (process.env.PGLITE) {
    const { PGlite } = await import(pathToFileURL(process.env.PGLITE).href); const pg = new PGlite(); await pg.waitReady; console.log((await pg.query('select version() v')).rows[0].v.slice(0, 20));
    await pg.exec(`CREATE TYPE estado AS ENUM('Alta','Baja'); CREATE DOMAIN corto AS varchar(20) CHECK(length(value)<15);
      CREATE TABLE "exp"(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, nota text, e estado DEFAULT 'Alta', padre int REFERENCES "exp"(id));
      ALTER TABLE exp ALTER id DROP IDENTITY; ALTER TABLE exp ALTER id ADD GENERATED BY DEFAULT AS IDENTITY;
      CREATE TABLE citas(id bigserial PRIMARY KEY, e int REFERENCES exp(id) ON DELETE CASCADE, "Rara ""col" corto, ts timestamptz, d date, j jsonb, a text[], n numeric, f float8, b bytea, u uuid, i interval, c char(5), ok bool, g int GENERATED ALWAYS AS (e*2) STORED);
      INSERT INTO exp(id,nota,padre) VALUES(2,'ñandú''s',1),(1,'uno',NULL);
      INSERT INTO citas(e,"Rara ""col",ts,d,j,a,n,f,b,u,i,c,ok) VALUES(2,'hola','2026-12-01 10:00:00.123456-06','2026-12-07','{"a":[1,null,"\\u00f1"]}',ARRAY['x,y','"q"',NULL,''],12345678901234567890.123456789,0.1::float8+0.2,'\\x00ff','a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11','1 mon 2 days 03:04:05','ab',NULL)`);
    const bp = postgres(pg), cp = async t => Number((await pg.query(`SELECT count(*) c FROM ${t}`)).rows[0].c); let cola = Promise.resolve();
    const serie = { transaccion: (o, f) => { const p = cola.then(() => bp.transaccion(o, f)); cola = p.catch(() => {}); return p; } }; // PGlite tiene una sola conexión
    const P = await recorrido('postgres', serie, s => pg.exec(s), cp, 'public.exp', 'public.citas');
    await pg.exec(`TRUNCATE exp CASCADE; INSERT INTO exp(id,nota) VALUES(5,'x'); INSERT INTO citas(e) VALUES(5)`); const s5 = await P.crear('cinco'), ult = async () => Number((await pg.query("SELECT last_value v FROM citas_id_seq")).rows[0].v), u1 = await ult();
    await P.restaurar(s5.id, 'RESTAURAR'); await pg.exec('INSERT INTO citas(e) VALUES(5)'); ok('los contadores no retroceden', await ult() === u1 + 1);
    await pg.exec(`CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'registro inmutable'; END$$; CREATE TRIGGER t BEFORE DELETE ON exp FOR EACH ROW EXECUTE FUNCTION f()`); const m1 = await falla(() => P.restaurar(s5.id, 'RESTAURAR')); ok('disparador inmutable: deshace todo y lo explica', /inmutable/.test(m1) && await cp('citas') === 2, m1);
    await pg.exec(`DROP TRIGGER t ON exp; CREATE FUNCTION h() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN NEW.nota='cambiada'; RETURN NEW; END$$; CREATE TRIGGER t2 BEFORE INSERT ON exp FOR EACH ROW EXECUTE FUNCTION h()`); const m2 = await falla(() => P.restaurar(s5.id, 'RESTAURAR')); ok('disparador que altera datos: se detecta y se deshace', /no quedó igual/.test(m2) && (await pg.query('SELECT nota FROM exp')).rows[0].nota === 'x', m2); await pg.exec('DROP TRIGGER t2 ON exp');
    await pg.exec('ALTER TABLE citas ADD CONSTRAINT ch CHECK(id>1000) NOT VALID'); const m3 = await falla(() => P.probar(s5.id)); ok('regla que no se cumple: deshace', /regla/.test(m3) && await cp('citas') === 2, m3); await pg.exec('ALTER TABLE citas DROP CONSTRAINT ch');
    await pg.exec(`CREATE TABLE m1(id int primary key, o int); CREATE TABLE m2(id int primary key, o int REFERENCES m1(id)); ALTER TABLE m1 ADD FOREIGN KEY(o) REFERENCES m2(id)`); const ci = await P.crear('círculo'); ok('tablas en círculo: avisa al respaldar', /círculo/.test(ci.avisos[0] || '') && /círculo/.test(await falla(() => P.probar(ci.id)))); await pg.exec('DROP TABLE m1 CASCADE; DROP TABLE m2');
    await pg.exec(`CREATE TABLE ancha(${Array.from({ length: 150 }, (_, i) => 'c' + i + ' text').join(',')}); INSERT INTO ancha(c0,c149) VALUES('a','z')`); const w = await P.crear('ancha'); await pg.exec('DELETE FROM ancha'); await P.restaurar(w.id, 'RESTAURAR'); ok('tabla de 150 columnas', (await pg.query('SELECT c0,c149 FROM ancha')).rows[0]?.c149 === 'z'); await pg.exec('DROP TABLE ancha');
    const X = crearRespaldos({ base: postgres(pg, { excluir: ['citas'] }), almacen: carpeta(path.join(T, 'px')), clave }), x1 = await X.crear('s'); ok('lo excluido con CASCADE no se borra a escondidas', /fuera/.test(await falla(() => X.restaurar(x1.id, 'RESTAURAR'))) && await cp('citas') === 2);
    await pg.exec(`ALTER TABLE exp ENABLE ROW LEVEL SECURITY; CREATE ROLE limitado; GRANT SELECT ON ALL TABLES IN SCHEMA public TO limitado; CREATE POLICY p ON exp TO limitado USING(id=1); SET ROLE limitado`); const m4 = await falla(() => P.crear('rls')); await pg.exec('RESET ROLE'); ok('RLS que oculta renglones: se niega en vez de respaldar a medias', /RLS/.test(m4), m4);
    let suelta = 0; const pool = { connect: async () => ({ query: (...a) => pg.query(...a), release: () => suelta++ }) }; await crearRespaldos({ base: postgres(pool), almacen: carpeta(path.join(T, 'pool')), clave }).crear('p'); ok('con Pool libera la conexión', suelta === 1);
    const t0 = Date.now(); await pg.exec(`CREATE TABLE grande AS SELECT g id, md5(g::text) t FROM generate_series(1,50000) g`); const gg = await P.crear('grande'); await P.restaurar(gg.id, 'RESTAURAR'); ok(`50 000 renglones (${Date.now() - t0} ms, ${Math.round(gg.bytes / 1024)} KB)`, await cp('grande') === 50000); await pg.close();
  } else console.log('Postgres: NO probado (falta PGLITE)');
} catch (e) { mal++; console.log('ERROR', e); }
fs.rmSync(T, { recursive: true, force: true }); console.log(`${n - mal} bien · ${mal} mal`); process.exit(mal ? 1 : 0);
