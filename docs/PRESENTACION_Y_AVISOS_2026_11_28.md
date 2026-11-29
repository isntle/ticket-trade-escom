# Presentación y avisos: revisión del 28 de noviembre

## Accesos y documentos

Se agregaron dos docentes al conjunto compartido. La clave de presentación y la contraseña de las tarjetas se conservan en la configuración privada, fuera de Git.

| Docente | Jefatura | Eventos asignados por área |
| --- | --- | --- |
| Roberto Silva Reyes | Sistemas Computacionales | Conserva sus otros eventos |
| Adriana Vega Campos | Redes y Comunicaciones | Sistemas distribuidos y redes |
| Miguel Ángel Mendoza Torres | Sin jefatura | Software, interfaces y accesibilidad |

Los tres tienen un expediente aprobado para el periodo 27/1. Las tarjetas indican si el docente tiene jefatura. El directorio de Subdirección permite consultar a los tres. El selector de presentación solo incluye las cuentas conocidas de ese conjunto; no usa cuentas personales del directorio ni intenta entrar con una contraseña genérica.

Cada docente tiene su propia ficha de adscripción. Mariana tiene dos PDF distintos: información de la entidad y carta de representación. Carlos tiene un horario del periodo. Son materiales académicos sin firmas, sellos ni validez oficial. Se retiraron el PDF genérico y los textos de semilla que aparecían en academias, mantenimiento, avisos y otros registros de presentación. Los archivos permanecen privados: Subdirección puede consultarlos, una petición sin sesión devuelve 403.

El rechazo del expediente de Luis fue rectificado como corrección solicitada. Se conservó el envío histórico y no se aprobó su identidad automáticamente. Tiene que adjuntar la documentación que corresponda antes de reenviar; el envío previo sigue contando dentro de los tres envíos del periodo.

## Variedad de eventos

Se conservaron las actividades y las reservas. Parte de los eventos quedó bajo los dos nuevos docentes. Hay entrada libre, registro sin asiento y reserva con lugar asignado; actividades de laboratorio con aforos parciales, Sala 14 con 40 lugares seleccionables y actividades de auditorio con cupo parcial. El panel de Liderazgo Femenino del 8 de diciembre usa los 242 lugares del auditorio.

## Avisos y bloqueos

Los resultados de acciones usan la ventana centrada existente: acceso y recuperación de cuenta; confirmación de correo; archivos y cartel; pasos de una actividad; solicitud y resolución; distribución de lugares; reserva y liberación; cambio de recinto; generación e invalidación de boletos especiales; descarga de boleto y reporte; cámara; actualización de avisos; aviso de cupo; bloqueos y mantenimiento.

Los estados persistentes, como una actividad suspendida, y los errores de lectura que necesitan un botón de reintento permanecen junto a sus datos. No se abren ventanas repetidamente por actualizaciones automáticas de disponibilidad.

Bloqueos y mantenimiento tiene filtros con etiquetas, fechas alineadas, estado programado/activo/finalizado, limpieza de filtros y tarjetas legibles. El formulario conserva la revisión previa de afectaciones y el cierre manual. Un mantenimiento que desplazaría actividades autorizadas es rechazado; ese error se muestra centrado. Se conserva un solo botón de regreso.

También se corrigió la matriz informativa de permisos para no ofrecer cambio genérico de roles, restauración de la base, lista de espera o gestión de jefaturas desde un perfil que no tiene esas acciones en la interfaz conectada.

## Repetir la preparación de datos

`npm run presentacion:preparar` verifica el escenario y revierte los cambios al finalizar. `npm run presentacion:preparar -- --aplicar` los conserva. Requiere la conexión PostgreSQL con TLS y `TT_PRESENTACION_PASSWORD`; no se ejecuta al iniciar el servidor ni durante el despliegue. Está limitado a las cuentas compartidas conocidas y al periodo 27/1 vigente. Una ejecución repetida no duplica los expedientes ni los nombramientos y no restablece contraseñas de cuentas existentes.

La adaptación completa a teléfonos y tabletas queda para la siguiente revisión, como pidió Luis.

## Segundo perfil externo

Elena Vargas Cruz, de Nodo Abierto A.C., tiene correo confirmado, dos PDF propios y verificación vigente del periodo 27/1. Puede enviar solicitudes y gestionar los eventos asignados. Mariana se conserva pendiente para mostrar el proceso de revisión. Ambas aparecen en el selector de presentación; la preparación ahora incorpora ocho PDF.

## Alcances comprobados de otros flujos

