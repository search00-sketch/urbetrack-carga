# Instructivo · Carga automática SISEP · Venta no autorizada

Carga en SISEP los relevamientos de un chat de WhatsApp, con sus fotos, sin tipear fila por fila.
El script completa el formulario y **nunca guarda ni envía por su cuenta** (salvo que tildes "ENVIAR").

## Links

| Qué | Link |
|---|---|
| Tampermonkey (extensión de Chrome) | https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo |
| **Instalar el script de carga** | https://raw.githubusercontent.com/search00-sketch/urbetrack-carga/main/sisep/sisep_vna_carga.user.js |
| **Conversor** (chat → Excel) | https://search00-sketch.github.io/urbetrack-carga/sisep/docs/ |
| Formulario de SISEP (Nueva carga) | https://sisep.seguridadciudad.gob.ar/v3.0/apps/formularios/#/app/nuevo/37 |
| Planilla de errores | https://docs.google.com/spreadsheets/d/10iMNdX0xHCWVb3DUmE6q778TNCUGM_QByC6oZS2_Eoc/edit |
| Código y documentación | https://github.com/search00-sketch/urbetrack-carga/tree/main/sisep |
| Explorador del formulario (solo si cambia SISEP) | https://raw.githubusercontent.com/search00-sketch/urbetrack-carga/main/sisep/sisep_explorador.user.js |

Si el conversor no abre en esa dirección, bajá la carpeta `sisep/docs` del repositorio y abrí `index.html` en Chrome: funciona igual, todo corre en tu navegador.

## 1 · Instalación (una vez por computadora)

1. Instalá **Tampermonkey** desde el link de arriba.
2. En Chrome abrí `chrome://extensions`, entrá a los **Detalles** de Tampermonkey y activá **Permitir scripts de usuario**.
3. Abrí el link **Instalar el script de carga** y tocá **Instalar**.
4. Abrí el formulario de SISEP. Tiene que aparecer el panel "Venta no autorizada · SISEP" a la izquierda (si está oculto, hay un botón **VNA** abajo a la izquierda).

El script se actualiza solo cuando sube la versión. Para forzarlo: Tampermonkey → Userscripts instalados → tocar la fecha de "Última actualización". Si no la encuentra, abrí de nuevo el link de instalación y tocá **Reinstalar**.

## 2 · Convertir el chat

1. En WhatsApp: abrí el chat → **Exportar chat → Incluir archivos multimedia**. Guardá el .zip y **descomprimilo**: queda una carpeta con el .txt y las fotos.
2. Abrí el **conversor** y elegí **la carpeta** (no el .txt). El explorador no muestra archivos al elegir carpetas: es normal.
3. En **Perfil de operativo** elegí Operativo (Venta ilegal, Evento masivo o Partido de fútbol), Subnivel (si es Venta ilegal) y Turno (déjalo en "Automático por horario" salvo que quieras forzarlo).
4. Revisá la tabla de **Reportes**. Podés editar dirección, subclasificación, zona y el resto antes de exportar. Las filas marcadas "Revisar" tienen algo para corregir; las que no tienen dirección o foto no se cargan.
5. Bajá el **Excel (.xlsx)** (o el JSON). Si lo editás a mano, conservá la hoja `Reportes`, los nombres de las columnas y los nombres de las fotos.

Cómo agrupa: las fotos de Android (`IMG-…-WA0041.jpg`) con numeración consecutiva se mandaron juntas y llevan **una sola dirección**, que puede estar en cualquiera de ellas.

Ojo con la fecha y la hora: si subiste todo el lote de golpe, todos los mensajes figuran a la misma hora (la de la subida) y el turno sale igual para todos. Editalos en la tabla o en el Excel si no son esos.

## 3 · Cargar en SISEP

1. Abrí **Nueva carga** (link de arriba). En el panel:
   - **1 · Excel corregido**: elegí el .xlsx (o el JSON).
   - **2 · Carpeta de fotos**: elegí la **misma carpeta del chat**.
