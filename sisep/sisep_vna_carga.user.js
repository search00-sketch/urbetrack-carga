// ==UserScript==
// @name         SISEP VNA v4 - carga desde Excel de la página (borrador)
// @namespace    local.vna
// @version      2.0.6
// @description  Carga en el formulario VENTA NO AUTORIZADA las filas del Excel exportado por el conversor WhatsApp → SISEP, con las fotos de la carpeta. El panel empieza oculto. Envía solo si se marca ENVIAR (carga real), con confirmación antes de empezar. Si no, revisa cada fila y la guardás a mano.
// @match        https://sisep.seguridadciudad.gob.ar/v3.0/apps/formularios/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js
// @updateURL    https://raw.githubusercontent.com/search00-sketch/urbetrack-carga/main/sisep/sisep_vna_carga.user.js
// @downloadURL  https://raw.githubusercontent.com/search00-sketch/urbetrack-carga/main/sisep/sisep_vna_carga.user.js
// @run-at       document-idle
// ==/UserScript==

(function () {
'use strict';
// ---------- Lógica pura: chat de WhatsApp → filas del formulario (sin DOM ni red) ----------
// Estructura según la hoja MAPA de "DESARROLLO FORMULARIO SISEP.xlsx" (ítems 4, 5, 8, 15, 16 y 18).

// Operativo → subnivel → zona. Clave '' = el operativo no tiene subnivel.
// Patrulla y Patrulla 4 AM son hojas: no piden zona (la comuna la toma el sistema por geolocalización).
// "Otros" (Evento y Partido) abre en el formulario un campo de texto libre que el script todavía no completa.
const VNA_POLIGONOS = ['Avellaneda', 'Once', 'Retiro', 'Caminito', 'San Telmo', 'Corrientes Cultural',
  'Constitución', 'Liniers', 'Barrio Chino', 'Boulevard Cerviño', 'Parque Centenario',
  'Parque Patricios', 'Parque Los Andes', 'Mataderos', 'Florida', 'Plaza Francia', 'Plaza Serrano',
  'Parque 3 de Febrero', 'Parque Saavedra', 'Obelisco', 'Teatros', 'Parque Mujica', 'Plaza Arenales'];
// SISEP muestra las zonas sin el sufijo "Polígono". Si el Excel o el JSON lo traen, se quita.
const vnaZonaSISEP = (z) => String(z || '').replace(/\s*pol[ií]gono$/i, '').trim();

const VNA_MAPA = {
  'Venta ilegal': {
    'Polígono': VNA_POLIGONOS,
    'Patrulla': [],
    'Patrulla 4 AM': [],
  },
  'Evento masivo': {
    '': ['Argentinos Juniors Estadio', 'Boca Juniors Estadio', 'River Plate Estadio', 'Campo Argentino de Polo',
      'Ferro Estadio', 'Huracán Estadio', 'Luna Park', 'Movistar Arena', 'All Boys Estadio', 'Parque de la Ciudad',
      'Riestra Estadio', 'San Lorenzo Estadio', 'Teatro de Flores', 'Vélez Sarsfield Estadio', 'Parque Roca',
      'La Rural', 'Parque Sarmiento', 'Microcentro', 'Otros'],
  },
  'Partido de fútbol': {
    '': ['Argentinos Juniors Estadio', 'Boca Juniors Estadio', 'River Plate Estadio', 'Ferro Estadio',
      'Huracán Estadio', 'All Boys Estadio', 'Riestra Estadio', 'San Lorenzo Estadio', 'Vélez Sarsfield Estadio', 'Otros'],
  },
};
const VNA_SUBNIVELES = ['Polígono', 'Patrulla', 'Patrulla 4 AM'];
const VNA_TIPOS = ['Secuestro', 'No secuestro', 'Acta de intimación'];
// Campo Turno del formulario (se completa igual en todas las filas del chat, salvo que se cambie en el Excel).
const VNA_TURNOS = ['Turno mañana', 'Turno tarde', 'Turno noche', 'Turno diurno SADOFE', 'Turno nocturno SADOFE', 'Patrulla 4 AM'];
const VNA_MAX_FOTOS = 30;

// Opciones de "¿Qué encontré?" del formulario de SISEP, en el orden de la pantalla.
const VNA_ENCONTRADO_LISTA = ['SIN INCIDENCIAS', 'MANTERO', 'PARRILLA', 'PUESTO SIN PERMISO', 'PUESTO CON PERMISO',
  'VENDEDOR AMBULANTE', 'ARTESANO', 'COMERCIO', 'COMIDA ARTESANAL', 'CARRO CARTONERO', 'FOOD TRUCK'];
// Clasificación de servicio con subclasificación. Solo se usa Relevamiento desde el chat.
// FOOD TRUCK (conexión) tiene un tercer nivel que el script no completa.
const VNA_SUBCLASIFICACION = {
  'Relevamiento': VNA_ENCONTRADO_LISTA,
  // Evento y Partido (No secuestro): el desplegable de SISEP se llama "Evento" o "Partido de fútbol".
  'Evento': ['Disuasión', 'Relevamiento sin incidencia'],
};

// Listas para los desplegables del Excel (ítems 4, 5 y 16 de la hoja MAPA).
const VNA_CLASIFICACIONES = ['Agresión', 'Consulta fiscalía', 'Derivado', 'Desalojo', 'Evento', 'Partido de fútbol',
  'Hoja de ruta', 'Punto crónico', 'Reclamo', 'SAME', 'Fuera de operatoria', 'Relevamiento'];
const VNA_ZONAS = [...new Set(Object.values(VNA_MAPA).flatMap((g) => Object.values(g).flat()))];

// Palabras del chat → subclasificación de Relevamiento. Lo que no coincide queda vacío (hay que elegirlo).
const VNA_REGLAS_SUB = [
  [/(sin|libre de) incidencias?/i, 'SIN INCIDENCIAS'],
  [/parrilla/i, 'PARRILLA'],
  [/mantero/i, 'MANTERO'],
  [/comida\s+artesanal/i, 'COMIDA ARTESANAL'],
  [/cartoner/i, 'CARRO CARTONERO'],
  [/vendedor(es)? ambulante|vendedor(es)?\b/i, 'VENDEDOR AMBULANTE'],
  [/food ?truck/i, 'FOOD TRUCK'],
  [/\bcomercios?\b/i, 'COMERCIO'],
  [/artesan/i, 'ARTESANO'],
  [/puesto con permiso/i, 'PUESTO CON PERMISO'],
  [/puesto/i, 'PUESTO SIN PERMISO'],
];

// Evento y Partido: "Disuasión" si el texto lo dice; "Relevamiento sin incidencia" si dice sin incidencias.
function vnaSubEvento(texto) {
  if (/disuas/i.test(texto)) return 'Disuasión';
  if (/sin incidencias?/i.test(texto)) return 'Relevamiento sin incidencia';
  return '';
}

function vnaSubRelevamiento(texto) {
  for (const [re, sub] of VNA_REGLAS_SUB) {
    if (re.test(texto)) return sub;
  }
  return '';
}

const VNA_HORA = '\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s?[ap]\\.?\\s?m\\.?)?';
const VNA_RE_ANDROID = new RegExp('^(\\d{1,2}/\\d{1,2}/\\d{2,4}), (' + VNA_HORA + ') - (.*)$', 'i');
const VNA_RE_IOS = new RegExp('^\\[(\\d{1,2}/\\d{1,2}/\\d{2,4}), (' + VNA_HORA + ')\\] (.*)$', 'i');
const VNA_RE_INVISIBLES = /[‎‏‪-‮⁦-⁩﻿]/g;
const VNA_RE_ADJUNTO = /archivo adjunto|file attached|<adjunto:|<attached:/i;
const VNA_RE_ARCHIVO = /([^\s<>():]+\.[A-Za-z0-9]{2,5})/;
const VNA_RE_RUIDO = /^<?(multimedia omitido|media omitted|mensaje eliminado|se elimin[oó] este mensaje|this message was deleted)/i;
const VNA_RE_EDITADO = /\s*<Se editó este mensaje\.?>/i;
// SISEP guarda el acta como "AS" + dígitos (ej. AS00064576). El chat puede traerla con o sin "AS".
const VNA_RE_ACTA = /\bAS\s?:?\s?(\d{5,})\b/i;
// Formato de SISEP (brief 3.3): sin espacios ni dos puntos, en mayúsculas, con AS delante.
// No se ajusta la cantidad de dígitos: las camadas tienen longitudes distintas (AS0009185, AS36425).
// "as 34648" → "AS34648"; "AS :00053341" → "AS00053341"; "34648" → "AS34648".
function cleanActaNumber(texto) {
  const s = String(texto == null ? '' : texto).toUpperCase().replace(/[\s:]/g, '');
  if (/^AS\d+$/.test(s)) return s;
  if (/^\d{5,}$/.test(s)) return 'AS' + s;
  return s;
}
const VNA_RE_ACTA_SUELTA = /\bacta\s+(?:de\s+)?secuestro:?\s*(\d{5,})\b/i;
const VNA_RE_ARTICULOS = /Art[ií]culos?:\s*(\d+)/i;
const VNA_RE_BULTOS = /Bultos?:\s*(\d+)/i;
const VNA_RE_DIRECCION = /\d|^(av\.?|avenida|calle)\s/i;
// Frases de conversación que a veces quedan como dirección.
const VNA_RE_CONVERSACION = /\b(asistiendo|pasan|fiscaliz\w*|se constata|personal policial|oficiales?|junto al personal)\b/i;
// Subclasificaciones con tercer nivel: el script no lo completa.
// Subclasificación de la tabla → casilla de "¿Qué encontré?".
const VNA_ENCONTRADO = {
  'SIN INCIDENCIAS': 'SIN INCIDENCIAS', 'Relevamiento sin incidencia': 'SIN INCIDENCIAS',
  'MANTERO': 'Mantero', 'PARRILLA': 'Parrilla', 'PUESTO SIN PERMISO': 'Puesto sin permiso',
  'PUESTO CON PERMISO': 'Puesto con permiso', 'VENDEDOR AMBULANTE': 'Vendedor ambulante', 'ARTESANO': 'Artesano',
  'COMERCIO': 'Comercio', 'COMIDA ARTESANAL': 'Comida artesanal', 'CARRO CARTONERO': 'Carro cartonero',
};
const VNA_SUBCLASIFICACION_TERCER_NIVEL = ['FOOD TRUCK'];
const VNA_RE_SIN_INCIDENCIAS = /(sin|libre de) incidencias?/i;
const VNA_RE_EXPLICATIVO = /secuest|dep[oó]sito|descarg/i;
// "Dirección (observación) texto extra" → [dirección, observación, texto extra]
const VNA_RE_PARENTESIS = /^(.*?)\s*\(([^)]*)\)\s*(.*)$/;
const VNA_EXT_IMAGEN = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.gif'];

function vnaFechaHora(fecha, hora, dmy) {
  let [d, m, y] = fecha.split('/').map(Number);
  if (!dmy) { const t = d; d = m; m = t; }
  if (y < 100) y += 2000;
  // iPhone separa la hora del "p. m." con un espacio especial (U+202F): hay que quitar cualquier espacio.
  const h = hora.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, '');
  const mt = h.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(am|pm)?/);
  let hh = Number(mt[1]);
  const mi = Number(mt[2]);
  const ss = Number(mt[3] || 0);
  if (mt[4] === 'pm' && hh < 12) hh += 12;
  if (mt[4] === 'am' && hh === 12) hh = 0;
  return new Date(y, m - 1, d, hh, mi, ss);
}

