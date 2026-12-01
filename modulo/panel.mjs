// Apartado «Respaldos» para la página de Configuración. Vale para React, Vue, Svelte, Astro o HTML.
// Colores: define --resp-acento, --resp-texto, --resp-fondo, --resp-borde en tu página para usar los tuyos.
const CSS = `:host{display:block;color:var(--resp-texto,#111821);font:inherit;line-height:1.45;--a:var(--resp-acento,#076B7A);--f:var(--resp-fondo,#fff);--b:var(--resp-borde,#C6CFD7)}
*{box-sizing:border-box;margin:0}h2{font-size:1.5em;line-height:1.2}h3{font-size:1.1em;margin:24px 0 10px}p{margin-top:6px}small{opacity:.75}
button{font:inherit;font-weight:600;padding:9px 14px;border:1px solid var(--b);background:var(--f);color:inherit;border-radius:6px;cursor:pointer}button:hover{border-color:currentColor}button:disabled{opacity:.45;cursor:default}button:focus-visible,input:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.p{background:var(--a);border-color:var(--a);color:#fff}.r{background:#B3261E;border-color:#B3261E;color:#fff}input{font:inherit;color:inherit;background:var(--f);padding:9px 12px;border:1px solid var(--b);border-radius:6px;min-width:0;width:100%}
.l{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center}.l input{flex:1 1 240px}.msg{margin-top:12px;padding:10px 14px;border:1px solid var(--b);border-radius:6px;background:var(--f)}.msg.ok{border-color:#1B7748}.msg.mal{border-color:#B3261E}
ol{list-style:none;padding:0}li{display:flex;gap:14px;flex-wrap:wrap;justify-content:space-between;align-items:center;padding:14px 0;border-top:1px solid var(--b)}li>div:first-child{flex:1 1 300px;min-width:0;overflow-wrap:anywhere}li .l{margin:0}code{font-family:ui-monospace,Consolas,monospace;font-size:.85em}
.mas{color:#1B7748;font-weight:700}.menos{color:#B3261E;font-weight:700}dialog{margin:auto;width:min(600px,94vw);max-height:90vh;overflow:auto;padding:24px;border:1px solid var(--b);border-radius:8px;background:var(--f);color:inherit}dialog::backdrop{background:rgb(17 24 33/.6)}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{text-align:left;padding:5px 8px 5px 0;border-bottom:1px solid var(--b)}label{display:block;margin-top:16px}label>input{margin-top:6px}label .l{margin-top:6px}.tabs{display:flex;gap:8px;margin-top:24px}.tabs button[aria-pressed=true]{background:var(--a);border-color:var(--a);color:#fff}.tabla{overflow-x:auto}.tabla td{vertical-align:top;font-size:.92em}.ok2{color:#1B7748;font-weight:700}[hidden]{display:none!important}`;
const el = (t, p = {}, ...h) => { const e = Object.assign(document.createElement(t), p); e.append(...h.filter(x => x != null)); return e; };
const cuenta = t => Object.entries(t).map(([k, n]) => `${k.replace(/^public\./, '')}: ${n}`).join(' · ');

