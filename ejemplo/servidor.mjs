// Ejemplo local conectado a la clínica ficticia del laboratorio. Solo atiende a esta PC.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { crearRespaldos, crearRutas, Aviso } from '../modulo/nucleo.mjs';
import { sqlite } from '../modulo/sqlite.mjs';
import { carpeta } from '../modulo/almacen-carpeta.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), P = Number(process.env.PUERTO || 4335);
const BASE = process.env.BASE || path.join(os.tmpdir(), 'laboratorio-clase25-datos', 'clinica.db');
const casa = process.env.DATOS || path.join(os.homedir(), '.modulo-respaldos-ejemplo'), fk = path.join(casa, 'clave.txt');
fs.mkdirSync(casa, { recursive: true });
if (!fs.existsSync(fk)) fs.writeFileSync(fk, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
const respaldos = crearRespaldos({
  clave: fs.readFileSync(fk, 'utf8').trim(),
  almacen: carpeta(path.join(casa, 'historial')),
  base: sqlite(() => { if (!fs.existsSync(BASE)) throw new Aviso('No encuentro la clínica. Abre primero el laboratorio.'); return new DatabaseSync(BASE); }, { bitacora: () => new DatabaseSync(path.join(casa, 'bitacora.db')) }), // aparte: el laboratorio borra su base al reiniciar
});
// en tu app, autorizar revisa la sesión y el rol
const rutas = crearRutas({ respaldos, autorizar: () => ({ nombre: 'Administración', id: 'demo', origen: 'esta computadora' }) });
const HTML = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Configuración</title><link rel="icon" href="data:,">
<style>body{margin:0;background:#ECEFF2;color:#111821;font:17px/1.5 "Segoe UI",system-ui,sans-serif;padding:28px 16px}main{max-width:920px;margin:auto}section{background:#F8FAFB;border:1px solid #C6CFD7;border-radius:8px;padding:24px;margin-top:18px}h1{margin:0;line-height:1.2}p{margin:4px 0}</style>
<main><h1>Configuración</h1><p>Clínica veterinaria, datos ficticios</p><section id="respaldos"></section></main>
<script type="module">import { montar } from "/panel.mjs"; montar(document.getElementById("respaldos"));</script></html>`;

http.createServer(async (q, r) => {
  if (![`127.0.0.1:${P}`, `localhost:${P}`].includes(q.headers.host)) { r.writeHead(403); return r.end(); }
  if (q.url === '/') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' }); return r.end(HTML); }
  if (q.url === '/panel.mjs') { r.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return r.end(fs.readFileSync(path.join(AQUI, '../modulo/panel.mjs'))); }
  if (!q.url.startsWith('/api/respaldos/')) { r.writeHead(404); return r.end(); }
  const t = []; let n = 0;
  for await (const x of q) { n += x.length; if (n > 20000) { r.writeHead(413); return r.end(); } t.push(x); }
  const s = await rutas(new Request('http://' + q.headers.host + q.url, { method: q.method, headers: q.headers, ...(q.method === 'POST' ? { body: Buffer.concat(t) } : {}) }));
  r.writeHead(s.status, Object.fromEntries(s.headers)); r.end(await s.text());
}).on('error', e => { console.error(e.code === 'EADDRINUSE' ? 'El ejemplo ya esta abierto.' : e.message); process.exit(1); })
  .listen(P, '127.0.0.1', () => console.log('Ejemplo listo: http://127.0.0.1:' + P));