// Devuelve mensajes de usuario. Las líneas sin encabezado se pegan al mensaje anterior.
function vnaLeerMensajes(texto, dmy = true) {
  const mensajes = [];
  let ultimo = null;
  for (const crudo of texto.replace(/^﻿/, '').split(/\r?\n/)) {
    const linea = crudo.replace(VNA_RE_INVISIBLES, '').replace(/\s+$/, '');
    const m = linea.match(VNA_RE_ANDROID) || linea.match(VNA_RE_IOS);
    if (m) {
      const dt = vnaFechaHora(m[1], m[2], dmy);
      const autor = m[3].match(/^([^:]+?): ([\s\S]*)$/);
      if (autor) {
        ultimo = { dt, remitente: autor[1].trim(), texto: autor[2] };
        mensajes.push(ultimo);
      } else {
        ultimo = null; // mensaje de sistema
      }
    } else if (ultimo) {
      ultimo.texto += '\n' + linea;
    }
  }
  return mensajes;
}

// [nombreArchivo | null, pieDeFoto]
// iPhone escribe el pie en la misma línea, antes del adjunto: "Rivadavia 11600 <adjunto: 0001-PHOTO.jpg>".
function vnaSepararAdjunto(texto) {
  const lineas = texto.split('\n');
  if (!VNA_RE_ADJUNTO.test(lineas[0])) return [null, texto.trim()];
  const enlace = lineas[0].match(/<(?:adjunto|attached):\s*([^\s>]+)[^>]*>?/i);
  const archivo = enlace ? enlace[1] : (lineas[0].match(VNA_RE_ARCHIVO) || [])[1];
  if (!archivo) return [null, texto.trim()];
  const enLinea = lineas[0]
    .replace(enlace ? enlace[0] : archivo, ' ')
    .replace(/archivo adjunto|file attached/gi, ' ')
    .replace(/[<>()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [archivo, [enLinea, ...lineas.slice(1)].filter(Boolean).join('\n').trim()];
}

const vnaLimpiarLinea = (s) => s.replace(/\*/g, '').trim();

// Dirección dentro de un mensaje sin encabezado: "Punto crítico Lugar - Av. X al 1234 - sin incidencias",
// "… Dirección: Av. X 1234 - …", "Acción operativa - Av. X al 2700 - …". Devuelve la dirección normalizada o ''.
function vnaDireccionDeTexto(linea) {
  let candidato = '';
  const dir = linea.match(/direcci[oó]n:\s*(.+)$/i);
  if (dir) {
    candidato = dir[1];
  } else {
    candidato = linea.split(/\s+[-–]\s+/).slice(1)
      .find((p) => /\d|^(av\.?|avenida|calle)\s/i.test(p)) || '';
  }
  if (!candidato) {
    // Sin guiones ni "Dirección:": la dirección es lo último que empieza con Av/Avenida/Calle.
    const re = /\b(av\.?|avenida|calle)\s/gi;
    let ultimo = -1;
    for (let m = re.exec(linea); m; m = re.exec(linea)) ultimo = m.index;
    if (ultimo >= 0) candidato = linea.slice(ultimo);
  }
  if (!candidato) {
    // Sin Av/Calle: el tramo con número, después del último "en" o del último punto ("Dr. Ramón Carrillo. Sanche de Bustamante 2529").
    const tramo = linea.split(/\s+[-–]\s+/).find((p) => /\d/.test(p)) || '';
    // El punto de una abreviatura ("Gral. Paz", "Dr. Ramos") no separa frases.
    candidato = tramo.split(/\s+en\s+/i).pop().split(/(?<!\b(?:gral|dr|dra|pte|tte|cnel|ing|prof|av|avda|sgto|cap|sta|san))\.\s+/i).pop().trim();
  }
  candidato = candidato.split(/\s*[-–]\s*/)[0].replace(/[.;]+$/, '').trim();
  if (!/\d/.test(candidato)) return '';
  return candidato
    .replace(/\s+al\s+(\d+)/i, ' $1') // "Av. Santa Fe al 4200" → "Av. Santa Fe 4200"
    .replace(/^(av|avda|avenida)(\.|\s)\s*/i, 'Av. '); // "Av.Las Heras" y "Avenida X" → "Av. X"
}

// Comentario que sigue a la dirección: "Suarez 122. Sin incidencias." o "Suarez 122 sin incidencias" → "Suarez 122".
// "sin …" corta todo lo que sigue. "bien", "ok" o "normal" solo si están al final: dentro de una frase no son comentario.
const VNA_RE_COMENTARIO_SIN = /(?:[.,;]\s*|\s+)sin\s+(?:incidencias?|novedades?|inconvenientes?|personas?|mercader[ií]as?|secuestros?|cambios?|movimientos?)\b.*$/i;
const VNA_RE_COMENTARIO_FINAL = /(?:[.,;]\s*|\s+)(?:todo\s+(?:bien|ok|normal|tranquilo)|normal|tranquilo|ok|bien)\.?\s*$/i;
// "Las heras 1800 esquina callao" → "Las heras 1800": SISEP solo lleva la calle y la altura.
const VNA_RE_CRUCE = /(?:[.,;]\s*|\s+)(?:esquina|esq)\b\.?.*$/i;
// Número de reclamo / expediente ("S01285661/26"): no es una dirección.
const VNA_RE_RECLAMO = /\b[A-Z]{1,3}\d{6,}\s*\/\s*\d{2,4}\b/gi;

// "Av Saenz 774 Estacion Saenz belgrano sur" → "Av Saenz 774": solo calle y altura.
// Un número seguido de otro número ("Calle 10 3500") o de " de " ("25 de Mayo 500") es parte del nombre de la calle.
function vnaSoloDireccion(d) {
  const re = /\s(\d{1,6})(?=$|[\s,.;)])/g;
  for (let m = re.exec(d); m; m = re.exec(d)) {
    const fin = m.index + m[0].length;
    const resto = d.slice(fin);
    if (/^\s+de\s/i.test(resto) || /^\s+\d/.test(resto)) continue;
    return { direccion: d.slice(0, fin).trim(), resto: resto.replace(/^[\s,.;:()\-–]+/, '').trim() };
  }
  return { direccion: d, resto: '' };
}

const vnaQuitarComentario = (s) => s.replace(VNA_RE_COMENTARIO_SIN, '').replace(VNA_RE_COMENTARIO_FINAL, '')
  .replace(VNA_RE_CRUCE, '').replace(/[.,;]+$/, '').trim();

// Intersección sin altura: "Humboldt y murillo" o "Humboldt esquina Murillo" → "Humboldt y murillo" (así la busca SISEP).
const VNA_RE_CRUCE_SIN_ALTURA = /^([^\d,;()]{3,40}?)\s+(?:y|esquina|esq\.?)\s+([^\d,;()]{3,40}?)\.?$/i;
// Palabras de conversación, con límite de palabra: "Sinclair" o "Buenos" no son comentarios.
const VNA_RE_NO_ES_CALLE = /\b(sin|secuest\w*|operativo|personal|todo|ok|polic[ií]a|gracias|buen)\b/i;
function vnaInterseccion(linea) {
  const m = linea.trim().match(VNA_RE_CRUCE_SIN_ALTURA);
  if (!m) return '';
  const palabras = (s) => s.trim().split(/\s+/).length;
  if (palabras(m[1]) > 4 || palabras(m[2]) > 4) return '';
  if (VNA_RE_NO_ES_CALLE.test(linea)) return '';
  return `${m[1].trim()} y ${m[2].trim()}`;
}

// Zona por defecto de un chat de eventos: el estadio que figura en el encabezado del chat ("*MOVISTAR ARENA 05/11/2026*").
function vnaZonaDeEncabezado(textoChat, operativo) {
  return vnaZonaDeTexto(String(textoChat || '').split(/\r?\n/).slice(0, 3).join('\n'), operativo);
}

// Zona de eventos y partidos: el nombre del estadio o cancha que aparece en el texto del reporte.
const VNA_ALIAS_ZONA = {
  'Argentinos Juniors Estadio': ['argentinos'], 'Boca Juniors Estadio': ['boca'], 'River Plate Estadio': ['river'],
  'Campo Argentino de Polo': ['campo argentino', 'polo'], 'Ferro Estadio': ['ferro'], 'Huracán Estadio': ['huracan'],
  'Luna Park': ['luna park'], 'Movistar Arena': ['movistar'], 'All Boys Estadio': ['all boys'],
  'Parque de la Ciudad': ['parque de la ciudad'], 'Riestra Estadio': ['riestra'], 'San Lorenzo Estadio': ['san lorenzo'],
  'Teatro de Flores': ['teatro de flores'], 'Vélez Sarsfield Estadio': ['velez'], 'Parque Roca': ['parque roca'],
  'La Rural': ['la rural'], 'Parque Sarmiento': ['parque sarmiento'], 'Microcentro': ['microcentro'],
};
const vnaSinAcentos = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function vnaZonaDeTexto(texto, operativo) {
  const zonas = (VNA_MAPA[operativo] || {})[''] || [];
  const t = vnaSinAcentos(texto);
  for (const z of zonas) {
    if (z === 'Otros') continue;
    const claves = VNA_ALIAS_ZONA[z] || [vnaSinAcentos(z.replace(/ Estadio$/, ''))];
    if (claves.some((c) => t.includes(c))) return z;
  }
  return '';
}

// Líneas que no son dirección: acta ("As 35677"), comentario ("Sin incidencias") y números sueltos ("6209444").
const vnaEsActa = (l) => /^as\s*:?\s*\d+/i.test(l) || VNA_RE_ACTA.test(l) || VNA_RE_ACTA_SUELTA.test(l);
const vnaEsComentario = (l) => /^(sin incidencias?|sin novedades?|todo bien|ok|normal)\.?$/i.test(l.trim());

// Dirección de un encabezado sin dirección en la misma línea (bloque = hasta 4 líneas siguientes):
// 1) la primera línea con letras y números que no sea acta ni comentario ("Barrio chino" sin números se saltea);
// 2) si no hay ninguna, la línea sin números que va justo antes de un comentario ("Constitución / Centro de trasbordo / Sin incidencias").
function vnaDireccionDeEncabezado(bloque) {
  const conLetrasYNumeros = bloque.find((l) => /[a-záéíóúñ]/i.test(l) && /\d/.test(l) && !vnaEsActa(l) && !vnaEsComentario(l));
  if (conLetrasYNumeros) return conLetrasYNumeros;
  const c = bloque.findIndex((l) => vnaEsComentario(l));
  if (c > 0 && !/\d/.test(bloque[c - 1]) && !vnaEsActa(bloque[c - 1])) return bloque[c - 1];
  return '';
}

// true si después de la dirección no hay ningún comentario (o solo "sin incidencias").
// Se mira solo lo que viene después de la línea de la dirección: lo anterior son lugares o el encabezado.
function vnaSinComentario(texto, direccion) {
  const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  const resto = lineas.length && /^(secuestro|relevamiento)\b/i.test(lineas[0]) ? lineas.slice(1) : lineas;
  const nd = vnaNormalizarTexto(direccion);
  const idx = nd ? resto.findIndex((l) => {
    const nl = vnaNormalizarTexto(l);
    return nl && (nl === nd || nl.includes(nd));
  }) : -1;
  const despues = (idx >= 0 ? resto.slice(idx + 1) : resto)
    .filter((l) => !vnaEsActa(l) && !/^[\d\s]+$/.test(l));
  return despues.every((l) => VNA_RE_SIN_INCIDENCIAS.test(l) || vnaEsComentario(l));
}

// Comentario pegado a la altura: "Ramos Mejía 1430, estación belgrano" o "Av. X 2700 junto al turno tarde"
// → solo la calle y la altura. Sin números no se toca (las intersecciones quedan igual).
const VNA_RE_COMA_COMENTARIO = /^(.*?\d+)\s*[,;]\s+\S.*$/;
const VNA_RE_JUNTO_A = /^(.*?\d+)\s+(?:junto|frente|enfrente|al\s+lado|cerca|a\s+la\s+altura|entre)\b.*$/i;
function vnaCortarComentarioDireccion(s) {
  return s.replace(VNA_RE_COMA_COMENTARIO, '$1').replace(VNA_RE_JUNTO_A, '$1').trim();
}

function vnaClasificar(texto, conFotos) {
  const datos = { tipo: '', clasif: '', direccion: '', observacion: '', acta: '', articulos: '', bultos: '' };
  const limpioConReclamo = texto.replace(VNA_RE_EDITADO, '').trim();
  const reclamos = limpioConReclamo.match(VNA_RE_RECLAMO) || [];
  const limpio = limpioConReclamo.replace(VNA_RE_RECLAMO, ' ').replace(/[ \t]+/g, ' ').trim();
  const lineas = limpio.split('\n').map(vnaLimpiarLinea).filter(Boolean);
  if (reclamos.length) datos.observacion = 'Reclamo ' + [...new Set(reclamos.map((r) => r.replace(/\s+/g, '')))].join(' ');
  if (lineas.length) {
    // El encabezado es la primera línea que empieza con la palabra (sin importar mayúsculas).
    const primera = lineas[0];
    let resto = null;
    if (/^secuestro\b/i.test(primera)) {
      datos.tipo = 'Secuestro';
      resto = primera.replace(/^secuestro\b/i, '').trim();
    } else if (/^relevamiento\b/i.test(primera)) {
      datos.tipo = 'No secuestro';
      datos.clasif = 'Relevamiento';
      resto = primera.replace(/^relevamiento\b/i, '').trim();
    }
    if (resto !== null) {
      if (resto && (/\d/.test(resto) || vnaInterseccion(resto))) datos.direccion = resto;
      else if (resto) datos.direccion = ''; // encabezado sin altura ni cruce: no es una dirección
      else datos.direccion = vnaDireccionDeEncabezado(lineas.slice(1, 5));
    }
  }
  // Con acta de secuestro, o con una línea que dice solo "Secuestro", es un secuestro esté donde esté en el mensaje.
  if (!datos.tipo && (lineas.some((l) => /^secuestro$/i.test(l)) || VNA_RE_ACTA.test(limpio) || VNA_RE_ACTA_SUELTA.test(limpio))) {
    datos.tipo = 'Secuestro';
  }
  if (!datos.tipo && conFotos && VNA_RE_SIN_INCIDENCIAS.test(limpio)) {
    // Foto de control de un punto con "Sin incidencias": es un relevamiento.
    datos.tipo = 'No secuestro';
    datos.clasif = 'Relevamiento';
  }
  if (!datos.direccion) {
    // Sin encabezado: la dirección va después de "Dirección:" o después del lugar, separada por guiones.
    for (const linea of lineas) {
      // Una línea con el número de acta ("As 64527") no es la dirección.
      if (VNA_RE_ACTA.test(linea) || VNA_RE_ACTA_SUELTA.test(linea)) continue;
      const d = vnaDireccionDeTexto(linea);
      if (d) { datos.direccion = d; break; }
    }
  }
  if (!datos.direccion) {
    // Pie de foto que parece dirección (tiene altura o empieza con Av/Calle).
    for (const linea of lineas) {
      // Una línea con el número de acta nunca es la dirección ("AS12345").
      if (VNA_RE_ACTA.test(linea) || VNA_RE_ACTA_SUELTA.test(linea)) continue;
      if (linea.length <= 80 && VNA_RE_DIRECCION.test(linea) && !VNA_RE_EXPLICATIVO.test(linea)) {
        datos.direccion = linea;
        break;
      }
    }
  }
  if (!datos.direccion) {
    // Sin número: una intersección ("Humboldt y murillo") también es dirección.
    for (const linea of lineas) {
      const x = vnaInterseccion(linea);
      if (x) { datos.direccion = x; break; }
    }
  }
  datos.direccion = vnaCortarComentarioDireccion(vnaQuitarComentario(datos.direccion));
  // "Av. Warnes 2175 (estación paternal)": lo de paréntesis es observación.
  const p = datos.direccion.match(VNA_RE_PARENTESIS);
  if (p) {
    datos.direccion = p[1].trim();
    datos.observacion = [datos.observacion, p[2].trim(), p[3].trim()].filter(Boolean).join(' ');
  }
  // Solo calle y altura: lo que sigue ("Estacion Saenz belgrano sur") pasa a la observación.
  const solo = vnaSoloDireccion(datos.direccion);
  datos.direccion = solo.direccion;
  if (solo.resto) datos.observacion = [datos.observacion, solo.resto].filter(Boolean).join(' · ');
  const a = limpio.match(VNA_RE_ACTA) || limpio.match(VNA_RE_ACTA_SUELTA);
  if (a) datos.acta = 'AS' + a[1];
  const ar = limpio.match(VNA_RE_ARTICULOS);
  if (ar) datos.articulos = ar[1];
  const b = limpio.match(VNA_RE_BULTOS);
  if (b) datos.bultos = b[1];
  return datos;
}

// Ráfagas: las fotos de Android ("IMG-20260825-WA0041.jpg") con numeración consecutiva se mandaron juntas y
// el texto (la dirección) puede estar en cualquiera de ellas: la primera, la del medio o la última.
// Devuelve Map mensaje -> texto de su ráfaga (solo si la ráfaga tiene un único texto distinto).
function vnaTextosDeRafaga(mensajes) {
  const porRem = new Map();
  for (const msg of mensajes) {
    const [archivo, pie] = vnaSepararAdjunto(msg.texto);
    const m = archivo && archivo.match(/-WA(\d+)\.[A-Za-z0-9]+$/i);
    if (!m) continue;
    if (!porRem.has(msg.remitente)) porRem.set(msg.remitente, []);
    porRem.get(msg.remitente).push({ msg, n: Number(m[1]), pie: pie.replace(VNA_RE_EDITADO, '').trim() });
  }
  const mapa = new Map();
  const cerrar = (grupo) => {
    const textos = [...new Set(grupo.map((x) => vnaNormalizarTexto(x.pie)).filter(Boolean))];
    if (textos.length !== 1) return; // sin texto (se une al reporte anterior) o con varios (se respeta cada uno)
    const texto = grupo.find((x) => x.pie).pie;
    grupo.forEach((x) => mapa.set(x.msg, texto));
  };
  for (const lista of porRem.values()) {
    const orden = [...lista].sort((a, b) => a.n - b.n);
    let grupo = [];
    orden.forEach((x, i) => {
      if (i && x.n - orden[i - 1].n > 1) { cerrar(grupo); grupo = []; }
      grupo.push(x);
    });
    cerrar(grupo);
  }
  return mapa;
}

// Agrupa mensajes en reportes: las fotos del mismo remitente dentro de la ventana van al reporte abierto.
function vnaAgrupar(mensajes, ventanaMin) {
  const reportes = [];
  const abiertos = new Map(); // remitente -> { rep, dt }
  const ventana = ventanaMin * 60 * 1000;
  const textoRafaga = vnaTextosDeRafaga(mensajes);
  const nuevo = (dt, remitente, texto) => {
    const rep = { id: reportes.length + 1, dt, remitente, texto, fotos: [], videos: [] };
    reportes.push(rep);
    return rep;
  };
  for (const msg of mensajes) {
    const [archivo, pie] = vnaSepararAdjunto(msg.texto);
    const rem = msg.remitente;
    const dt = msg.dt;
    if (archivo === null) {
      if (VNA_RE_RUIDO.test(pie)) continue;
      const texto = pie.replace(VNA_RE_EDITADO, '').trim();
      const ab = abiertos.get(rem);
      // Un mensaje que solo trae el acta ("Acta secuestro 0014612…") va al reporte abierto de la misma persona.
      // Rótulos de fotos ("Durante", "Después") siguen al reporte abierto. Una intersección sin números no es un rótulo.
      const esSoloRotulo = /^(durante|despu[eé]s|antes|previo|posterior|luego)\.?$/i.test(texto);
      if ((VNA_RE_ACTA.test(texto) || VNA_RE_ACTA_SUELTA.test(texto) || esSoloRotulo) && ab && dt - ab.dt <= ventana) {
        ab.rep.texto += '\n' + texto;
        continue;
      }
      const rep = nuevo(dt, rem, texto);
      abiertos.set(rem, { rep, dt });
      continue;
    }
    const ab = abiertos.get(rem);
    const textoFoto = pie.replace(VNA_RE_EDITADO, '').trim() || textoRafaga.get(msg) || '';
    // Otra foto del mismo remitente con el mismo texto (o sin texto) dentro de la ventana: es el mismo reporte.
    const mismoReporte = !!ab && dt - ab.dt <= ventana &&
      (!textoFoto || vnaNormalizarTexto(textoFoto) === vnaNormalizarTexto(ab.rep.texto));
    const rep = mismoReporte ? ab.rep : nuevo(dt, rem, textoFoto);
    abiertos.set(rem, { rep, dt });
    const ext = archivo.slice(archivo.lastIndexOf('.')).toLowerCase();
    if (VNA_EXT_IMAGEN.includes(ext)) rep.fotos.push(archivo);
    else rep.videos.push(archivo);
  }
  return vnaExpandirActas(reportes);
}

// Todas las actas del texto, en orden y sin repetir: "AS64527", "AS0014612"…
function vnaActas(texto) {
  const encontradas = [];
  for (const m of texto.matchAll(new RegExp(VNA_RE_ACTA.source, 'gi'))) encontradas.push([m.index, 'AS' + m[1]]);
  for (const m of texto.matchAll(new RegExp(VNA_RE_ACTA_SUELTA.source, 'gi'))) encontradas.push([m.index, 'AS' + m[1]]);
  const orden = encontradas.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return [...new Set(orden)];
}

// Un reporte con varias actas se separa: una fila por acta, con las mismas fotos.
function vnaExpandirActas(reportes) {
  const salida = [];
  for (const rep of reportes) {
    const actas = vnaActas(rep.texto);
    if (actas.length < 2) { salida.push(rep); continue; }
    for (const acta of actas) salida.push(Object.assign({}, rep, { acta }));
  }
  salida.forEach((r, i) => { r.id = i + 1; });
  return salida;
}

// Turno según el día y la hora del mensaje (los grupos se comparten entre turnos).
// Lun-jue: mañana 07-13, tarde 13-19, noche 19-07 (la madrugada de 01 a 07 se toma como noche).
// Vie, sáb y dom: SADOFE diurno 07-19; SADOFE nocturno 19-07 (la madrugada sigue al día anterior).
// Patrulla 4 AM tiene su propio turno.
function vnaTurnoPorHora(dt, subnivel) {
  if (subnivel === 'Patrulla 4 AM') return 'Patrulla 4 AM';
  const h = dt.getHours() + dt.getMinutes() / 60;
  const dia = dt.getDay(); // 0 domingo … 6 sábado
  // De 00 a 07 todavía es la jornada que empezó el día anterior.
  const inicio = h < 7 ? (dia + 6) % 7 : dia;
  // SADOFE: desde el viernes a las 19 hasta el lunes a las 7.
  // De noche (19 a 07) cuenta la noche que empezó viernes, sábado o domingo; de día, solo sábado y domingo.
  if (h >= 19 || h < 7) return (inicio === 5 || inicio === 6 || inicio === 0) ? 'Turno nocturno SADOFE' : 'Turno noche';
  if (dia === 6 || dia === 0) return 'Turno diurno SADOFE';
  return h < 13 ? 'Turno mañana' : 'Turno tarde';
}

// Texto para comparar: sin mayúsculas, tildes, puntuación ni espacios repetidos.
const vnaNormalizarTexto = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

// Reglas de filas. Devuelve el objeto fila; la zona se completa a mano (solo Polígono).
function vnaPrepararFila(rep, operativo, subnivel) {
  const tieneFotos = rep.fotos.length > 0;
  const d = vnaClasificar(rep.texto, tieneFotos);
  if (rep.acta) d.acta = rep.acta; // reporte con varias actas: esta fila es una de ellas
  let observacion = d.observacion;
  // Foto sin ningún texto: explicativa, no se carga (regla confirmada).
  if (!rep.texto && tieneFotos) observacion = 'Explicativa (foto sin texto)';
  // Foto con dirección y sin encabezado: relevamiento (regla confirmada).
  if (!d.tipo && tieneFotos && d.direccion) {
    d.tipo = 'No secuestro';
    d.clasif = 'Relevamiento';
  }
  // El mensaje dice solo la dirección (sin otro texto): es un control sin incidencias.
  const soloDireccion = tieneFotos && !!d.direccion && vnaNormalizarTexto(rep.texto) === vnaNormalizarTexto(d.direccion);
  if (soloDireccion && (!d.tipo || d.tipo === 'No secuestro')) {
    d.tipo = 'No secuestro';
    d.clasif = 'Relevamiento';
  }
  // Sin dirección no se carga (depósito, explicativas, sin texto).
  // La foto es obligatoria: un reporte sin foto no se carga, aunque tenga dirección y encabezado.
  const incluir = !!d.direccion && tieneFotos;
  if (!tieneFotos && (d.direccion || d.tipo)) observacion = observacion || 'Sin foto (obligatoria): no se carga';
  // Evento y Partido: en No secuestro el desplegable de SISEP se llama como el operativo (clasificación interna "Evento").
  const esEvento = operativo === 'Evento masivo' || operativo === 'Partido de fútbol';
  if (esEvento) d.clasif = d.tipo === 'No secuestro' ? 'Evento' : '';
  // Subclasificación según el texto. Secuestro: en SISEP solo se completa el Nº de acta.
  // Solo dirección: sin incidencias (en eventos, "Relevamiento sin incidencia").
  // Control sin comentario (solo la dirección, o dirección + "sin incidencias"): se asume sin incidencias.
  const sinComentario = tieneFotos && d.tipo === 'No secuestro' && (d.clasif === 'Relevamiento' || d.clasif === 'Evento')
    && !!d.direccion && vnaSinComentario(rep.texto, d.direccion);
  const subclasif = (soloDireccion || sinComentario) && d.tipo === 'No secuestro'
    ? (esEvento ? 'Relevamiento sin incidencia' : 'SIN INCIDENCIAS')
    : d.clasif === 'Evento' ? vnaSubEvento(rep.texto)
    : d.clasif === 'Relevamiento' ? vnaSubRelevamiento(rep.texto) : '';
  return {
    id: rep.id,
    incluir,
    fecha: rep.dt,
    direccion: d.direccion,
    observacion,
    operativo,
    subnivel: incluir && !esEvento ? subnivel : '', // el subnivel es de Venta ilegal: en eventos la cascada es solo la zona
    turno: vnaTurnoPorHora(rep.dt, subnivel),
    zona: vnaZonaDeTexto(rep.texto, operativo),
    necesitaZona: incluir && (operativo === 'Evento masivo' || operativo === 'Partido de fútbol' ||
      (operativo === 'Venta ilegal' && subnivel === 'Polígono')),
    tipo: d.tipo,
    clasif: d.clasif,
    subclasif,
    acta: d.acta,
    articulos: d.articulos,
    bultos: d.bultos,
    fotos: rep.fotos,
    videos: rep.videos,
    remitente: rep.remitente,
    texto: rep.texto,
  };
}

function vnaFechaISO(dt) {
  const p = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}

function vnaHoraHHMM(dt) {
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

// Valida una fila antes de tocar el formulario. nombresFotos: Set de nombres en minúsculas cargados.
function vnaValidarFila(f, nombresFotos) {
  const errores = [];
  const grupo = VNA_MAPA[f.operativo];
  if (!grupo) {
    errores.push(`Operativo inválido: "${f.operativo}"`);
  } else {
    const clave = grupo[''] ? '' : (f.subnivel || '');
    const zonas = grupo[clave];
    if (!zonas) errores.push(`Subnivel inválido para ${f.operativo}: "${f.subnivel}"`);
    else if (zonas.length && !zonas.includes(f.zona)) {
      errores.push(f.zona ? `Zona inválida: "${f.zona}"` : 'Falta la zona');
    }
  }
  if (!VNA_TIPOS.includes(f.tipo)) errores.push(`Tipo de procedimiento inválido: "${f.tipo}"`);
  if (f.turno && !VNA_TURNOS.includes(f.turno)) errores.push(`Turno inválido: "${f.turno}"`);
  if (f.zona === 'Otros') errores.push('"Otros" necesita un campo de texto libre que el script no completa (cargar a mano)');
  // Formulario por secciones: por ahora solo se cargan relevamientos (casilla de "¿Qué encontré?").
  // Las actas (secuestro, intimación) y las acciones piden infractor, precintos y firma: se cargan a mano.
  if (f.tipo === 'Secuestro' || f.tipo === 'Acta de intimación') {
    errores.push(`${f.tipo}: el formulario nuevo pide infractor, precintos y firma; todavía se carga a mano`);
  } else if (f.tipo === 'No secuestro') {
    if (f.clasif !== 'Relevamiento' && f.clasif !== 'Evento') {
      errores.push(f.clasif ? `Clasificación "${f.clasif}": en el formulario nuevo es una acción, se carga a mano` : 'Falta la clasificación de servicio');
    } else if (!VNA_ENCONTRADO[f.subclasif]) {
      errores.push(f.subclasif ? `"${f.subclasif}" no se puede cargar sola (revisar)` : `Falta qué se encontró (${f.clasif})`);
    }
  }
  // Lo que no es una dirección (datos del operativo, texto de conversación, altura 0, o un derivado de tercer nivel)
  // se revisa a mano antes de cargar: no es un error del script.
  if (f.direccion && /^(oficial|of\b|lp\b|legajo|poc\b)/i.test(f.direccion)) errores.push('Parece un dato del operativo, no una dirección: revisar');
  if (f.direccion && VNA_RE_CONVERSACION.test(f.direccion)) errores.push('Parece texto de conversación, no una dirección: revisar');
  if (f.direccion && /\s0\s*$/.test(f.direccion)) errores.push('Altura 0: revisar la dirección');
  if (f.direccion && !/\d/.test(f.direccion) && !vnaInterseccion(f.direccion)) errores.push('Dirección sin altura ni cruce: revisar');
  if (VNA_SUBCLASIFICACION_TERCER_NIVEL.includes(f.subclasif)) errores.push(`${f.subclasif} tiene un tercer nivel que el script no completa: revisar`);
  if (!f.direccion) errores.push('Falta la dirección');
  if (f.fotos.length > VNA_MAX_FOTOS) errores.push(`Más de ${VNA_MAX_FOTOS} fotos (${f.fotos.length})`);
  const faltan = f.fotos.filter((n) => !nombresFotos.has(n.toLowerCase()));
  if (faltan.length) errores.push(`Fotos no cargadas en el panel: ${faltan.join(', ')}`);
  return errores;
}

// ---------- Contrato JSON entre la página de conversión y el script de SISEP ----------
// Versión "vna-filas-v2": incluye la subclasificación.

const VNA_SCHEMA = 'vna-filas-v2';
const VNA_SCHEMAS_ACEPTADOS = ['vna-filas-v1', 'vna-filas-v2'];

function vnaFechaLocalISO(dt) {
  const p = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}T${p(dt.getHours())}:${p(dt.getMinutes())}:00`;
}

// todas: filas de vnaPrepararFila (con zona y tipo ya resueltos en la página)
function vnaFilasAJson(todas, meta) {
  return {
    schema: VNA_SCHEMA,
    generado: new Date().toISOString(),
    chat: meta.chat || '',
    filas: todas.map((f) => ({
      id: f.id,
      incluir: !!f.incluir,
      fecha: vnaFechaLocalISO(f.fecha),
      direccion: f.direccion,
      observacion: f.observacion,
      operativo: f.operativo,
      subnivel: f.subnivel,
      turno: f.turno || '',
      zona: f.zona,
      tipo: f.tipo,
      clasif: f.clasif,
      subclasif: f.subclasif || '',
      acta: f.acta,
      articulos: f.articulos,
      bultos: f.bultos,
      fotos: f.fotos,
      videos: f.videos,
      remitente: f.remitente,
      texto: f.texto,
    })),
  };
}

// Devuelve las filas a cargar (incluir = true) con fecha como Date, listas para vnaCargarFila.
function vnaFilasDesdeJson(obj) {
  if (!obj || !VNA_SCHEMAS_ACEPTADOS.includes(obj.schema) || !Array.isArray(obj.filas)) {
    throw new Error('El archivo no es una exportación de la página (schema inválido)');
  }
  return obj.filas
    .filter((f) => f.incluir)
    .map((f) => Object.assign({}, f, { subclasif: f.subclasif || '', zona: vnaZonaSISEP(f.zona), fecha: new Date(f.fecha) }));
}

// ---------- Registro de errores (para seguimiento en una hoja de Drive) ----------
// Solo datos del reporte, nunca el texto del chat ni el nombre de quien lo envió (el repo es público).
function vnaPayloadError(fila, mensaje, version) {
  const f = fila || {};
  const msg = String(mensaje || '');
  // Etapa: dónde falló, para filtrar la planilla.
  const etapa = /prueba de conexi/i.test(msg) ? 'Prueba'
    : /direcci[oó]n|sugerencia|calle/i.test(msg) ? 'Dirección'
    : /foto|galer/i.test(msg) ? 'Fotos'
    : /corrida se detuvo|no se abri[oó] el formulario/i.test(msg) ? 'Corrida'
    : 'Formulario';
  return {
    version: version || '',
    registrado: new Date().toISOString(),
    id: f.id != null ? String(f.id) : '',
    fechaReporte: Object.prototype.toString.call(f.fecha) === '[object Date]' ? vnaFechaISO(f.fecha) + ' ' + vnaHoraHHMM(f.fecha) : '',
    turno: f.turno || '',
    operativo: f.operativo || '',
    zona: f.zona || '',
    encontrado: f.subclasif || '',
    direccion: f.direccion || '',
    etapa,
    error: msg.slice(0, 300),
  };
}

// ---------- Duplicados de acta ----------

// Línea de CSV separada por ";" con comillas (formato de la grilla de SISEP).
function vnaParsearLineaCsv(linea) {
  const out = [];
  let cur = '';
  let comillas = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (comillas) {
      if (c === '"' && linea[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') comillas = false;
      else cur += c;
    } else if (c === '"') comillas = true;
    else if (c === ';') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

// Actas ya cargadas en SISEP, según la grilla de formularios exportada (CSV).
function vnaActasDeGrillaSISEP(csvTexto) {
  const lineas = String(csvTexto || '').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  if (!lineas.length) return new Set();
  const cabecera = vnaParsearLineaCsv(lineas[0]);
  const col = cabecera.indexOf('Secuestro - Nº de acta de secuestro');
  if (col < 0) throw new Error('La grilla no tiene la columna "Secuestro - Nº de acta de secuestro"');
  const actas = new Set();
  for (const linea of lineas.slice(1)) {
    const acta = cleanActaNumber(vnaParsearLineaCsv(linea)[col]);
    if (acta) actas.add(acta);
  }
  return actas;
}

// Marca como no cargables las filas con acta repetida: ya en SISEP, o repetida dentro del chat.
// Solo se mira la primera aparición de cada acta. Devuelve cuántas filas marcó.
function vnaMarcarDuplicadas(filas, actasSISEP) {
  const vistas = new Set();
  let marcadas = 0;
  for (const f of filas) {
    f.dupMotivo = '';
    if (!f.incluir || f.tipo !== 'Secuestro' || !f.acta) continue;
    if (actasSISEP && actasSISEP.has(f.acta)) { f.dupMotivo = 'el acta ya está en SISEP'; f.incluir = false; marcadas++; }
    else if (vistas.has(f.acta)) { f.dupMotivo = 'acta repetida en el chat'; f.incluir = false; marcadas++; }
    else vistas.add(f.acta);
  }
  return marcadas;
}

// ---------- Excel (hoja "Reportes" exportada por la página) → filas ----------
// objs: filas tal como las lee SheetJS (sheet_to_json). ssf: XLSX.SSF (opcional, para fechas como número).

function vnaTexto(v) {
  return v == null ? '' : String(v).trim();
}

function vnaFechaCelda(v, ssf) {
  if (v instanceof Date) return new Date(v.getFullYear(), v.getMonth(), v.getDate());
  if (typeof v === 'number' && ssf) {
    const d = ssf.parse_date_code(v);
    return new Date(d.y, d.m - 1, d.d);
  }
  const m = vnaTexto(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
}

function vnaHoraCelda(v) {
  if (v instanceof Date) return [v.getHours(), v.getMinutes()];
  if (typeof v === 'number') {
    const total = Math.round((v - Math.floor(v)) * 1440);
    return [Math.floor(total / 60) % 24, total % 60];
  }
  const m = vnaTexto(v).match(/^(\d{1,2}):(\d{2})/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

function vnaSeparar(s) {
  return vnaTexto(s).split(';').map((x) => x.trim()).filter(Boolean);
}

function vnaFilasDesdeHoja(objs, ssf) {
  const filas = [];
  objs.forEach((r) => {
    if (!/^si$/i.test(vnaTexto(r['Incluir']))) return;
    const fecha = vnaFechaCelda(r['Fecha'], ssf);
    const hora = vnaHoraCelda(r['Hora']);
    if (!fecha || !hora) {
      throw new Error(`Reporte ${vnaTexto(r['ID'])}: fecha u hora no válidas (usar dd/mm/aaaa y hh:mm)`);
    }
    fecha.setHours(hora[0], hora[1], 0, 0);
    filas.push({
      id: r['ID'],
      incluir: true,
      fecha,
      direccion: vnaTexto(r['Dirección']),
      observacion: vnaTexto(r['Observación']),
      operativo: vnaTexto(r['Operativo']),
      subnivel: vnaTexto(r['Subnivel']),
      turno: vnaTexto(r['Turno']),
      zona: vnaZonaSISEP(vnaTexto(r['Zona'])),
      tipo: vnaTexto(r['Tipo de procedimiento']),
      clasif: vnaTexto(r['Clasificación de servicio']),
      subclasif: vnaTexto(r['Subclasificación']),
      acta: cleanActaNumber(vnaTexto(r['Nº de acta de secuestro'])),
      articulos: vnaTexto(r['Artículos']),
      bultos: vnaTexto(r['Bultos']),
      fotos: vnaSeparar(r['Fotos']),
      videos: vnaSeparar(r['Videos (no se cargan)']),
      remitente: vnaTexto(r['Remitente']),
      texto: vnaTexto(r['Texto']),
    });
  });
  return filas;
}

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

// ---------- Panel en SISEP: carga el JSON de la página de conversión + la carpeta de fotos ----------

// Página de conversión (texto del chat → Excel / JSON).
const VNA_URL_CONVERSOR = 'https://search00-sketch.github.io/urbetrack-carga/sisep/docs/';

// Filas ya cargadas en este navegador: no se vuelven a cargar hasta tocar "Olvidar cargadas".
const VNA_LS_CARGADAS = 'vna_cargadas_v1';

const VNA_VERSION = '2.0.6';
// Apps Script que escribe cada error en una hoja de Drive (ver registro_errores_apps_script.gs).
// Por defecto usa la planilla compartida; desde el panel ("Registro de errores") se puede cambiar o desactivar.
const VNA_LS_REGISTRO = 'vna_url_registro_v2';
// Planilla "Errores VNA v4". Cada navegador puede cambiarla desde el panel; escribir "off" desactiva el registro.
const VNA_URL_REGISTRO = 'https://script.google.com/macros/s/AKfycbwGoar6jW-8vtjhXB5sTK5GzCfuozXmGVN_d74KCPrWRsfKMAskmwxW-bNZIU3gqXht/exec';
const vnaUrlRegistro = () => {
  let v = null;
  try { v = localStorage.getItem(VNA_LS_REGISTRO); } catch (e) { /* sin almacenamiento */ }
  if (v === null || v === '') return VNA_URL_REGISTRO;
  return /^https:/i.test(v) ? v : '';
};

// Envía el error al registro. No bloquea la carga: si falla la red, el error igual queda en el panel.
function vnaRegistrarError(fila, mensaje) {
  const url = vnaUrlRegistro();
  if (!url) return;
  // El mismo error de la misma fila no se registra dos veces desde este navegador.
  const clave = [fila && fila.fecha ? String(fila.fecha) : '', fila && fila.direccion || '', mensaje].join('|');
  let vistos = [];
  try { vistos = JSON.parse(localStorage.getItem('vna_errores_enviados_v1') || '[]'); } catch (e) { vistos = []; }
  if (vistos.includes(clave)) return;
  vistos = [...vistos.slice(-299), clave];
  try { localStorage.setItem('vna_errores_enviados_v1', JSON.stringify(vistos)); } catch (e) { /* sin almacenamiento */ }
  try {
    fetch(url, { method: 'POST', mode: 'no-cors', body: JSON.stringify(vnaPayloadError(fila, mensaje, VNA_VERSION)) })
      .catch(() => {});
  } catch (e) { /* sin registro */ }
}

function vnaLeerCargadas() {
  try { return new Set(JSON.parse(localStorage.getItem(VNA_LS_CARGADAS) || '[]')); } catch (e) { return new Set(); }
}

function vnaGuardarCargadas(conjunto) {
  try { localStorage.setItem(VNA_LS_CARGADAS, JSON.stringify([...conjunto])); } catch (e) { /* sin almacenamiento: se pierde al recargar */ }
}

// Actas guardadas o enviadas desde este navegador. Se registran apenas se toca Enviar,
// para que un error o un "Reintentar" posterior no vuelva a cargar la misma acta.
const VNA_LS_ACTAS = 'vna_actas_v1';

function vnaLeerActas() {
  try { return new Set(JSON.parse(localStorage.getItem(VNA_LS_ACTAS) || '[]')); } catch (e) { return new Set(); }
}

function vnaGuardarActas(conjunto) {
  try { localStorage.setItem(VNA_LS_ACTAS, JSON.stringify([...conjunto])); } catch (e) { /* sin almacenamiento */ }
}

function vnaRegistrarActa(acta) {
  if (!acta) return;
  VNA_ESTADO.actas.add(acta);
  vnaGuardarActas(VNA_ESTADO.actas);
}

// Identidad de un reporte: no cambia si se corrige dirección, zona o clasificación en el Excel.
// Si el reporte tiene varias actas, cada fila se distingue por su acta.
const vnaHuella = (f) => [vnaFechaISO(f.fecha), vnaHoraHHMM(f.fecha), f.remitente, f.texto.slice(0, 120),
  ...(vnaActas(f.texto).length > 1 ? [f.acta] : [])].join('|');

const VNA_ESTADO = {
  filas: [],          // filas a cargar (desde el JSON)
  hechas: new Set(),  // ids cargados u omitidos en esta sesión
  cargadas: vnaLeerCargadas(), // huellas de las filas cargadas en este navegador
  actas: vnaLeerActas(),       // actas ya guardadas o enviadas desde este navegador
  omitidas: new Set(), // ids omitidos por el usuario (también están en hechas)
  errores: new Map(), // id -> mensaje del último error de esa fila
  corriendo: false,
  frenar: false,
  gate: null,         // resolución de la pausa "revisar cada fila"
  fotos: new Map(),   // nombre en minúsculas -> File
  nombreJson: '',
};

const vnaEl = (id) => document.getElementById(id);
const vnaPendientes = () => VNA_ESTADO.filas.filter((f) => !VNA_ESTADO.hechas.has(f.id));

function vnaMostrar(texto) {
  const e = vnaEl('vna-estado');
  if (e) e.textContent = texto;
}

const vnaEsc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const VNA_CSS = `
#vna-panel{position:fixed;top:8px;left:8px;width:min(340px,94vw);height:calc(100vh - 16px);min-width:260px;min-height:140px;max-width:98vw;max-height:calc(100vh - 16px);
  resize:both;z-index:99999;overflow:auto;display:none;
  background:#f4f6f3;color:#1c231f;font:13px/1.35 'IBM Plex Sans',system-ui,sans-serif;border-radius:12px;padding:14px;
  box-shadow:0 8px 30px rgba(0,0,0,.35);box-sizing:border-box;border:1px solid #d3d8cd}
@media (prefers-color-scheme: dark){#vna-panel{background:#151b16;color:#e7ede6;border-color:#374035}}
#vna-panel *{box-sizing:border-box}
#vna-panel .eyebrow{text-transform:uppercase;letter-spacing:.09em;font-size:11px;font-weight:600;color:#0f6e5c}
#vna-panel h1{margin:2px 0 8px;font-size:18px;font-weight:700}
#vna-panel .card{background:#fff;border:1px solid #d3d8cd;border-radius:10px;padding:10px;margin-bottom:10px}
@media (prefers-color-scheme: dark){#vna-panel .card{background:#1c231e;border-color:#374035}}
#vna-panel .card h2{margin:0 0 6px;font-size:13px;font-weight:600}
#vna-panel .hint{font-size:11px;color:#8a9689}
#vna-panel .dropzone{border:1.5px dashed #d3d8cd;border-radius:8px;padding:12px;text-align:center;color:#5c6b5e;display:block;cursor:pointer;font-size:12px}
#vna-panel .dropzone:hover{border-color:#0f6e5c;background:#e2f1ec}
#vna-panel .fname{margin-top:4px;font-weight:600;font-size:11.5px;word-break:break-all}
#vna-panel button{font:inherit;font-size:12px;font-weight:600;padding:6px 10px;border-radius:7px;border:1px solid #d3d8cd;background:#eaede6;color:#1c231f;cursor:pointer;margin:2px}
#vna-panel button.primary{background:#0f6e5c;border-color:#0f6e5c;color:#fff}
#vna-panel button.danger{color:#a3352a}
#vna-panel button:disabled{opacity:.45;cursor:not-allowed}
#vna-panel label.check{display:flex;gap:6px;align-items:center;font-size:12px;margin:3px 0}
#vna-panel table{border-collapse:collapse;width:100%;font-size:11.5px}
#vna-panel th{text-align:left;font-size:10px;text-transform:uppercase;color:#5c6b5e;padding:4px;border-bottom:1px solid #d3d8cd}
#vna-panel td{padding:4px;border-bottom:1px solid #d3d8cd;vertical-align:top}
#vna-panel .table-wrap{max-height:max(230px,34vh);overflow:auto;border:1px solid #d3d8cd;border-radius:8px}
#vna-panel .pill{display:inline-block;padding:1px 7px;border-radius:100px;font-size:10px;font-weight:600;border:1px solid transparent}
#vna-panel .pill.ok{background:#e0f3e2;color:#1e6b34;border-color:#b7ddb9}
#vna-panel .pill.warn{background:#fdf1d6;color:#8a5a09;border-color:#f0d693}
#vna-panel .pill.err{background:#fbe4e1;color:#a3352a;border-color:#f0b7af}
#vna-panel pre.estado{margin:0;white-space:pre-wrap;font:12px/1.4 'IBM Plex Mono',monospace;color:#5c6b5e;max-height:140px;overflow:auto}
#vna-panel .pausa{display:none;gap:6px;align-items:center;flex-wrap:wrap;padding:6px;border:1px dashed #0f6e5c;border-radius:8px;background:#e2f1ec}
#vna-panel .cabecera{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px}
#vna-panel.mini{height:auto!important;width:min(260px,94vw)!important;min-height:0;padding:8px;resize:none}
#vna-panel.mini > :not(.cabecera){display:none}
#vna-panel.mini .cabecera{margin-bottom:0}
#vna-panel .cabecera a{font-size:11.5px;font-weight:600;color:#0f6e5c}
#vna-lanzador{position:fixed;left:12px;bottom:12px;z-index:99999;font:600 12px 'IBM Plex Sans',system-ui,sans-serif;
  background:#0f6e5c;color:#fff;border:0;border-radius:999px;padding:8px 14px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.3)}
#vna-lanzador.aviso{background:#a3352a}
`;

function vnaInstalarCss() {
  if (vnaEl('vna-css')) return;
  const s = document.createElement('style');
  s.id = 'vna-css';
  s.textContent = VNA_CSS;
  document.head.appendChild(s);
}

// ---------- Tabla y estado ----------

// [clase, texto, detalle] para la tabla
function vnaEstadoFila(f) {
  if (VNA_ESTADO.omitidas.has(f.id)) return ['warn', 'omitida', VNA_ESTADO.errores.get(f.id) || ''];
  if (VNA_ESTADO.hechas.has(f.id)) return ['ok', 'cargada', ''];
  if (VNA_ESTADO.errores.has(f.id)) return ['err', 'error', VNA_ESTADO.errores.get(f.id)];
  const falta = [];
  if (f.fotos.length && !VNA_ESTADO.fotos.size) falta.push('carpeta de fotos');
  else if (f.fotos.some((n) => !VNA_ESTADO.fotos.has(n.toLowerCase()))) falta.push('fotos');
  if (falta.length) return ['warn', 'falta ' + falta.join(', '), ''];
  return ['ok', 'lista', ''];
}

function vnaRenderTabla() {
  const t = vnaEl('vna-tbody');
  if (!t) return;
  if (!VNA_ESTADO.filas.length) {
    t.innerHTML = '<tr><td colspan="6">Elegí el JSON exportado desde la página.</td></tr>';
  } else {
    t.innerHTML = VNA_ESTADO.filas.map((f, i) => {
      const e = vnaEstadoFila(f);
      const fecha = f.fecha.toLocaleDateString('es-AR') + ' ' + f.fecha.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
      return `<tr><td>${i + 1}</td><td>${vnaEsc(fecha)}</td><td>${vnaEsc(f.direccion)}</td>` +
        `<td>${vnaEsc(f.tipo)}</td><td>${vnaEsc(f.zona)}</td>` +
        `<td><span class="pill ${e[0]}" title="${vnaEsc(e[2])}">${vnaEsc(e[1])}</span></td></tr>`;
    }).join('');
  }
  vnaActualizarBotones();
}

function vnaActualizarBotones() {
  const hay = vnaPendientes().length > 0;
  const libre = !VNA_ESTADO.corriendo;
  const set = (id, v) => { const e = vnaEl(id); if (e) e.disabled = v; };
  set('vna-siguiente', !hay || !libre);
  set('vna-todas', !hay || !libre);
  set('vna-saltar', !hay || !libre);
  set('vna-frenar', !VNA_ESTADO.corriendo);
}

// ---------- Carga ----------

// Abre un formulario nuevo: sale a la lista y vuelve (así se limpia lo que quedó cargado).
async function vnaNuevoFormulario() {
  for (let intento = 1; intento <= 2; intento++) {
    location.hash = '#/app/lista';
    await vnaSleep(intento === 1 ? 800 : 2000);
    location.hash = '#/app/nuevo/37';
    const ok = await vnaEsperar(() => vnaForm() && vnaEtiquetas().length > 3, intento === 1 ? 15000 : 25000);
    if (ok) { await vnaSleep(500); return; }
  }
  throw new Error('No se abrió el formulario nuevo');
}

// Muestra u oculta el panel. Oculto, queda el botón VNA (en rojo si hay algo que revisar).
function vnaMostrarPanel(v) {
  const p = vnaEl('vna-panel');
  const l = vnaEl('vna-lanzador');
  if (p) p.style.display = v ? 'block' : 'none';
  if (l) l.style.display = v ? 'none' : 'block';
}

// Pausa la corrida hasta que el usuario elija. conError: ofrece Reintentar y no Continuar.
function vnaPausa(texto, conError = false) {
  return new Promise((ok) => {
    VNA_ESTADO.gate = ok;
    vnaMostrar(texto);
    vnaEl('vna-continuar').style.display = conError ? 'none' : '';
    vnaEl('vna-reintentar').style.display = conError ? '' : 'none';
    vnaEl('vna-hecha').style.display = conError ? '' : 'none';
    vnaEl('vna-pausa').style.display = 'flex';
    vnaMostrarPanel(true); // en la pausa hay que ver los botones
    vnaEl('vna-panel')?.classList.remove('mini'); // y el panel no puede quedar minimizado
  });
}

function vnaResolverPausa(valor) {
  if (!VNA_ESTADO.gate) return;
  const g = VNA_ESTADO.gate;
  VNA_ESTADO.gate = null;
  vnaEl('vna-pausa').style.display = 'none';
  g(valor);
}

// Carga una fila. Devuelve 'ok', 'omitida' o 'frenada'.
async function vnaUnaFila(fila) {
  const numero = VNA_ESTADO.filas.indexOf(fila) + 1;
  const nombre = `Fila ${numero} de ${VNA_ESTADO.filas.length} (reporte ${fila.id})`;
  const errores = vnaValidarFila(fila, new Set(VNA_ESTADO.fotos.keys()));
  if (errores.length) {
    // Dato faltante o mal cargado en la tabla: no es un error del script, no se registra.
    const e = new Error(`${nombre}: ${errores.join(' | ')}`);
    e.validacion = true;
    throw e;
  }
  if (fila.acta && VNA_ESTADO.actas.has(fila.acta)) {
    throw new Error(`${nombre}: el acta ${fila.acta} ya se guardó o envió desde este navegador. ` +
      'No se vuelve a cargar. Si realmente hay que cargarla, tocá "Olvidar cargadas".');
  }

  vnaMostrar(`${nombre}: cargando…`);
  const { direccion, aviso, resumen } = await vnaCargarFila(fila, VNA_ESTADO.fotos);
  if (aviso) vnaRegistrarError(fila, aviso);

  const enviar = vnaEl('vna-enviar').checked;
  // Sin envío, la revisión es obligatoria: la persona guarda la fila a mano antes de seguir.
  const revisar = vnaEl('vna-revisar').checked || !enviar || !!aviso;
  if (revisar) {
    const paso = enviar ? 'enviar' : 'guardar la fila a mano';
    const v = await vnaPausa(`${nombre}: completada. Dirección: ${direccion}\n` + (resumen ? resumen + '\n' : '') + (aviso ? `⚠ ${aviso}\n` : '') +
      `Revisá y tocá CONTINUAR para ${paso}.`);
    if (v === 'frenar') return 'frenada';
    if (v === 'omitir') { VNA_ESTADO.hechas.add(fila.id); VNA_ESTADO.omitidas.add(fila.id); return 'omitida'; }
  }
  if (enviar) {
    // Si ya lo enviaste vos durante la pausa, el formulario ya no está: no hay nada más que enviar.
    if (vnaForm()) await vnaEnviar();
    vnaRegistrarActa(fila.acta); // registrada antes de cualquier otro paso que pueda fallar
    await vnaSleep(1500);
    // Si SISEP pide una confirmación (botón Confirmar / Aceptar / Sí), se responde a mano antes de seguir.
    const confirmacion = () => Array.from(document.querySelectorAll('button'))
      .some((b) => b.offsetParent !== null && /^(confirmar|aceptar|s[ií])$/i.test(b.textContent.trim()));
    if (confirmacion()) {
      await vnaPausa(`${nombre}: se tocó ENVIAR y SISEP pide confirmación. Confirmala a mano y tocá CONTINUAR.`);
    }
  }
  VNA_ESTADO.hechas.add(fila.id);
  VNA_ESTADO.errores.delete(fila.id);
  VNA_ESTADO.cargadas.add(vnaHuella(fila));
  vnaGuardarCargadas(VNA_ESTADO.cargadas);
  const resultado = enviar ? '\nEnviado.' : '';
  vnaMostrar(`${nombre}: OK\nDirección: ${direccion}${resultado}`);
  return 'ok';
}

// Carga una fila; si falla, la registra y frena la corrida hasta que el usuario decida.
// Devuelve 'ok' | 'omitida' | 'reintentar' | 'frenada'.
async function vnaFilaSegura(fila) {
  try {
    return await vnaUnaFila(fila);
  } catch (e) {
    const numero = VNA_ESTADO.filas.indexOf(fila) + 1;
    VNA_ESTADO.errores.set(fila.id, e.message);
    if (!e.validacion) vnaRegistrarError(fila, e.message);
    // El formulario queda como estaba: podés corregir la fila a mano (dirección, guardar o enviar).
    const v = await vnaPausa(`ERROR en fila ${numero} (reporte ${fila.id}):\n${e.message}\n\n` +
      'Corregila a mano en el formulario y tocá "Lo completé a mano: seguir". ' +
      'Reintentar: vuelve a cargar la fila desde un formulario nuevo (se pierde lo que hayas hecho a mano). ' +
      'Omitir: deja la fila sin cargar. Frenar: corta la corrida.', true);
    if (v === 'hecha') {
      VNA_ESTADO.hechas.add(fila.id);
      VNA_ESTADO.errores.delete(fila.id);
      VNA_ESTADO.cargadas.add(vnaHuella(fila));
      vnaGuardarCargadas(VNA_ESTADO.cargadas);
      return 'ok';
    }
    if (v === 'reintentar') return 'reintentar';
    if (v === 'omitir') {
      VNA_ESTADO.hechas.add(fila.id);
      VNA_ESTADO.omitidas.add(fila.id);
      return 'omitida';
    }
    return 'frenada';
  }
}

async function vnaCorrer(soloUna) {
  if (VNA_ESTADO.corriendo) return;
  if (!vnaPendientes().length) { vnaMostrar('Terminaron las filas.'); return; }
  const cantidad = soloUna ? 1 : vnaPendientes().length;
  const enviar = vnaEl('vna-enviar').checked;
  if (enviar) {
    // Envío real: se pide confirmación aunque sea una sola fila.
    if (!confirm(`ENVÍO REAL: se ENVÍAN ${cantidad} reporte(s) a SISEP. No se puede deshacer desde el script. ¿Seguir?`)) return;
  } else if (!soloUna && !confirm(`Se completan ${cantidad} fila(s) en el formulario ` +
    `sin enviar (revisás y guardás cada una a mano). ¿Seguir?`)) return;

  VNA_ESTADO.corriendo = true;
  VNA_ESTADO.frenar = false;
  vnaActualizarBotones();
  try {
    await vnaNuevoFormulario();
    let fila = vnaPendientes()[0];
    while (fila && !VNA_ESTADO.frenar) {
      const r = await vnaFilaSegura(fila);
      vnaRenderTabla();
      if (r === 'frenada') break;
      if (r === 'reintentar') { await vnaNuevoFormulario(); continue; }
      if (soloUna) break;
      await vnaNuevoFormulario();
      fila = vnaPendientes()[0];
    }
    const conError = VNA_ESTADO.errores.size;
    const resumen = conError ? ` Filas con error: ${conError} (ver la tabla).` : '';
    if (VNA_ESTADO.frenar) vnaMostrar('Corrida frenada. Seguí con "Cargar siguiente fila".' + resumen);
    else if (!vnaPendientes().length) vnaMostrar('Terminaron las filas.' + resumen);
    else vnaMostrar('Corrida terminada.' + resumen);
  } catch (e) {
    vnaEl('vna-lanzador')?.classList.add('aviso'); // el botón VNA queda en rojo aunque el panel esté oculto
    vnaRegistrarError(null, 'La corrida se detuvo: ' + e.message);
    vnaMostrar(`ERROR: ${e.message}\nLa corrida se detuvo. Corregí el formulario y volvé a tocar "Cargar todas".`);
  } finally {
    VNA_ESTADO.corriendo = false;
    VNA_ESTADO.frenar = false;
    vnaResolverPausa('frenar');
    vnaRenderTabla();
  }
}

// ---------- Panel ----------

function vnaCrearPanel() {
  if (vnaEl('vna-panel')) return;
  vnaInstalarCss();
  const p = document.createElement('div');
  p.id = 'vna-panel';
  p.innerHTML =
    '<div class="cabecera"><span class="eyebrow">Venta no autorizada · SISEP</span>' +
      '<span><a href="' + VNA_URL_CONVERSOR + '" target="_blank" rel="noopener">Conversor ↗</a> ' +
      '<button id="vna-comprimir" class="small">Minimizar</button> ' +
      '<button id="vna-ocultar" class="small">Ocultar</button></span></div>' +
    '<h1>Carga desde el Excel <small style="font-size:11px;font-weight:400;opacity:.6">v' + VNA_VERSION + '</small></h1>' +
    '<div class="card"><h2>1 · Excel corregido (o JSON)</h2>' +
      '<input type="file" id="vna-json" accept=".xlsx,.xls,.json" style="width:100%">' +
      '<div class="hint" id="vna-json-nombre"></div></div>' +
    '<div class="card"><h2>2 · Carpeta de fotos</h2>' +
      '<label class="dropzone" for="vna-fotos">Elegí la CARPETA con las fotos del chat<div class="fname" id="vna-fotos-n"></div>' +
      '<input type="file" id="vna-fotos" webkitdirectory multiple style="display:none"></label></div>' +
    '<div class="card"><h2>Filas</h2><div class="table-wrap"><table>' +
      '<thead><tr><th>#</th><th>Fecha</th><th>Dirección</th><th>Tipo</th><th>Zona</th><th>Estado</th></tr></thead>' +
      '<tbody id="vna-tbody"></tbody></table></div></div>' +
    '<div class="card"><h2>Carga en SISEP</h2>' +
      '<label class="check"><input type="checkbox" id="vna-enviar"> ENVIAR (carga real)</label>' +
      '<label class="check"><input type="checkbox" id="vna-revisar"> Revisar cada fila antes de seguir</label>' +
      '<div>' +
        '<button id="vna-siguiente" class="primary" disabled>Cargar siguiente fila</button>' +
        '<button id="vna-todas" class="primary" disabled>Cargar todas</button>' +
        '<button id="vna-saltar" disabled>Saltar fila</button>' +
        '<button id="vna-frenar" class="danger" disabled>Frenar</button></div>' +
      '<div><button id="vna-olvidar" class="danger">Olvidar cargadas (cargar todo de nuevo)</button> ' +
      '<button id="vna-registro">📄 Registro de errores</button></div>' +
      '<div id="vna-pausa" class="pausa"><button id="vna-continuar" class="primary">Continuar</button>' +
        '<button id="vna-hecha" class="primary" style="display:none">Lo completé a mano: seguir</button>' +
        '<button id="vna-reintentar" class="primary" style="display:none">Reintentar fila</button>' +
        '<button id="vna-omitir">Omitir fila</button></div>' +
      '<pre class="estado" id="vna-estado">Elegí el JSON y la carpeta de fotos.</pre></div>';
  document.body.appendChild(p);

  // Botón flotante: el panel empieza oculto para no tapar el formulario.
  const lanzador = document.createElement('button');
  lanzador.id = 'vna-lanzador';
  lanzador.textContent = 'VNA ▸';
  lanzador.addEventListener('click', () => vnaMostrarPanel(true));
  document.body.appendChild(lanzador);
  vnaEl('vna-ocultar').addEventListener('click', () => vnaMostrarPanel(false));

  // Minimizar: deja solo la barra del título. Se recuerda entre cargas; un error o una pausa lo vuelve a abrir.
  const aplicarMini = (v) => {
    vnaEl('vna-panel').classList.toggle('mini', v);
    vnaEl('vna-comprimir').textContent = v ? 'Expandir' : 'Minimizar';
    try { localStorage.setItem('vna_mini_v1', v ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
  };
  vnaEl('vna-comprimir').addEventListener('click', () => aplicarMini(!vnaEl('vna-panel').classList.contains('mini')));
  try { if (localStorage.getItem('vna_mini_v1') === '1') aplicarMini(true); } catch (e) { /* sin almacenamiento */ }

  // Tamaño: se cambia arrastrando la esquina inferior derecha del panel. Se recuerda entre cargas;
  // doble clic en el título lo devuelve al tamaño original.
  const LS_TAM = 'vna_tam_v1';
  const aplicarTam = (w, h) => {
    const ancho = Math.min(Math.max(w, 260), window.innerWidth - 16);
    const alto = Math.min(Math.max(h, 140), window.innerHeight - 16);
    p.style.width = ancho + 'px';
    p.style.height = alto + 'px';
  };
  try {
    const t = JSON.parse(localStorage.getItem(LS_TAM) || 'null');
    if (t && t.w && t.h) aplicarTam(t.w, t.h);
  } catch (e) { /* sin almacenamiento */ }
  let temporizador = null;
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (p.classList.contains('mini') || !p.offsetWidth) return; // minimizado u oculto: no es un tamaño elegido
      clearTimeout(temporizador);
      temporizador = setTimeout(() => {
        try { localStorage.setItem(LS_TAM, JSON.stringify({ w: Math.round(p.offsetWidth), h: Math.round(p.offsetHeight) })); } catch (e) { /* sin almacenamiento */ }
      }, 300);
    }).observe(p);
  }
  p.querySelector('.eyebrow').title = 'Doble clic: tamaño original. Arrastrá la esquina inferior derecha para agrandar o achicar.';
  p.querySelector('.eyebrow').addEventListener('dblclick', () => {
    p.style.width = '';
    p.style.height = '';
    try { localStorage.removeItem(LS_TAM); } catch (e) { /* sin almacenamiento */ }
  });

  vnaEl('vna-json').addEventListener('change', async (ev) => {
    const archivo = ev.target.files[0];
    if (!archivo) return;
    try {
      let filas;
      let chat = '';
      if (/\.json$/i.test(archivo.name)) {
        const obj = JSON.parse(await archivo.text());
        filas = vnaFilasDesdeJson(obj);
        chat = obj.chat || '';
      } else {
        if (typeof XLSX === 'undefined') throw new Error('falta la librería de Excel: instalá el script con Tampermonkey');
        const wb = XLSX.read(await archivo.arrayBuffer(), { type: 'array', cellDates: true });
        const objs = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
        filas = vnaFilasDesdeHoja(objs, XLSX.SSF);
      }
      VNA_ESTADO.filas = filas;
      // Las que ya se cargaron en este navegador quedan como cargadas y no se repiten.
      VNA_ESTADO.hechas = new Set(filas.filter((f) => VNA_ESTADO.cargadas.has(vnaHuella(f))).map((f) => f.id));
      VNA_ESTADO.omitidas = new Set();
      VNA_ESTADO.errores = new Map();
      VNA_ESTADO.nombreJson = archivo.name;
      vnaEl('vna-json-nombre').textContent = `${archivo.name} · ${VNA_ESTADO.filas.length} filas a cargar` +
        (chat ? ` · chat ${chat}` : '');
      vnaMostrar(VNA_ESTADO.filas.length ? 'Listo. Elegí la carpeta de fotos y cargá.' : 'El JSON no tiene filas para cargar.');
      vnaRenderTabla();
    } catch (e) {
      vnaMostrar('No pude leer el JSON: ' + e.message);
    }
  });

  vnaEl('vna-fotos').addEventListener('change', (ev) => {
    VNA_ESTADO.fotos = new Map();
    Array.from(ev.target.files)
      .filter((f) => /\.(jpe?g|png|webp|heic|gif)$/i.test(f.name))
      .forEach((f) => VNA_ESTADO.fotos.set(f.name.toLowerCase(), f));
    vnaEl('vna-fotos-n').textContent = `${VNA_ESTADO.fotos.size} fotos`;
    vnaRenderTabla();
  });

  vnaEl('vna-siguiente').addEventListener('click', () => vnaCorrer(true));
  vnaEl('vna-todas').addEventListener('click', () => vnaCorrer(false));
  vnaEl('vna-saltar').addEventListener('click', () => {
    const f = vnaPendientes()[0];
    if (VNA_ESTADO.corriendo || !f) return;
    VNA_ESTADO.hechas.add(f.id);
    VNA_ESTADO.omitidas.add(f.id);
    vnaMostrar(`Saltada: reporte ${f.id}.`);
    vnaRenderTabla();
  });
  vnaEl('vna-frenar').addEventListener('click', () => {
    VNA_ESTADO.frenar = true;
    vnaResolverPausa('frenar');
    vnaMostrar('Frenando después de la fila en curso…');
  });
  vnaEl('vna-olvidar').addEventListener('click', () => {
    if (VNA_ESTADO.corriendo) return;
    if (!confirm('Se olvidan las filas ya cargadas en este navegador. La próxima carga vuelve a cargar TODAS. ¿Seguir?')) return;
    VNA_ESTADO.cargadas = new Set();
    vnaGuardarCargadas(VNA_ESTADO.cargadas);
    VNA_ESTADO.actas = new Set();
    vnaGuardarActas(VNA_ESTADO.actas);
    VNA_ESTADO.hechas = new Set();
    VNA_ESTADO.omitidas = new Set();
    VNA_ESTADO.errores = new Map();
    vnaMostrar('Se olvidaron las cargadas. "Cargar todas" vuelve a cargar todo.');
    vnaRenderTabla();
  });
  vnaEl('vna-registro').addEventListener('click', () => {
    const actual = vnaUrlRegistro();
    const v = prompt('URL de la aplicación web de Apps Script (planilla de errores).\nVacía = la planilla compartida. "off" = no registrar.', actual);
    if (v === null) return;
    try { localStorage.setItem(VNA_LS_REGISTRO, v.trim() === VNA_URL_REGISTRO ? '' : v.trim()); } catch (e) { /* sin almacenamiento */ }
    if (vnaUrlRegistro()) {
      vnaRegistrarError({ id: 0, operativo: 'PRUEBA', direccion: 'Prueba de conexión' }, 'Prueba de conexión: si ves esta fila en la planilla, el registro funciona.');
      vnaMostrar('Registro configurado. Se envió una fila de prueba a la planilla.');
    } else vnaMostrar('Registro de errores desactivado.');
  });
  vnaEl('vna-continuar').addEventListener('click', () => vnaResolverPausa('continuar'));
  vnaEl('vna-reintentar').addEventListener('click', () => vnaResolverPausa('reintentar'));
  vnaEl('vna-hecha').addEventListener('click', () => vnaResolverPausa('hecha'));
  vnaEl('vna-omitir').addEventListener('click', () => vnaResolverPausa('omitir'));
  vnaRenderTabla();
}

function vnaIniciar() {
  if (!vnaForm() && !location.hash.includes('/app/nuevo/')) return;
  vnaCrearPanel();
}

vnaIniciar();
window.addEventListener('hashchange', vnaIniciar);

})();