2. Dejá tildado **Revisar cada fila antes de seguir** y **sin tildar ENVIAR**.
3. Tocá **Cargar siguiente fila** (probá con una o dos antes de usar **Cargar todas**).
4. El script completa: fecha, horario, turno, operativo y su cascada, reclamo "NO", la casilla de **¿Qué encontré?**, las fotos y, **al final, la dirección**.
5. Queda en pausa. Leé el resumen del panel:
   - `Turno`, `Operativo / zona`
   - `Qué encontré: SIN INCIDENCIAS ✓ marcada`
   - `Infractor y acciones: ✓ ocultos`
   - `Fotos: n enviadas`
6. Revisá el formulario. Tocá **Guardar borrador** en SISEP (lo hacés vos) y después **Continuar** en el panel para pasar a la fila siguiente.

Botones del panel: **Omitir fila** (no la carga), **Saltar fila**, **Frenar** (corta la corrida), **Lo completé a mano: seguir** y **Reintentar fila** (aparecen si hubo error), **Olvidar cargadas** (permite volver a cargar todo).

Con **ENVIAR** tildado, el script envía cada fila después de pedirte confirmación. Es carga real: usalo solo cuando ya probaste con borradores.

### Si la dirección no se encuentra
No frena la carga. La fila queda completa, el panel avisa con ⚠ y elegís la dirección a mano en **Dirección y altura**. Después seguís con **Continuar**.

### Panel
- **Tamaño**: arrastrá la esquina inferior derecha. Se recuerda. Doble clic en el título: tamaño original.
- **Minimizar / Ocultar**: reducen el panel; el botón **VNA** lo vuelve a abrir.
- **📄 Registro de errores**: cambia o desactiva la planilla de errores (ver más abajo).

## 4 · Qué carga hoy y qué queda a mano

| Se carga solo | Se carga a mano (la tabla lo marca "Revisar") |
|---|---|
| Relevamientos: Sin incidencias, Mantero, Parrilla, Puesto con y sin permiso, Vendedor ambulante, Artesano, Comercio, Comida artesanal, Carro cartonero | Actas (secuestro, intimación, comprobación) |
| Operativos Venta ilegal (Polígono o Patrulla), Evento masivo, Partido de fútbol | Infractor y firma, acciones (Desalojo, Derivé a…) |
| Fotos (hasta 30 por fila) | Food truck, zona "Otros", "¿Pasó algo más?" |

## 5 · Registro de errores

Cada error de carga y cada dirección que SISEP no encuentra se anota en la **planilla de errores** (link de arriba), hoja `Errores`:
Registrado, Versión, Reporte, Fecha, Turno, Operativo, Zona, Qué encontré, Dirección, **Etapa** (Dirección, Fotos, Formulario, Corrida), Error, **Estado** y Comentario.
Completá **Estado** (Pendiente / En revisión / Resuelto) y **Comentario** a mano para el seguimiento.

## 6 · Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| "Fotos no cargadas en el panel" | Elegí la carpeta de fotos en el paso 2, la misma del chat. |
| Dirección con ⚠ | Elegila a mano. Si se repite, corregí el texto en el Excel (calle y altura sin texto de más). |
| Siguen visibles "Datos del infractor" y "Acciones" | El resumen dice `✗ visibles`. Marcá "SIN INCIDENCIAS" a mano (destildar y volver a tildar) y avisá. Desde la versión 2.0.3 el script lo reintenta solo. |
| Tampermonkey "no encuentra actualizaciones" | Abrí el link de instalación y tocá **Reinstalar**. |
| Una fila no se carga | Mirá la columna Estado de la tabla; el mensaje dice qué falta (dirección, foto, subclasificación…). |
| Quiero repetir filas ya cargadas | **Olvidar cargadas** en el panel. |

## 7 · Cambios y versión

El panel muestra la versión (`v2.0.4`). El historial de cambios está en los pull requests del repositorio:
https://github.com/search00-sketch/urbetrack-carga/pulls?q=is%3Apr+is%3Amerged
