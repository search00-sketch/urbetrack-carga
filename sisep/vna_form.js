// ---------- Automatización del formulario SISEP "Venta no autorizada" (nuevo/37, versión por secciones). ----------
// Solo DOM. Nunca pulsa "Enviar" salvo que el panel lo pida (vnaEnviar).
// Estructura real (capturada con el explorador): cada campo es <div class="field"> con <label> y un <ng-select>,
// un <input> o casillas <label class="check-single">. Los campos dependientes aparecen/desaparecen del DOM.

const VNA_TIMEOUT = 5000;
const vnaSleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function vnaEsperar(fn, ms = VNA_TIMEOUT) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await vnaSleep(150);
  }
  return null;
}

const vnaNormalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// Las etiquetas traen "*" (obligatorio) y a veces el nombre del icono delante ("image Galería").
const vnaLimpiarTexto = (s) => s.replace(/\*/g, '').replace(/\s+/g, ' ').trim();
const vnaEsEtiqueta = (l, texto) => {
  const t = vnaNormalizar(vnaLimpiarTexto(l.textContent));
  const x = vnaNormalizar(texto);
  return t === x || t.endsWith(' ' + x);
};

const vnaForm = () => document.querySelector('form');
const vnaEtiquetas = () => (vnaForm() ? Array.from(vnaForm().querySelectorAll('label')) : []);

// Contenedor <div class="field"> de un campo, por el texto de su etiqueta (exacto).
function vnaCampoOpt(texto) {
  const l = vnaEtiquetas().find((x) => !x.classList.contains('check-single') && vnaEsEtiqueta(x, texto));
  return l ? (l.closest('.field') || l.parentElement) : null;
}
function vnaCampo(texto) {
  const c = vnaCampoOpt(texto);
  if (!c) throw new Error(`No encuentro el campo "${texto}"`);
  return c;
}

function vnaSetValue(el, valor) {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// El ng-select reacciona a mousedown/mouseup/click, no solo a click().
function vnaPulsar(el) {
  ['mousedown', 'mouseup', 'click'].forEach((t) =>
    el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })));
}

const vnaOpciones = () => Array.from(document.querySelectorAll('[role="option"]')).filter((o) => o.offsetParent !== null);
const vnaOpcionVisible = (texto) => vnaOpciones().find((o) => vnaNormalizar(o.textContent) === vnaNormalizar(texto)) || null;

function vnaCerrarLista() {
  const a = document.activeElement;
  if (a) a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
}

const vnaValorSelect = (campo) => {
  const v = campo.querySelector('.ng-value-label');
  return v ? v.textContent.trim() : '';
};

// Elige una opción en el ng-select del campo. Verifica que haya quedado elegida.
async function vnaElegirEn(campo, valor, nombre) {
  if (vnaNormalizar(vnaValorSelect(campo)) === vnaNormalizar(valor)) return;
  const input = campo.querySelector('ng-select input');
  if (!input) throw new Error(`"${nombre}" no tiene desplegable`);
  input.focus();
  vnaPulsar(input);
  const opcion = await vnaEsperar(() => vnaOpcionVisible(valor));
  if (!opcion) {
    const vistas = vnaOpciones().slice(0, 6).map((o) => o.textContent.trim()).join(' | ') || 'ninguna';
    vnaCerrarLista();
    throw new Error(`No encuentro la opción "${valor}" en "${nombre}". Opciones: ${vistas}`);
  }
  vnaPulsar(opcion);
  const ok = await vnaEsperar(() => vnaNormalizar(vnaValorSelect(campo)) === vnaNormalizar(valor), 2000);
  if (!ok) throw new Error(`"${nombre}": no quedó elegido "${valor}"`);
  await vnaSleep(250);
}

// Desplegable por etiqueta. esperar=true: el campo puede tardar en aparecer (cascada).
async function vnaElegir(etiqueta, valor, esperar = false) {
  const campo = esperar ? await vnaEsperar(() => vnaCampoOpt(etiqueta)) : vnaCampoOpt(etiqueta);
  if (!campo) throw new Error(`No ${esperar ? 'apareció' : 'encuentro'} el campo "${etiqueta}" (esperaba elegir "${valor}")`);
  await vnaElegirEn(campo, valor, etiqueta);
}

// Casilla por el texto de su etiqueta (<label class="check-single">). Devuelve null si no existe.
function vnaCasilla(texto) {
  const l = vnaEtiquetas().find((x) => x.classList.contains('check-single') && vnaNormalizar(vnaLimpiarTexto(x.textContent)) === vnaNormalizar(texto));
  return l ? l.querySelector('input[type="checkbox"]') : null;
}