- Cancelar un evento o actividad registra el aviso para las personas con reserva afectada, intención de asistir, boletos especiales vigentes y personal de acceso asignado. Las cuentas reciben campana; el correo de cuenta requiere dirección confirmada. Los invitados con boleto especial reciben correo en la dirección registrada aunque no tengan cuenta. Se evitan avisos repetidos por tener varios boletos o participar de varias maneras. El enlace del personal lleva a `/staff`.
- “Registrar nuevo usuario” abre un formulario propio de Administración sin cerrar su sesión. Crea una cuenta de estudiante, empleado o externo y envía una invitación para elegir contraseña y confirmar el correo. El enlace dura 24 horas, es de un solo uso y reenviarlo invalida el anterior. No concede jefatura, Administración ni permiso de organizador; el expediente sigue sujeto a revisión.
- Los requisitos de expediente dependen de la afiliación declarada: estudiante, empleado o externo. Tener sesión o correo confirmado no equivale a estar verificado.

Se retiraron las instrucciones antiguas de recuperación que decían que el correo no estaba configurado y ofrecían un código de prueba. El explorador de prototipo, los códigos locales y la acción para cargar eventos de demostración no se muestran con la API conectada. Suspender una cuenta y renovar un enlace privado usan las ventanas de Ticket Trade.

Validación del cierre: 267 pruebas generales aprobadas y 40 pruebas PostgreSQL aprobadas. Incluyen autorización de altas, activación de un solo uso, conservación de la sesión administrativa, reenvío y avisos de cancelación sin duplicados. El formulario administrativo y el reenvío también se comprobaron en el navegador con una base aislada; no se crearon usuarios artificiales en producción para esas comprobaciones.

## Ajustes de navegación y personal de acceso

El alta de usuario usa la misma altura, borde y tipografía que los botones cercanos. El ajuste automático del mapa llega como máximo a 105 %; el zoom manual se conserva. El expediente solo ofrece continuar con la solicitud cuando la cuenta ya está verificada y separa esa acción del calendario. Las tarjetas y el detalle de solicitudes aceptan las rutas internas de sus carteles.

Los cinco eventos privados pueden consultarse desde la cartelera con Administración, Subdirección o la cuenta organizadora. Para compartirlos, el organizador abre su evento y usa “Copiar enlace privado”. El enlace permite consultar; reservar requiere sesión y las validaciones habituales. Es una invitación por enlace, no una lista de correos autorizados: quien lo reciba reenviado puede usarlo. Renovarlo invalida el enlace anterior y conserva las reservas confirmadas.

Administración o el organizador responsable pueden enviar una invitación de personal de acceso al correo de una cuenta activa y confirmada. La persona responde desde Mi perfil. Aceptar asigna el evento y habilita el rol de personal; no concede otros eventos. La respuesta solo se admite para el titular y antes de la primera actividad vigente de un evento publicado. Rechazar no asigna permisos. Administración o el organizador pueden retirarlos.

La cuenta compartida de Andrea tiene asignados Ciberseguridad, Coloquio de Posgrado, Clínica de Diagnóstico y Redes en Práctica. El script `backend/scripts/personal-presentacion.ts` verifica la cuenta y esos cuatro eventos; sin `--aplicar` revierte los cambios. Las asignaciones se conservaron en la base compartida. No modifican horarios: el lector abre 30 minutos antes de cada actividad y cierra al terminar.

La prueba de alta también comprueba invitaciones de personal: autorización para enviar, rechazo de duplicados, listado del titular, bloqueo de respuestas ajenas, aceptación única, aparición del rol y retiro del permiso.

## Distribuciones y seguimiento de solicitudes

Las distribuciones muestran fecha y horario de cada actividad. Se ordenan primero las vigentes o próximas y después las finalizadas, de la más reciente a la más antigua. Se retiró la etiqueta técnica del origen de datos.

La revisión de una solicitud distingue los horarios que ya comenzaron o terminaron: no los anuncia disponibles ni propone alternativas en fechas pasadas. El registro sigue siendo consultable como historial.

“Quitar borrador” usa una confirmación centrada y comprueba titular y versión vigente en el servidor. Una solicitud cancelada sin envío inicial deja de aparecer en la bandeja; también se oculta su evento si sigue en borrador. Los registros relacionados permanecen conservados, y un evento publicado no desaparece por un borrador antiguo descartado. Las solicitudes enviadas y sus resoluciones se mantienen visibles. Las rechazadas muestran el motivo en la tarjeta y en su detalle.

“Registrar usuario” en Administración usa el botón principal guinda con texto blanco. Mantiene el alta por invitación, sin cerrar la sesión administrativa.

Comprobación de estos ajustes: 267 pruebas generales y 43 con PostgreSQL aprobadas, incluidas fechas pasadas, retiro de borrador con autorización y versión, conservación de un evento publicado y visibilidad del motivo de rechazo. Se revisaron las distribuciones, la confirmación y el aviso de fechas pasadas en el navegador con una base aislada.
