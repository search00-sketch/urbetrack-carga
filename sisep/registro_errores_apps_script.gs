// Registro de errores de la carga SISEP VNA (versión por secciones), para seguimiento en Google Drive.
//
// Cómo ponerlo en marcha (una sola vez):
// 1. Abrí la planilla "Errores VNA v4" (hoja "Errores").
// 2. Extensiones > Apps Script. Borrá el contenido y pegá este archivo. Guardá.
// 3. Implementar > Nueva implementación > Tipo: Aplicación web.
//    Ejecutar como: Yo.   Quién tiene acceso: Cualquier persona.   Implementar (y autorizar).
// 4. Copiá la URL de la aplicación web.
// 5. En SISEP, en el panel de carga: botón "📄 Registro de errores" y pegá la URL. Manda una fila de prueba.
//    No hace falta recompilar el script: la URL queda guardada en ese navegador.
//
// Cada error agrega una fila. "Estado" (Pendiente / En revisión / Resuelto) y "Comentario" se completan a mano.

const NOMBRE_HOJA = 'Errores';
const ENCABEZADOS = ['Registrado', 'Versión', 'Reporte', 'Fecha del reporte', 'Turno', 'Operativo', 'Zona',
  'Qué encontré', 'Dirección', 'Etapa', 'Error', 'Estado', 'Comentario'];

function doPost(e) {
  const datos = JSON.parse(e.postData.contents);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const hoja = ss.getSheetByName(NOMBRE_HOJA) || ss.insertSheet(NOMBRE_HOJA);
    if (hoja.getLastRow() === 0) {
      hoja.appendRow(ENCABEZADOS);
      hoja.setFrozenRows(1);
    }
    hoja.appendRow([new Date(), datos.version, datos.id, datos.fechaReporte, datos.turno, datos.operativo, datos.zona,
      datos.encontrado, datos.direccion, datos.etapa, datos.error, datos.etapa === 'Prueba' ? 'Resuelto' : 'Pendiente', '']);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

// Abrir la URL en el navegador responde "ok": sirve para comprobar que la implementación está activa.
function doGet() {
  return ContentService.createTextOutput('ok');
}

// Prueba desde el editor: elegí "probar" en el desplegable de funciones y tocá Ejecutar.
// (No ejecutes doPost a mano: necesita un envío real y falla con "reading 'postData'".)
// Agrega una fila de prueba y, la primera vez, pide la autorización de la planilla.
function probar() {
  const r = doPost({ postData: { contents: JSON.stringify({
    version: 'prueba', id: '0', fechaReporte: '', turno: '', operativo: 'PRUEBA', zona: '', encontrado: '',
    direccion: 'Prueba desde el editor', etapa: 'Prueba', error: 'Prueba de conexión desde el editor de Apps Script',
  }) } });
  Logger.log(r.getContent());
}