async function vnaMarcar(texto) {
  const c = await vnaEsperar(() => vnaCasilla(texto));
  if (!c) throw new Error(`No encuentro la casilla "${texto}"`);
  if (!c.checked) { c.click(); await vnaSleep(300); }
  if (!c.checked) throw new Error(`La casilla "${texto}" no quedó marcada`);
}

function vnaAdjuntarFotos(inputFile, archivos) {
  const dt = new DataTransfer();
  archivos.forEach((f) => dt.items.add(f));
  inputFile.files = dt.files;
  inputFile.dispatchEvent(new Event('change', { bubbles: true }));
}

// ---------- Dirección ----------
const VNA_PALABRAS_VACIAS = ['de', 'del', 'la', 'las', 'el', 'los', 'y'];
const vnaPalabras = (s) => vnaNormalizar(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
const VNA_TIPOS_VIA = ['av', 'avda', 'avenida', 'calle', 'pasaje', 'pje', 'bv', 'bvard', 'boulevard', 'diagonal', 'diag'];
const VNA_ABREVIATURAS = { pte: 'presidente', gral: 'general', grl: 'general', tte: 'teniente', dr: 'doctor', cnel: 'coronel',
  ing: 'ingeniero', prof: 'profesor', sgto: 'sargento', cap: 'capitan', san: 'san', sta: 'santa' };
const vnaClaves = (s) => vnaPalabras(s)
  .map((w) => VNA_ABREVIATURAS[w] || w)
  .filter((w) => !VNA_TIPOS_VIA.includes(w) && !VNA_PALABRAS_VACIAS.includes(w));

function vnaDistanciaEdicion(a, b) {
  let previa = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const actual = [i];
    for (let j = 1; j <= b.length; j++) {
      actual[j] = Math.min(previa[j] + 1, actual[j - 1] + 1, previa[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previa = actual;
  }
  return previa[b.length];
}

// "Manuel R. Trelles" = "Trelles, Manuel R" = "Manuel Ricardo Trelles": cada palabra de la dirección tiene que
// estar en la sugerencia (una inicial vale por su palabra). Tolerante: un error de una letra en palabras largas.
function vnaCoincideCalle(sugerencia, calle, tolerante = false) {
  const claves = vnaClaves(calle);
  if (!claves.length) return false;
  const palabras = vnaClaves(sugerencia);
  const igual = (t, w) => w === t || (t.length === 1 && w.startsWith(t)) || (w.length === 1 && t.startsWith(w)) ||
    (tolerante && t.length >= 5 && w.length >= 5 && (vnaDistanciaEdicion(t, w) <= 1 ||
      ((w.startsWith(t) || t.startsWith(w)) && Math.abs(t.length - w.length) <= 3)));
  return claves.every((t) => palabras.some((w) => igual(t, w)));
}

// "al 2700" → 2700. Altura que termina en 00: primero la tal cual y, si no aparece, la anterior (2100 → 2099).
function vnaAlturasCandidatas(textoOriginal) {
  // Calle + altura, con o sin espacio ("Lujan3778"), con "al" como palabra ("al 2700") y con texto de más detrás
  // ("Luna 309 colectivo abandonado", "Cruz Osvaldo 3601 3689", "Alvarado 3201 al 3257"): vale la primera altura.
  const m = textoOriginal.match(/^(.*?[^\d\s])(?:\s+al\s+|\s*)(\d+)(?:\s.*)?$/i);
  if (!m) return { calle: textoOriginal.replace(/\s*\d.*$/, '').trim() || textoOriginal, alturas: [] };
  const n = Number(m[2]);
  return { calle: m[1].trim(), alturas: n % 100 === 0 ? [n, n - 1] : [n] };
}

// El buscador no encuentra "Av.Santa fe" pero sí "Av Santa fe".
const vnaNormalizarInicioCalle = (texto) => texto.replace(/^(avenida|avda|av)(\.|\s)\s*/i, 'Av ');
// La base de SISEP no lleva tildes ("Hipolito Yrigoyen", "Belisario Roldan"): escribir la tilde puede dar "ninguna".
const vnaSinTildes = (s) => s.replace(/ñ/g, '\u0001').replace(/Ñ/g, '\u0002').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\u0001/g, 'ñ').replace(/\u0002/g, 'Ñ');
// Muchas calles están sin "Av" ("Bernardo De Irigoyen"): si con "Av" no hay resultados, se prueba sin el tipo de vía.
const vnaSinTipoVia = (s) => s.replace(/^(avenida|avda|av|calle|pasaje|pje|bv|boulevard|diagonal|diag)\.?\s+/i, '');
const vnaPegadas = (s) => vnaPalabras(vnaSinTipoVia(s)).join('');

function vnaInputDireccion() {
  return document.querySelector('ng-select.buscador-direcciones input') ||
    (vnaCampoOpt('Dirección y altura') || document).querySelector('ng-select input');
}

// Estado de la lista del buscador: 'hay' (sugerencias), 'cargando' ("Buscando…"), 'vacio' ("Sin resultados") o 'nada'.
function vnaEstadoLista() {
  if (vnaOpciones().length) return 'hay';
  const avisos = Array.from(document.querySelectorAll('.ng-dropdown-panel .ng-option, ng-dropdown-panel .ng-option'))
    .filter((o) => o.offsetParent !== null).map((o) => o.textContent);
  if (avisos.some((t) => /buscando/i.test(t))) return 'cargando';
  if (avisos.some((t) => /sin resultados/i.test(t))) return 'vacio';
  return 'nada';
}

// Espera la respuesta del buscador: mientras dice "Buscando…" sigue esperando (hasta maxMs); "Sin resultados" sostenido
// 3 s es una respuesta vacía; sin ningún indicio durante 9 s, se da por no respondido. Devuelve el estado final.
async function vnaEsperarSugerencias(maxMs = 20000) {
  const t0 = Date.now();
  let vacioDesde = 0;
  let vioCargando = false;
  while (Date.now() - t0 < maxMs) {
    const e = vnaEstadoLista();
    if (e === 'hay') { await vnaSleep(600); return 'hay'; }
    if (e === 'cargando') vioCargando = true;
    if (e === 'vacio') {
      vacioDesde = vacioDesde || Date.now();
      if (Date.now() - vacioDesde > 3000) return 'vacio';
    } else vacioDesde = 0;
    if (e === 'nada' && !vioCargando && Date.now() - t0 > 9000) return 'nada';
    await vnaSleep(150);
  }
  return 'agotado';
}

// Escribe la dirección y elige la sugerencia que tiene el nombre de la calle y la altura. Lanza si no la encuentra.
// Prueba: con y sin "Av"; la altura tal cual y (si termina en 00) la anterior; tolerando un error de una letra o un plural;
// y al final solo con la primera palabra de la calle y la altura ("Concepcion 4100"), por si hay un error de tipeo más adelante.
async function vnaElegirDireccion(input, textoOriginal) {
  const { calle: calleCon, alturas } = vnaAlturasCandidatas(vnaSinTildes(vnaNormalizarInicioCalle(textoOriginal.trim())));
  if (!vnaClaves(calleCon).length) throw new Error(`No se reconoce la calle en "${textoOriginal}"`);
  // Variantes de la calle: tal cual; desde la última "Av/Calle" ("Centro comercial Av Rabanal" → "Av Rabanal"); y sin el tipo de vía.
  const desdeVia = (calleCon.match(/\b(?:av|avda|avenida|calle|pasaje|pje)\b\.?\s+.+$/i) || [''])[0];
  const variantes = [...new Set([calleCon, desdeVia, vnaSinTipoVia(desdeVia || calleCon)]
    .map((v) => v.trim()).filter((v) => v && vnaClaves(v).length))];
  const listaAlturas = alturas.length ? alturas : [null];
  const coincide = (o, altura, tolerante, variante) => (
    vnaCoincideCalle(o.textContent, variante, tolerante) ||
    // "La fuente" = "Lafuente": mismas letras sin espacios
    (tolerante && vnaPegadas(variante).length >= 6 && vnaPalabras(o.textContent).join('').includes(vnaPegadas(variante)))
  ) && (altura == null || new RegExp('(^|[^0-9])' + altura + '([^0-9]|$)').test(o.textContent));

  const limite = Date.now() + 60000; // tope por dirección
  let probado = calleCon;
  let estado = '';
  let tolerable = null; // primer intento donde solo hubo coincidencia tolerante
  let intentos = 0;
  const escribir = async (texto) => {
    probado = texto;
    intentos++;
    input.focus();
    vnaSetValue(input, texto);
    estado = await vnaEsperarSugerencias(intentos === 1 ? 20000 : 12000);
  };
  const intentar = async (variante, altura) => {
    await escribir(altura != null ? `${variante} ${altura}` : variante);
    const o = vnaOpciones().find((x) => coincide(x, altura, false, variante));
    if (o) return o;
    if (!tolerable && vnaOpciones().some((x) => coincide(x, altura, true, variante))) tolerable = { variante, altura };
    return null;
  };
  let sugerencia = null;
  for (const variante of variantes) {
    for (const altura of listaAlturas) {
      if (Date.now() > limite) break;
      sugerencia = await intentar(variante, altura);
      if (sugerencia) break;
    }
    if (sugerencia) break;
  }
  if (!sugerencia && tolerable) {
    await escribir(tolerable.altura != null ? `${tolerable.variante} ${tolerable.altura}` : tolerable.variante);
    sugerencia = vnaOpciones().find((x) => coincide(x, tolerable.altura, true, tolerable.variante)) || null;
  }
  // Respaldo: solo la primera palabra de la calle + altura; vale si la sugerencia coincide tolerando errores.
  const palabras = calleCon.split(/\s+/).filter((w) => vnaClaves(w).length);
  if (!sugerencia && alturas.length && palabras.length >= 2 && Date.now() < limite) {
    for (const altura of listaAlturas) {
      await escribir(`${palabras[0]} ${altura}`);
      sugerencia = vnaOpciones().find((x) => coincide(x, altura, true, calleCon)) || null;
      if (sugerencia || Date.now() > limite) break;
    }
  }
  if (!sugerencia) {
    const vistas = vnaOpciones().slice(0, 5).map((o) => o.textContent.trim()).join(' | ') || 'ninguna';
    const respuesta = { vacio: 'SISEP respondió "Sin resultados"', nada: 'sin respuesta del buscador', agotado: 'el buscador no terminó de responder', hay: 'con sugerencias' }[estado] || '';
    throw new Error(`Ninguna sugerencia de dirección coincide con "${probado}". Sugerencias: ${vistas}. [${intentos} intentos; ${respuesta}]`);
  }
  const elegido = sugerencia.textContent.trim();
  vnaPulsar(sugerencia);
  await vnaSleep(400);
  return elegido;
}

// ---------- Mapa fila → formulario ----------
// En el formulario, la patrulla es un subnivel "Patrulla"; "Patrulla 4 AM" se identifica por el Turno.
const vnaSubnivelForm = (s) => (s === 'Patrulla 4 AM' ? 'Patrulla' : s);

// Marca la casilla (reintenta hasta 3 veces). Con SIN INCIDENCIAS, el formulario debe ocultar "¿Se identifica al infractor?".
async function vnaAsegurarCasilla(texto) {
  const infractorVisible = () => !!vnaCampoOpt('¿Se identifica al infractor?');
  let c = null;
  for (let i = 0; i < 3; i++) {
    c = vnaCasilla(texto);
    if (!c) break;
    if (!c.checked) {
      c.click();
    } else if (texto === 'SIN INCIDENCIAS' && infractorVisible()) {
      // Se ve tildada pero el formulario no la registró (siguen visibles infractor y acciones): destildar y volver a tildar.
      c.click();
      await vnaSleep(500);
      c = vnaCasilla(texto);
      if (c && !c.checked) c.click();
    }
    await vnaSleep(700);
    c = vnaCasilla(texto);
    if (c && c.checked && (texto !== 'SIN INCIDENCIAS' || !infractorVisible())) break;
  }
  const marcada = !!(c && c.checked);
  const visible = infractorVisible();
  return { ok: marcada && (texto !== 'SIN INCIDENCIAS' || !visible), marcada, infractorVisible: visible };
}

// Carga una fila en el formulario abierto. La dirección va al final: si SISEP no la encuentra, el resto ya está
// cargado y se devuelve un aviso (no falla): se completa a mano y se sigue.
// Devuelve { direccion, aviso, resumen }.
async function vnaCargarFila(fila, archivosPorNombre) {
  if (!vnaForm()) throw new Error('No está abierto el formulario de VNA');

  vnaSetValue(vnaCampo('Fecha').querySelector('input[type="date"]'), vnaFechaISO(fila.fecha));
  vnaSetValue(vnaCampo('Horario del procedimiento').querySelector('input[type="time"]'), vnaHoraHHMM(fila.fecha));
  if (fila.turno) await vnaElegir('Turno', fila.turno);

  await vnaElegir('Operativo', fila.operativo);
  if (fila.operativo === 'Venta ilegal') {
    const sub = vnaSubnivelForm(fila.subnivel);
    await vnaElegir('Venta ilegal', sub, true);
    if (sub === 'Polígono') await vnaElegir('Polígono', fila.zona, true);
  } else {
    await vnaElegir(fila.operativo, fila.zona, true); // Evento masivo / Partido de fútbol: el desplegable se llama igual
  }

  // Policía: NINGUNO viene marcado. ¿Se origina en un reclamo?: NO salvo que la fila diga otra cosa.
  await vnaElegir('¿Se origina en un reclamo?', 'NO');

  // Relevamiento: casilla según la subclasificación (Sin incidencias oculta infractor y acciones).
  const casilla = VNA_ENCONTRADO[fila.subclasif];
  if (!casilla) throw new Error(`Sin casilla de "¿Qué encontré?" para "${fila.subclasif}"`);
  await vnaMarcar(casilla);

  if (fila.fotos.length) {
    const etiqueta = vnaEtiquetas().find((l) => vnaEsEtiqueta(l, 'Galería'));
    const input = etiqueta && etiqueta.querySelector('input[type="file"]');
    if (!input) throw new Error('No encuentro el botón Galería de fotos');
    const archivos = fila.fotos.map((n) => archivosPorNombre.get(n.toLowerCase()));
    vnaAdjuntarFotos(input, archivos);
    await vnaSleep(600 + 150 * archivos.length);
  }

  let direccion;
  let aviso = '';
  try {
    const input = vnaInputDireccion();
    if (!input) throw new Error('No encuentro el buscador de direcciones');
    direccion = await vnaElegirDireccion(input, fila.direccion);
  } catch (e) {
    vnaCerrarLista();
    direccion = `(sin cargar) ${fila.direccion}`;
    aviso = `Dirección sin cargar: ${e.message}. Elegila a mano en "Dirección y altura".`;
  }

  // Control final: marca la casilla y confirma que el formulario ocultó infractor y acciones (señal de que la tomó).
  // Sin eso quedan visibles campos obligatorios que esta carga no completa. Reintenta: el formulario puede
  // desmarcarla al subir fotos o al elegir la dirección.
  const estado = await vnaAsegurarCasilla(casilla);
  if (!estado.ok) {
    aviso += (aviso ? ' ' : '') + (estado.marcada
      ? `La casilla "${casilla}" quedó marcada pero el formulario sigue mostrando infractor y acciones: revisá a mano.`
      : `La casilla "${casilla}" no quedó marcada: marcala a mano.`);
  }

  const resumen = [
    `Turno: ${vnaValorSelect(vnaCampoOpt('Turno') || document) || '—'}`,
    `Operativo: ${vnaValorSelect(vnaCampoOpt('Operativo') || document) || '—'}` + (fila.zona ? ` / ${fila.zona}` : ''),
    `Qué encontré: ${casilla} ${estado.marcada ? '✓ marcada' : '✗ sin marcar'}`,
    `Infractor y acciones: ${estado.infractorVisible ? '✗ visibles (pide datos)' : '✓ ocultos'}`,
    `Fotos: ${fila.fotos.length} enviadas`,
  ].join('\n');
  return { direccion, aviso, resumen };
}

// Solo guarda borrador si la casilla está marcada. Nunca pulsa "Enviar".
async function vnaGuardarBorrador() {
  const buscar = () => Array.from(document.querySelectorAll('button'))
    .find((b) => b.offsetParent !== null && b.textContent.includes('Guardar borrador'));
  const boton = await vnaEsperar(() => {
    const b = buscar();
    return b && !b.disabled ? b : null;
  });
  if (!boton) {
    throw new Error(buscar() ? 'El botón "Guardar borrador" está deshabilitado' : 'No encuentro el botón "Guardar borrador"');
  }
  boton.click();
}

// Envía el reporte (carga real). Solo se llama si el usuario tildó "Enviar" en el panel.
async function vnaEnviar() {
  const buscar = () => Array.from(document.querySelectorAll('button'))
    .filter((b) => b.offsetParent !== null && vnaEsEtiqueta(b, 'Enviar')).pop() || null;
  const boton = await vnaEsperar(() => {
    const b = buscar();
    return b && !b.disabled ? b : null;
  });
  if (!boton) {
    throw new Error(buscar() ? 'El botón "Enviar" está deshabilitado' : 'No encuentro el botón "Enviar"');
  }
  boton.click();
}
