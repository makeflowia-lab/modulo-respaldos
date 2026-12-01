// Guarda los respaldos en una carpeta (computadora o servidor propio; no sirve en Vercel ni Cloudflare).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const ver = b => crypto.createHash('sha256').update(b).digest('hex');
const espera = ms => new Promise(r => setTimeout(r, ms));
export function carpeta(raiz) {
  const ruta = n => { if (!/^(historial\.json|respaldos\/[0-9a-f]{16}\.resp)$/.test(n)) throw new Error('Nombre no permitido'); return path.join(raiz, n); };
  const leer = async n => { try { const b = fs.readFileSync(ruta(n)); return { datos: new Uint8Array(b), version: ver(b) }; } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  return {
    leer,
    /** false = alguien lo cambió antes (version no coincide). */
    async escribir(n, datos, { version }) {
      const f = ruta(n), c = f + '.candado'; fs.mkdirSync(path.dirname(f), { recursive: true });
      for (let i = 0; ; i++) {
        try { fs.closeSync(fs.openSync(c, 'wx')); break; }
        catch (e) { if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e; try { if (Date.now() - fs.statSync(c).mtimeMs > 60000) fs.rmSync(c); } catch {} if (i > 100) throw new Error('El historial sigue ocupado'); await espera(50); }
      }
      try {
        if (((await leer(n))?.version ?? null) !== version) return false;
        const t = `${f}.${process.pid}.tmp`, fd = fs.openSync(t, 'w');
        try { fs.writeSync(fd, datos); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        fs.renameSync(t, f); return true;
      } finally { fs.rmSync(c, { force: true }); }
    },
  };
}