/** Pinta el apartado dentro de «destino». Devuelve una función para quitarlo. */
export function montar(destino, { api = '/api/respaldos' } = {}) {
  const raiz = destino.shadowRoot || destino.attachShadow({ mode: 'open' }), hoja = new CSSStyleSheet(); hoja.replaceSync(CSS); raiz.adoptedStyleSheets = [hoja];
  let vivo = true, sel = null;
  const pedir = async (r, c) => {
    let x, j; try { x = await fetch(`${api}/${r}`, c ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) } : {}); } catch { throw Error('No hay conexión con el servidor.'); }
    try { j = await x.json(); } catch { throw Error('El servidor no respondió bien (' + x.status + ').'); } if (!x.ok) throw Error(j.error || 'No se pudo.'); return j;
  };
  const msg = el('p', { className: 'msg', hidden: true }); msg.setAttribute('role', 'status');
  const di = (t, c = '') => { msg.textContent = t; msg.className = 'msg ' + c; msg.hidden = false; };
  const ocupa = async (b, t, f) => { b.disabled = true; di(t); try { await f(); } catch (e) { di(e.message, 'mal'); } b.disabled = false; if (!bit.hidden) verBit().catch(() => {}); };
  const campo = el('input', { maxLength: 120, placeholder: 'Base de datos completa', autocomplete: 'off' });
  const crear = el('button', { className: 'p', textContent: 'Crear respaldo' }), forma = el('form', {}, el('label', {}, 'Nombre del respaldo (opcional)', el('div', { className: 'l' }, campo, crear))), lista = el('ol'), bit = el('div', { hidden: true });
  const bH = el('button', { type: 'button', textContent: 'Historial' }), bB = el('button', { type: 'button', textContent: 'Bitácora' });
  const pone = b => { bit.hidden = !b; lista.hidden = b; bH.setAttribute('aria-pressed', !b); bB.setAttribute('aria-pressed', b); if (b) verBit().catch(e => di(e.message, 'mal')); };
  bH.onclick = () => pone(false); bB.onclick = () => pone(true); bH.setAttribute('aria-pressed', true); bB.setAttribute('aria-pressed', false);
  const titulo = el('h2'), cuerpo = el('div'), palabra = el('input', { autocomplete: 'off' }), rotulo = el('label', {}, 'Escribe RESTAURAR para confirmar', palabra);
  const si = el('button', { className: 'r', textContent: 'Restaurar' }), no = el('button', { textContent: 'Cancelar' }), dlg = el('dialog', {}, titulo, cuerpo, rotulo, el('div', { className: 'l' }, si, no));
  const cambios = c => {
    if (!c) return el('p', {}, el('small', {}, 'Primer respaldo')); const x = Object.entries(c).filter(([, v]) => v.mas || v.menos); if (!x.length) return el('p', {}, el('small', {}, 'Sin cambios contra el anterior'));
    const p = el('p'); x.forEach(([k, v], i) => p.append(i ? ' · ' : '', k.replace(/^public\./, '') + ' ', v.mas ? el('span', { className: 'mas' }, `+${v.mas} `) : '', v.menos ? el('span', { className: 'menos' }, `−${v.menos}`) : '')); return p;
  };
  async function ver() {
    const { lista: L } = await pedir('lista'); if (!vivo) return;
    lista.replaceChildren(...(L.length ? L.map(x => {
      const pr = el('button', { textContent: 'Probar' }), re = el('button', { textContent: 'Restaurar' });
      pr.title = 'Restaura de prueba, compara y deshace. La base queda igual.';
      pr.onclick = () => ocupa(pr, 'Restaurando de prueba…', async () => { const r = await pedir('probar', { id: x.id }); di(`El respaldo #${r.num} sí se puede restaurar. Se probó en ${r.ms} ms y la base quedó igual.`, 'ok'); });
      re.onclick = () => ocupa(re, 'Comparando con la base actual…', async () => { abrir(await pedir('revisar', { id: x.id })); msg.hidden = true; });
      return el('li', {}, el('div', {}, el('b', {}, `#${x.num} · ${x.mensaje}`), el('p', {}, el('code', {}, x.id.slice(0, 7)), ` · ${new Date(x.fecha).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}${x.usuario ? ' · ' + x.usuario : ''}`), el('p', {}, el('small', {}, cuenta(x.tablas))), cambios(x.cambios), ...x.avisos.map(a => el('p', { className: 'menos' }, a))), el('div', { className: 'l' }, pr, re));
    }) : [el('li', {}, 'Todavía no hay respaldos.')]));
  }
  // en pantalla, corto; el dato completo se guarda y se ve al pasar el cursor
  const corto = o => {
    const i = o.indexOf('Mozilla/'); if (i < 0) return o;
    const u = o.slice(i), b = [[/Edg/, 'Edge'], [/OPR/, 'Opera'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']].find(x => x[0].test(u)), s = [[/iPhone|iPad/, 'iPhone o iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS/, 'Mac'], [/Linux/, 'Linux']].find(x => x[0].test(u));
    return o.slice(0, i) + [b && b[1], s && s[1]].filter(Boolean).join(' en ');
  };
  async function verBit() {
    const b = await pedir('bitacora'); if (!vivo) return;
    const tr = (t, a) => el('tr', {}, ...a.map(v => el(t, {}, v)));
    bit.replaceChildren(el('p', { className: b.integra ? 'ok2' : 'menos' }, b.integra ? `Bitácora íntegra: ${b.total} movimientos comprobados. Nadie puede modificarlos ni borrarlos desde la app.` : `Atención: la bitácora fue alterada. ${b.causa}`),
      el('div', { className: 'tabla' }, el('table', {}, tr('th', ['N.º', 'Cuándo', 'Quién', 'Qué hizo', 'Resultado', 'Detalle', 'Desde dónde']), ...b.filas.map(x => tr('td', [String(x.num), new Date(x.fecha).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'medium' }), x.usuario, `${x.accion} ${x.respaldo}`, el('span', { className: x.resultado === 'completó' ? 'ok2' : x.resultado === 'falló' ? 'menos' : '' }, x.resultado), x.detalle, el('small', { title: x.origen }, corto(x.origen))])))));
  }
  function abrir(x) {
    sel = x.id; palabra.value = ''; si.disabled = true; titulo.textContent = x.igual ? 'La base ya está así' : 'Esto va a cambiar';
    const f = Object.entries(x.efecto).filter(([, c]) => c.mas || c.menos), tr = (t, a) => el('tr', {}, ...a.map(v => el(t, {}, v)));
    cuerpo.replaceChildren(el('p', {}, `#${x.num} · ${x.mensaje}`), ...(f.length ? [el('table', {}, tr('th', ['Tabla', 'Hoy', 'Quedará', 'Vuelven', 'Se quitan']), ...f.map(([k, c]) => tr('td', [k.replace(/^public\./, ''), String(c.antes), String(c.despues), c.mas ? '+' + c.mas : '', c.menos ? '−' + c.menos : '']))), el('p', {}, el('b', {}, 'Se perderá de la vista lo guardado después de este respaldo. Antes se crea una copia automática para poder regresar.'))] : []));
    rotulo.hidden = si.hidden = x.igual; no.textContent = x.igual ? 'Cerrar' : 'Cancelar'; dlg.showModal();
  }
  forma.onsubmit = e => { e.preventDefault(); ocupa(crear, 'Copiando y comprobando…', async () => { const x = await pedir('crear', { mensaje: campo.value }); campo.value = ''; await ver(); di(`Respaldo #${x.num} guardado y comprobado.`, 'ok'); }); };
  palabra.oninput = () => { si.disabled = palabra.value !== 'RESTAURAR'; }; no.onclick = () => dlg.close();
  si.onclick = async () => { si.disabled = no.disabled = true; try { const x = await pedir('restaurar', { id: sel, palabra: palabra.value }); di(`Base restaurada a la versión #${x.num} y comprobada. Lo anterior quedó en la #${x.seguridad}.`, 'ok'); } catch (e) { di(e.message, 'mal'); } no.disabled = false; dlg.close(); ver().catch(() => {}); if (!bit.hidden) verBit().catch(() => {}); };
  raiz.replaceChildren(el('h2', {}, 'Respaldos'), el('p', {}, 'Cada respaldo copia toda tu base de datos, con todas sus tablas. Si no escribes un nombre, se pone solo.'), forma, msg, el('div', { className: 'tabs' }, bH, bB), lista, bit, dlg);
  ver().catch(e => di(e.message, 'mal'));
  return () => { vivo = false; raiz.replaceChildren(); };
}
