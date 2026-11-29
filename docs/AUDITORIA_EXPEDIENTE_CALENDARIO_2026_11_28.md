# Revisión de expediente y calendario — 28 de noviembre de 2026

## Cambios publicados en esta revisión

- Mi expediente muestra los datos de la cuenta y los documentos que necesita ese tipo de usuario. Se retiró el número de versión de la pantalla y se aclaró qué ocurre al enviar.
- Si la verificación sigue vigente se muestran el estado y los documentos, sin ofrecer un envío que el servidor rechazaría por duplicado.
- El selector de archivos muestra “Elegir PDF”. La confirmación de archivo adjunto y los errores al enviar aparecen en una ventana centrada. El aviso indica si falta completar el expediente o si falló el envío.
- Los errores generales al crear solicitudes de eventos y al resolverlas usan el mismo aviso. Los mensajes de carga y el estado permanente de un expediente permanecen junto a su contenido.
- El calendario oficial puede consultarse y descargarse desde Mi expediente y desde la configuración del calendario de revisión. La vista previa se obtuvo del PDF original, sin recrearlo.
- Durante el receso se informa la fecha de inicio del siguiente periodo; ya no se pide configurar un periodo que sí está registrado.

## Fechas y persistencia

Fuente: https://www.ipn.mx/assets/files/website/docs/inicio/calendarioipn-escolarizada.pdf

El PDF recibido coincide con el oficial. SHA-256: `41fbef1614205ed61440fb8723512a92f19ad69bdea5e636ec336cc98153c094`.

El periodo 27/1 comprende del 24 de agosto al 18 de diciembre de 2026. El periodo 27/2 va del 25 de enero al 22 de junio de 2027. El resumen Markdown recibido indicaba 26 de agosto; se usó la fecha del PDF.

La migración 20 sustituye el periodo provisional si sus expedientes son compatibles, incorpora el siguiente periodo y agrega vacaciones y descansos. Conserva otros días inhábiles registrados. Si las fechas de un periodo existente no coinciden, detiene la operación para revisar su historial. No reprograma eventos ni cancela reservas.

Para otra instalación con conexión PostgreSQL configurada: `npm run db:calendario-ipn`. El comando guarda los plazos existentes antes de incorporar el calendario y ejecuta la comprobación de integridad dentro de una transacción. La instalación de Supabase usada por producción ya recibió estas fechas.

## Comprobaciones realizadas

- Navegador, formulario real conectado a una base local: envío sin motivo, sin PDF y repetición del mismo intento. Se comprobó el aviso centrado y el regreso del foco al botón.
- Pantalla de 390 × 844 y escritorio: formulario, aviso y consulta del calendario. La imagen sirve de vista previa; el PDF original puede abrirse aparte.
- Prueba del calendario en PostgreSQL: Navidad, Semana Santa y 5 de mayo; conservación de plazos previos; repetición de la migración sin duplicar periodos; rechazo de fechas discrepantes.
- Suite PostgreSQL: autorización de recintos entre sesiones, desactivación, bloqueo, mantenimiento, disponibilidad, autorización concurrente y reserva del mismo lugar; expedientes y PDF privados; boletos e ingreso. La prueba nueva del calendario se ejecuta también mediante `npm run test:postgres`.
- Revisión de operaciones que aún tienen una implementación local: cambio de correo, asignación genérica de roles y apertura/cierre manual de inscripciones están ocultos en la interfaz conectada. No se contaron como funciones comprobadas en producción.

## Alcance pendiente

Esta revisión no certifica que todas las combinaciones de pantallas y perfiles estén libres de errores. Falta completar el recorrido manual de todas las rutas, probar cámara y lectura de QR en teléfonos físicos, y comprobar entrega real de correo en bandeja de entrada. El trabajo del correo se mantiene separado porque está en curso con Neon. Los resultados automáticos sobre ingreso y exportaciones no sustituyen esa revisión de dispositivos y archivos reales.
