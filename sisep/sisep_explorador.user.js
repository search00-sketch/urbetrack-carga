// ==UserScript==
// @name         SISEP · Explorador del formulario (solo lectura)
// @namespace    local.sisep.explorador
// @version      0.1.0
// @description  Recorre el formulario de SISEP: abre cada desplegable, marca cada casilla y registra qué campos nuevos aparecen. Baja un JSON con el árbol y un HTML limpio. Nunca guarda ni envía.
// @match        https://sisep.seguridadciudad.gob.ar/v3.0/apps/formularios/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
(function () {
  'use strict';

  const MAX_PROF = 6;      // niveles de campos que abren campos
  const MAX_ACCIONES = 800; // tope de seguridad
  const ESPERA = 650;       // ms para que Angular dibuje lo nuevo

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const limpiar = (s) => (s || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  const raiz = () => document.querySelector('form') || document.body;
  const visible = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';

  let acciones = 0;
  let detener = false;
  let log = [];
  const say = (m) => { log.push(m); if (ui.estado) ui.estado.textContent = m; console.log('[explorador]', m); };

  // ---------- Lectura del DOM ----------
  const SEL_CTRL = 'input, textarea, select, mat-select, [role="combobox"], [role="checkbox"], [role="radio"], [role="switch"]';
  const SEL_TITULO = 'h1, h2, h3, h4, h5, h6, legend, mat-expansion-panel-header, mat-step-header, .mat-step-label, mat-card-title';

  function tipoDe(el) {
    const t = el.tagName;
    if (t === 'SELECT') return 'select';
    if (t === 'TEXTAREA') return 'texto-largo';
    if (t === 'MAT-SELECT') return 'desplegable?';
    if (t === 'INPUT') {
      const ty = (el.type || 'text').toLowerCase();
      if (['checkbox', 'radio', 'file', 'date', 'time', 'number', 'email', 'tel', 'datetime-local', 'hidden'].includes(ty)) return ty;
      if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') || el.getAttribute('aria-autocomplete') ||
          el.readOnly || el.closest('mat-select, mat-autocomplete')) return 'desplegable?';
      return 'texto?';
    }
    const r = el.getAttribute('role');
    if (r === 'checkbox' || r === 'radio') return r;
    if (r === 'combobox') return 'desplegable?';
    return 'otro';
  }

  function etiquetaDe(el) {
    if (el.id) {
      const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (l) return limpiar(l.textContent);
    }
    const env = el.closest('label');
    if (env) return limpiar(env.textContent);
    const campo = el.closest('mat-form-field, mat-checkbox, mat-radio-button, .form-group, .mat-form-field');
    if (campo) {
      const l = campo.querySelector('label, mat-label');
      if (l) return limpiar(l.textContent);
    }
    const todos = Array.from(raiz().querySelectorAll('label, ' + SEL_CTRL));
    for (let j = todos.indexOf(el) - 1; j >= 0; j--) if (todos[j].tagName === 'LABEL') return limpiar(todos[j].textContent);
    return limpiar(el.getAttribute('aria-label') || el.placeholder || '');
  }

  function grupoDe(el) {
    const g = el.closest('mat-radio-group, [role="radiogroup"], [role="group"], fieldset');
    if (!g) return '';
    const l = g.querySelector('legend, label.group-label, mat-label') || (g.getAttribute('aria-label') ? { textContent: g.getAttribute('aria-label') } : null);
    return l ? limpiar(l.textContent) : '';
  }

  function requerido(el) {
    if (el.required || el.getAttribute('aria-required') === 'true') return true;
    const campo = el.closest('mat-form-field, .form-group');
    return !!(campo && /\*/.test((campo.querySelector('label, mat-label') || {}).textContent || ''));
  }

  // Foto del estado actual: lista de campos y títulos visibles, en orden de pantalla.
  function foto() {
    const out = [];
    const cont = {};
    const nodos = Array.from(document.body.querySelectorAll(SEL_TITULO + ', ' + SEL_CTRL))
      .filter((e) => !e.closest('#sisep-explorador'));
    nodos.forEach((el) => {
      if (el.matches(SEL_TITULO)) {
        if (!visible(el)) return;
        const texto = limpiar(el.textContent);
        if (!texto) return;
        const sig = 'titulo|' + texto;
        cont[sig] = (cont[sig] || 0) + 1;
        out.push({ sig: sig + '#' + cont[sig], tipo: 'titulo', etiqueta: texto });
        return;
      }
      const tipo = tipoDe(el);
      if (tipo === 'hidden') return;
      if (tipo !== 'file' && !visible(el)) return;
      const etiqueta = etiquetaDe(el);
      const nombre = el.getAttribute('formcontrolname') || el.name || el.id || '';
      const base = `${tipo}|${etiqueta}|${nombre}`;
      cont[base] = (cont[base] || 0) + 1;
      const it = {
        sig: base + '#' + cont[base], tipo, etiqueta,
        grupo: grupoDe(el), nombre,
        requerido: requerido(el), deshabilitado: !!el.disabled || el.getAttribute('aria-disabled') === 'true',
      };
      if (tipo === 'checkbox' || tipo === 'radio') it.marcado = !!el.checked || el.getAttribute('aria-checked') === 'true';
      else if (!['file'].includes(tipo)) it.precargado = !!(el.value || '').trim();
      if (tipo === 'file') { it.multiple = !!el.multiple; it.accept = el.accept || ''; }
      if (tipo === 'date' || tipo === 'time' || tipo === 'number') { it.min = el.min || ''; it.max = el.max || ''; }
      if (el.maxLength > 0 && el.maxLength < 100000) it.maxLength = el.maxLength;
      if (el.placeholder) it.placeholder = el.placeholder;
      Object.defineProperty(it, '_el', { value: el, enumerable: false });
      out.push(it);
    });
    // Botones (solo se listan, no se tocan)
    const botones = Array.from(document.body.querySelectorAll('button')).filter((b) => visible(b) && !b.closest('#sisep-explorador'))
      .map((b) => ({ texto: limpiar(b.textContent), deshabilitado: b.disabled }));
    out.botones = botones;
    return out;
  }

  const plano = (it) => JSON.parse(JSON.stringify(it));
  const sigs = (f) => new Set(f.map((x) => x.sig));
  const elegible = (it) => ['checkbox', 'radio', 'desplegable?', 'select'].includes(it.tipo);

  // ---------- Acciones sobre el DOM ----------
  function pulsar(el) {
    acciones++;
    ['mousedown', 'mouseup', 'click'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })));
  }

  function cerrarPanel() {
    const a = document.activeElement;
    [a, document].forEach((t) => t && t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })));
    const fondo = document.querySelector('.cdk-overlay-backdrop');
    if (fondo) fondo.click();
  }

  const opcionesVisibles = () => Array.from(document.querySelectorAll('[role="option"], mat-option'))
    .filter((o) => visible(o))
    .map((o) => ({ texto: limpiar(o.textContent), nodo: o }));

  async function abrirOpciones(el) {
    if (el.tagName === 'SELECT') return Array.from(el.options).filter((o) => o.value !== '' || o.text.trim()).map((o) => ({ texto: limpiar(o.text), valor: o.value }));
    el.focus();
    pulsar(el);
    await sleep(450);
    return opcionesVisibles();
  }

  async function elegirOpcion(el, k) {
    if (el.tagName === 'SELECT') {
      const o = el.options[k]; if (!o) return false;
      acciones++;
      el.value = o.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    const ops = await abrirOpciones(el);
    if (!ops[k]) { cerrarPanel(); return false; }
    pulsar(ops[k].nodo);
    await sleep(ESPERA);
    return true;
  }

  const buscar = (sig) => foto().find((x) => x.sig === sig);

  // ---------- Exploración ----------
  async function explorar(sig, prof) {
    const it = buscar(sig);
    if (!it) return null;
    const nodo = { etiqueta: it.etiqueta, tipo: it.tipo, grupo: it.grupo || undefined, requerido: it.requerido, deshabilitado: it.deshabilitado };
    if (detener || acciones > MAX_ACCIONES || prof > MAX_PROF) { nodo.sinExplorar = true; return nodo; }
    const el = it._el;

    if (it.tipo === 'checkbox' || it.tipo === 'radio') {
      nodo.marcadoAlInicio = it.marcado;
      if (it.tipo === 'radio' && it.marcado) return nodo;
      const base = sigs(foto());
      pulsar(el);
      await sleep(ESPERA);
      const despues = foto();
      const nuevos = despues.filter((x) => !base.has(x.sig));
      const ahora = sigs(despues);
      const quitados = Array.from(base).filter((s) => !ahora.has(s));
      if (nuevos.length) nodo.abre = nuevos.map(plano);
      if (quitados.length) nodo.oculta = quitados.map((s) => s.replace(/#\d+$/, ''));
      const marcadoAhora = (buscar(sig) || {}).marcado;
      nodo.alMarcar = marcadoAhora === undefined ? 'el campo desapareció' : (marcadoAhora ? 'quedó marcado' : 'no quedó marcado');
      const hijos = [];
      for (const n of nuevos.filter(elegible)) { const h = await explorar(n.sig, prof + 1); if (h) hijos.push(h); }
      if (hijos.length) nodo.hijos = hijos;
      // Restaurar casillas (los radios no se pueden desmarcar)
      if (it.tipo === 'checkbox') { const de = buscar(sig); if (de && de.marcado !== it.marcado) { pulsar(de._el); await sleep(ESPERA / 2); } }
      return nodo;
    }

    // Desplegable
    const ops = await abrirOpciones(el);
    cerrarPanel();
    await sleep(200);
    if (!ops.length) { nodo.tipo = it.tipo === 'select' ? 'select' : 'texto'; return nodo; }
    if (it.tipo !== 'select') nodo.tipo = 'desplegable';
    nodo.opciones = [];
    const base = sigs(foto());
    for (let k = 0; k < ops.length; k++) {
      if (detener || acciones > MAX_ACCIONES) { nodo.incompleto = true; break; }
      const actual = buscar(sig);
      if (!actual) break;
      const ok = await elegirOpcion(actual._el, k);
      if (!ok) { nodo.opciones.push({ texto: ops[k].texto, error: 'no se pudo elegir' }); continue; }
      const despues = foto();
      const nuevos = despues.filter((x) => !base.has(x.sig));
      const op = { texto: ops[k].texto };
      if (nuevos.length) op.abre = nuevos.map(plano);
      const hijos = [];
      for (const n of nuevos.filter(elegible)) { const h = await explorar(n.sig, prof + 1); if (h) hijos.push(h); }
      if (hijos.length) op.hijos = hijos;
      nodo.opciones.push(op);
      say(`${'· '.repeat(prof)}${it.etiqueta || it.nombre}: ${ops[k].texto} (${nodo.opciones.length}/${ops.length})`);
    }
    return nodo;
  }

  async function explorarTodo() {
    detener = false; acciones = 0; log = [];
    const inicial = foto();
    const arbol = [];
    for (const it of inicial.filter(elegible)) {
      if (detener) break;
      const n = await explorar(it.sig, 0);
      if (n) arbol.push(n);
    }
    const res = {
      url: location.href.replace(/[?#].*$/, '') + location.hash.replace(/\?.*$/, ''),
      fecha: new Date().toISOString(), acciones, interrumpido: detener || acciones > MAX_ACCIONES,
      estadoInicial: inicial.map(plano), botones: inicial.botones, arbol,
    };
    ultimo = res;
    say(`Listo: ${arbol.length} campos con opciones, ${acciones} acciones. Bajá el JSON y el HTML.`);
    return res;
  }

  // ---------- Salida ----------
  let ultimo = null;
  const capturas = [];

  function bajar(nombre, texto, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: mime }));
    a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  }

  function htmlLimpio() {
    const c = raiz().cloneNode(true);
    c.querySelectorAll('script, style, svg, #sisep-explorador').forEach((n) => n.remove());
    // Sin datos personales: se vacían los valores de los campos.
    c.querySelectorAll('input, textarea').forEach((i) => { if (!['checkbox', 'radio'].includes(i.type)) i.removeAttribute('value'); if (i.tagName === 'TEXTAREA') i.textContent = ''; });
    c.querySelectorAll('img').forEach((i) => i.removeAttribute('src'));
    return '<!-- ' + location.href.replace(/[?#].*$/, '') + ' ' + new Date().toISOString() + ' -->\n' + c.outerHTML;
  }

  // ---------- Panel ----------
  const ui = {};
  function panel() {
    if (document.getElementById('sisep-explorador')) return;
    const d = document.createElement('div');
    d.id = 'sisep-explorador';
    d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;background:#fff;border:2px solid #0b5;border-radius:8px;padding:8px;font:12px/1.3 Arial,sans-serif;color:#111;width:250px;box-shadow:0 2px 10px #0004';
    d.innerHTML = '<b>SISEP · Explorador v0.1</b> <small>(solo lectura)</small><div id="se-estado" style="margin:6px 0;min-height:30px;color:#555">Listo. Reiniciá el formulario después: queda con datos de prueba.</div>';
    const btn = (t, f) => { const b = document.createElement('button'); b.textContent = t; b.style.cssText = 'margin:2px 2px 0 0;padding:4px 6px;cursor:pointer'; b.onclick = f; d.appendChild(b); return b; };
    btn('▶ Explorar', async () => { try { await explorarTodo(); } catch (e) { say('Error: ' + e.message); console.error(e); } });
    btn('⏹ Detener', () => { detener = true; say('Deteniendo…'); });
    btn('📸 Capturar estado', () => { const f = foto(); capturas.push({ nota: prompt('Qué combinación dejaste marcada? (ej: C.1=SI, D.1.6 marcado)') || '', fecha: new Date().toISOString(), campos: f.map(plano), botones: f.botones }); say(`Capturas guardadas: ${capturas.length}`); });
    btn('⬇ JSON', () => bajar('sisep_form_arbol.json', JSON.stringify({ ...(ultimo || { estadoInicial: foto().map(plano) }), capturas }, null, 1), 'application/json'));
    btn('⬇ HTML', () => bajar('sisep_form_dom.html', htmlLimpio(), 'text/html'));
    document.body.appendChild(d);
    ui.estado = d.querySelector('#se-estado');
  }

  panel();
  new MutationObserver(() => { if (!document.getElementById('sisep-explorador')) panel(); }).observe(document.body, { childList: true });
  window.sisepExplorador = { foto, explorarTodo, htmlLimpio };
})();
