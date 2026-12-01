// Módulo de respaldos: núcleo. Sin paquetes externos. Corre en Node 20+, Next.js y Workers.
const te = new TextEncoder(), td = new TextDecoder();
/** Errores que sí se le pueden mostrar a la persona. */
export class Aviso extends Error {}

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async d => hex(await crypto.subtle.digest('SHA-256', typeof d === 'string' ? te.encode(d) : d));
const tubo = async (d, t) => new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(t)).arrayBuffer());
async function llave(c) {
  if (!/^[0-9a-f]{64}$/i.test(c || '')) throw new Error('RESPALDOS_CLAVE debe tener 64 caracteres hexadecimales (32 bytes).');
  return crypto.subtle.importKey('raw', Uint8Array.from(c.match(/../g), x => parseInt(x, 16)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const filasDe = t => t.filas.map(f => JSON.stringify(f)).sort();
/** Renglones que aparecen (+) y que desaparecen (−) al pasar de «antes» a «despues». Solo cantidades. */
export function comparar(antes, despues) {
  const o = {};
  for (const n of new Set([...Object.keys(antes.tablas), ...Object.keys(despues.tablas)])) {
    const m = new Map(), A = antes.tablas[n] ? filasDe(antes.tablas[n]) : [], D = despues.tablas[n] ? filasDe(despues.tablas[n]) : [];
    for (const x of A) m.set(x, (m.get(x) || 0) - 1);
    for (const x of D) m.set(x, (m.get(x) || 0) + 1);
    let mas = 0, menos = 0; for (const v of m.values()) v > 0 ? mas += v : menos -= v;
    o[n] = { antes: A.length, despues: D.length, mas, menos };
  }
  return o;
}
const sinCambios = (a, b) => Object.values(comparar(a, b)).every(x => !x.mas && !x.menos);
const conteos = s => Object.fromEntries(Object.entries(s.tablas).map(([n, t]) => [n, t.filas.length]));

/**
 * base:    adaptador (postgres.mjs o sqlite.mjs)
 * almacen: dónde se guarda (almacen-github.mjs o almacen-carpeta.mjs)
 * clave:   64 caracteres hexadecimales; todo se guarda cifrado
 */
export function crearRespaldos({ base, almacen, clave, maxMB = 50 }) {
  const k = llave(clave); k.catch(() => {});
  const ARCH = id => `respaldos/${id}.resp`, IND = 'historial.json';
  async function indice() {
    const x = await almacen.leer(IND);
    return { lista: x ? JSON.parse(td.decode(x.datos)) : [], version: x?.version ?? null };
  }
  async function cargar(id) {
    if (!/^[0-9a-f]{16}$/.test(id)) throw new Aviso('Respaldo no válido.');
    const m = (await indice()).lista.find(x => x.id === id); if (!m) throw new Aviso('Ese respaldo no existe.');
    const x = await almacen.leer(ARCH(id)); if (!x) throw new Aviso('Falta el archivo de este respaldo.');
    let s;
    try {
      const d = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: x.datos.slice(0, 12), additionalData: te.encode(id) }, await k, x.datos.slice(12));
      s = JSON.parse(td.decode(await tubo(d, new DecompressionStream('gzip'))));
    } catch { throw new Aviso('Este respaldo está dañado, fue modificado o se cifró con otra clave. No se usa.'); }
    return { m, s };
  }
  async function guardar(s, mensaje, tipo, usuario) {
    const claro = te.encode(JSON.stringify(s));
    if (claro.length > maxMB * 1048576) throw new Aviso(`La base pasa de ${maxMB} MB. Para ese tamaño usa la herramienta de tu proveedor (pg_dump).`);
    const id = hex(crypto.getRandomValues(new Uint8Array(8))), iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(id) }, await k, await tubo(claro, new CompressionStream('gzip'))));
    const datos = new Uint8Array(12 + c.length); datos.set(iv); datos.set(c, 12);
    await almacen.escribir(ARCH(id), datos, { version: null, mensaje: `Respaldo: ${mensaje}` });
    const v = await almacen.leer(ARCH(id));
    if (!v || await sha(v.datos) !== await sha(datos)) throw new Aviso('La copia guardada no coincide con la original. No se agregó al historial.');
    let cambios;
    for (let i = 0; ; i++) { // si otra persona respaldó al mismo tiempo, se vuelve a leer y se encadena detrás
      const { lista, version } = await indice(), previo = lista[0];
      cambios = previo?.huella === await sha(JSON.stringify(Object.entries(s.tablas).map(([n, t]) => [n, filasDe(t)]))) ? {} : null;
      if (previo && !cambios) try { cambios = comparar((await cargar(previo.id)).s, s); } catch (e) { if (!(e instanceof Aviso)) throw e; }
      const m = { id, num: (previo?.num || 0) + 1, padre: previo?.id || null, mensaje, tipo, usuario, fecha: new Date().toISOString(), bytes: datos.length,
        huella: await sha(JSON.stringify(Object.entries(s.tablas).map(([n, t]) => [n, filasDe(t)]))), tablas: conteos(s), cambios, avisos: s.avisos || [] };
      if (await almacen.escribir(IND, te.encode(JSON.stringify([m, ...lista], null, 1)), { version, mensaje: `#${m.num} ${mensaje}` })) return m;
      if (i > 5) throw new Aviso('Hay otro respaldo en curso. Intenta de nuevo.');
    }
  }
  const exigeEsquema = (s, hoy) => { if (s.esquema !== hoy.esquema) throw new Aviso('La estructura de la base cambió desde ese respaldo (tablas o columnas). Vuelve primero a esa versión de las migraciones.'); };
  const texto = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Base de datos completa';
  const api = {
    lista: async () => (await indice()).lista,
    crear: async (mensaje, usuario = null) => guardar(await base.transaccion({ escribe: false }, tx => tx.leer()), texto(mensaje), 'manual', usuario),
    async revisar(id) {
      const { m, s } = await cargar(id), hoy = await base.transaccion({ escribe: false }, tx => tx.leer());
      exigeEsquema(s, hoy); return { id, num: m.num, mensaje: m.mensaje, igual: sinCambios(hoy, s), efecto: comparar(hoy, s) };
    },
    /** Restaura de verdad dentro de una transacción, compara renglón por renglón y la deshace. */
    async probar(id) {
      const { m, s } = await cargar(id), t = Date.now();
      await base.transaccion({ escribe: true, deshacer: true }, async tx => { exigeEsquema(s, await tx.leer()); await tx.escribir(s); if (!sinCambios(await tx.leer(), s)) throw new Aviso('La restauración de prueba no quedó igual al respaldo.'); });
      return { num: m.num, ms: Date.now() - t };
    },
    async restaurar(id, palabra, usuario = null) {
      if (palabra !== 'RESTAURAR') throw new Aviso('Escribe RESTAURAR para confirmar.');
      const { m, s } = await cargar(id), t = Date.now();
      const seg = await base.transaccion({ escribe: true }, async tx => { // o queda todo, o no queda nada
        const hoy = await tx.leer(); exigeEsquema(s, hoy);
        const copia = await guardar(hoy, `Copia automática antes de volver a #${m.num}`, 'seguridad', usuario);
        await tx.escribir(s);
        if (!sinCambios(await tx.leer(), s)) throw new Aviso('La base restaurada no quedó igual al respaldo (puede haber disparadores que cambian datos). Se deshizo todo.');
        return copia;
      });
      return { num: m.num, seguridad: seg.num, ms: Date.now() - t, tablas: conteos(s) };
    },
  };
  return api;
}

