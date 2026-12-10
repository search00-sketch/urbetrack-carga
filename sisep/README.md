# SISEP · Venta no autorizada (formulario por secciones, nuevo/37)

Flujo: chat de WhatsApp → página conversora (`docs/index.html`) → JSON → userscript en SISEP.

1. Conversor: elegís la carpeta del chat, revisás la tabla, bajás el JSON.
2. SISEP (Nueva carga, formulario 37): el panel pide el JSON y la carpeta de fotos y completa fila por fila.
   Orden: fecha, horario, turno, operativo (cascada), reclamo NO, casilla de "¿Qué encontré?", fotos y, **al final, la dirección**.
   Si SISEP no encuentra la dirección no se frena: la fila queda completa, el panel avisa y la elegís a mano.
3. Guardás borrador a mano (o tildás Enviar, con confirmación). El script nunca envía por su cuenta.

## Instalación
1. Tampermonkey en Chrome, con "Permitir scripts de usuario" activado en `chrome://extensions`.
2. Abrir `https://raw.githubusercontent.com/search00-sketch/urbetrack-carga/main/sisep/sisep_vna_carga.user.js` e instalar. Se actualiza solo.
3. Conversor: `https://search00-sketch.github.io/urbetrack-carga/sisep/docs/` (GitHub Pages, carpeta `/sisep/docs` de la rama `main`; si Pages sirve solo `/docs`, mover o apuntar la fuente).

## Registro de errores
Cada error de carga y cada dirección que SISEP no encuentra se anota en la planilla **Errores VNA v4**
(`registro_errores_apps_script.gs`, implementado como aplicación web). La URL ya viene en el script;
desde el panel, "📄 Registro de errores", se puede cambiar o escribir `off` para desactivarlo.
Hojas y columnas: Registrado, Versión, Reporte, Fecha, Turno, Operativo, Zona, Qué encontré, Dirección, Etapa, Error, Estado, Comentario.

## Qué carga hoy
Relevamientos: Sin incidencias, Mantero, Parrilla, Puesto con/sin permiso, Vendedor ambulante, Artesano,
Comercio, Comida artesanal, Carro cartonero. Operativos Venta ilegal (Polígono / Patrulla), Evento masivo y Partido de fútbol.

## Pendiente (la fila se marca "revisar" y se carga a mano)
Actas (secuestro, intimación, comprobación), infractor, firma, acciones, Food truck, "Otros", "¿Pasó algo más?".
Falta explorar esas ramas con `sisep_explorador.user.js` (marcando a mano la combinación y tocando "Capturar estado").

## Desarrollo
`node build_userscript.js` arma `sisep_vna_carga.user.js` y copia los módulos a `docs/`.
`vna_form.js` es lo único que depende del HTML de SISEP.
