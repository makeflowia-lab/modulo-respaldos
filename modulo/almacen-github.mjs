// Guarda cada respaldo (cifrado) como un commit en un repositorio PRIVADO de GitHub.
// token: de permisos finos, solo para ese repositorio, con «Contents: Read and write».
import { Aviso } from './nucleo.mjs';
export function github({ repo, token, rama = 'main', pedir = (...a) => fetch(...a) }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '') || !token) throw new Error('Faltan RESPALDOS_REPO (dueño/repositorio) y RESPALDOS_GITHUB_TOKEN.');
  const U = `https://api.github.com/repos/${repo}`, N = /^(historial\.json|respaldos\/[0-9a-f]{16}\.resp)$/;
  const h = acc => ({ authorization: `Bearer ${token}`, accept: acc, 'user-agent': 'modulo-respaldos', 'x-github-api-version': '2022-11-28' });
  const url = n => { if (!N.test(n)) throw new Error('Nombre no permitido'); return `${U}/contents/${n}`; };
  async function exige(r) { if (r.ok) return r; if (r.status === 401 || r.status === 403) throw new Aviso('GitHub rechazó el token o se agotó su límite.'); throw new Error('GitHub respondió ' + r.status); }
  async function privado() { // se comprueba cada vez: un repositorio puede volverse público
    const r = await pedir(U, { headers: h('application/vnd.github+json'), cache: 'no-store' });
    if (r.status === 404) throw new Aviso('No encuentro el repositorio de respaldos o el token no tiene acceso.');
    if ((await (await exige(r)).json()).private !== true) throw new Aviso('El repositorio de respaldos es público. Hazlo privado antes de respaldar.');
  }
  return {
    async leer(n) {
      const meta = await pedir(`${url(n)}?ref=${encodeURIComponent(rama)}`, { headers: h('application/vnd.github.object+json'), cache: 'no-store' });
      if (meta.status === 404) { await privado(); return null; }
      const { sha } = await (await exige(meta)).json();
      const r = await exige(await pedir(`${U}/git/blobs/${sha}`, { headers: h('application/vnd.github.raw+json'), cache: 'no-store' }));
      return { datos: new Uint8Array(await r.arrayBuffer()), version: sha };
    },
    async escribir(n, datos, { version, mensaje }) {
      await privado();
      let b = ''; for (let i = 0; i < datos.length; i += 32768) b += String.fromCharCode(...datos.subarray(i, i + 32768));
      const r = await pedir(url(n), { method: 'PUT', headers: { ...h('application/vnd.github+json'), 'content-type': 'application/json' }, body: JSON.stringify({ message: mensaje, content: btoa(b), branch: rama, ...(version ? { sha: version } : {}) }) });
      if (r.status === 409 || r.status === 422) { if (n === 'historial.json') return false; throw new Error('GitHub no aceptó el archivo: ' + r.status); }
      await exige(r); return true;
    },
  };
}