/**
 * Rutas HTTP: GET …/lista · POST …/crear, …/revisar, …/probar, …/restaurar
 * autorizar(peticion) es obligatorio: devuelve el nombre de quien administra, o null para negar.
 */
export function crearRutas({ respaldos, autorizar }) {
  if (typeof autorizar !== 'function') throw new Error('Falta autorizar: sin eso cualquiera podría leer o reemplazar tu base.');
  const j = (s, o) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  return async function rutas(p) {
    try {
      const usuario = await autorizar(p); if (!usuario) return j(403, { error: 'Solo quien administra puede usar los respaldos.' });
      const u = new URL(p.url), accion = u.pathname.replace(/\/+$/, '').split('/').pop(), r = await (typeof respaldos === 'function' ? respaldos() : respaldos);
      if (p.method === 'GET') return accion === 'lista' ? j(200, { lista: await r.lista() }) : j(404, { error: 'No existe.' });
      if (p.method !== 'POST') return j(405, { error: 'Método no permitido.' });
      // otra página no puede mandar estas órdenes con la sesión de la persona
      const o = p.headers.get('origin'), sitio = p.headers.get('sec-fetch-site');
      const host = p.headers.get('host') || u.host;
      if ((o && new URL(o).host !== host) || (sitio && sitio !== 'same-origin') || !(p.headers.get('content-type') || '').startsWith('application/json')) return j(403, { error: 'Petición no permitida.' });
      const t = await p.text(); if (t.length > 5000) return j(413, { error: 'Petición demasiado grande.' });
      let c; try { c = JSON.parse(t) || {}; } catch { return j(400, { error: 'Petición no válida.' }); }
      const quien = String(usuario);
      if (accion === 'crear') return j(201, await r.crear(c.mensaje, quien));
      if (accion === 'revisar') return j(200, await r.revisar(String(c.id)));
      if (accion === 'probar') return j(200, await r.probar(String(c.id)));
      if (accion === 'restaurar') return j(200, await r.restaurar(String(c.id), c.palabra, quien));
      return j(404, { error: 'No existe.' });
    } catch (e) {
      if (e instanceof Aviso) return j(409, { error: e.message });
      console.error('[respaldos]', e); return j(500, { error: 'No se pudo completar. La causa quedó en la bitácora del servidor.' });
    }
  };
}
