import 'dotenv/config';
import pg from 'pg';
import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import {hashContrasena} from '../comun/seguridad.js';
import {opciones} from './bd.js';

const docentes = [
  {nombres:'Adriana', primero:'Vega', segundo:'Campos', correo:'tickettradescom+docente-redes@gmail.com', rfc:'VECA850614K92', numero:'110324', academia:'Redes y Comunicaciones', eventos:[1028,1031,1039]},
  {nombres:'Miguel Ángel', primero:'Mendoza', segundo:'Torres', correo:'tickettradescom+docente-software@gmail.com', rfc:'METM880923H71', numero:'110325', academia:null, eventos:[1022,1025,1029,1042]},
];

/** Fichas para exposición académica, sin firmas, sellos ni apariencia de certificación oficial. */
export async function fichaPresentacion(titulo:string, nombre:string, detalles:string[]) {
  const pdf=await PDFDocument.create(); pdf.setTitle(titulo); pdf.setAuthor('Ticket Trade');
  const fuente=await pdf.embedFont(StandardFonts.Helvetica), negrita=await pdf.embedFont(StandardFonts.HelveticaBold);
  const pagina=pdf.addPage([612,792]);
  pagina.drawRectangle({x:0,y:734,width:612,height:58,color:rgb(.48,.075,.17)});
  pagina.drawText('Ticket Trade | Documentación académica',{x:45,y:756,size:15,font:negrita,color:rgb(1,1,1)});
  let y=685;
  const escribir=(texto:string,size=11,bold=false)=>{const palabras=texto.split(' ');let linea='';for(const palabra of palabras){const siguiente=(linea?linea+' ':'')+palabra;if(fuente.widthOfTextAtSize(siguiente,size)>516){pagina.drawText(linea,{x:48,y,size,font:bold?negrita:fuente,color:rgb(.15,.15,.15)});y-=size+9;linea=palabra;}else linea=siguiente;}if(linea){pagina.drawText(linea,{x:48,y,size,font:bold?negrita:fuente,color:rgb(.15,.15,.15)});y-=size+9;}y-=12;};
  escribir(titulo,21,true); escribir(nombre,16,true);
  for(const detalle of detalles) escribir(detalle);
  pagina.drawLine({start:{x:48,y:93},end:{x:564,y:93},thickness:1,color:rgb(.85,.85,.85)});
  pagina.drawText('Material académico para presentación de Ticket Trade. Sin validez oficial.',{x:48,y:72,size:9,font:fuente,color:rgb(.4,.4,.4)});
  return Buffer.from(await pdf.save({useObjectStreams:false}));
}

if(process.argv[1]?.endsWith('/presentacion-viva.ts')) {
  const c=new pg.Client(opciones());
  try { await c.connect(); console.log(await prepararPresentacionViva(c,process.env.TT_PRESENTACION_PASSWORD || '',process.argv.includes('--aplicar'))); }
  finally { await c.end(); }
}

/** Solo modifica el conjunto de presentación conocido; no ejecutarlo desde db:init o db:demo. */
export async function prepararPresentacionViva(c:pg.Client, password:string, aplicar=false) {
  if (!password || password.length<8) throw Error('Configura la contraseña privada de presentación.');
  await c.query('BEGIN');
  try {
    await c.query('SELECT pg_advisory_xact_lock(744220261107::bigint)');
    const base=(await c.query(`SELECT count(*)::int n FROM ticket_trade."Cuenta" WHERE id_cuenta BETWEEN 1001 AND 1007 AND correo LIKE 'tickettradescom+%@gmail.com'`)).rows[0].n;
    if(base!==7) throw Error('Este comando solo admite el conjunto de presentación compartida.');
    const periodo=(await c.query(`SELECT id_periodo_escolar FROM ticket_trade."PeriodoEscolar" WHERE clave='27/1' AND CURRENT_DATE BETWEEN inicio AND fin`)).rows[0]?.id_periodo_escolar;
    if(!periodo) throw Error('La preparación está limitada al periodo 27/1 vigente.');
    const guardarPdf=async(cuenta:string,clave:string,titulo:string,nombre:string,detalles:string[],tipo:string,solicitud:string)=>{
      const bytes=await fichaPresentacion(titulo,nombre,detalles);
      const archivo=(await c.query(`INSERT INTO ticket_trade."Archivo"(clave_almacenamiento,nombre,id_tipo_mime,tamano_bytes)
        VALUES($1,$2,(SELECT id_tipo_mime FROM ticket_trade."TipoMime" WHERE nombre='application/pdf'),$3)
        ON CONFLICT(clave_almacenamiento) DO UPDATE SET nombre=excluded.nombre,tamano_bytes=excluded.tamano_bytes RETURNING id_archivo`,['privado/presentacion/'+clave,clave+'.pdf',bytes.length])).rows[0].id_archivo;
      await c.query(`INSERT INTO infra.archivo_contenido(id_archivo,id_cuenta_propietaria,contenido,metadatos) VALUES($1,$2,$3,$4)
        ON CONFLICT(id_archivo) DO UPDATE SET id_cuenta_propietaria=excluded.id_cuenta_propietaria,contenido=excluded.contenido,metadatos=excluded.metadatos`,[archivo,cuenta,bytes,JSON.stringify({fechaEmision:'2026-11-10',vigente:true,periodoAcademico:'27/1',tipo:tipo==='Constancia de estudios'?'horario':undefined})]);
      await c.query(`INSERT INTO ticket_trade."DocumentoVerificacion"(id_solicitud_verificacion,id_tipo_documento_verificacion,id_archivo)
        VALUES($1,(SELECT id_tipo_documento_verificacion FROM ticket_trade."TipoDocumentoVerificacion" WHERE nombre=$2),$3)
        ON CONFLICT(id_solicitud_verificacion,id_tipo_documento_verificacion) DO UPDATE SET id_archivo=excluded.id_archivo`,[solicitud,tipo,archivo]);
      return archivo;
    };
    const ids:string[]=[];
    for(const d of docentes){
      const hash=await hashContrasena(password);
      const id=String((await c.query(`INSERT INTO ticket_trade."Cuenta"(nombres,primer_apellido,segundo_apellido,correo,contrasena_hash,correo_confirmado_en,id_tipo_cuenta,id_estado_cuenta)
        VALUES($1,$2,$3,$4,$5,now(),(SELECT id_tipo_cuenta FROM ticket_trade."TipoCuenta" WHERE nombre='Común'),(SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Activa')) ON CONFLICT(correo) DO UPDATE SET correo=excluded.correo RETURNING id_cuenta`,[d.nombres,d.primero,d.segundo,d.correo,hash])).rows[0].id_cuenta);
      ids.push(id);
      await c.query(`INSERT INTO ticket_trade."PerfilUsuario" SELECT $1,id_rol_registro FROM ticket_trade."RolRegistro" WHERE nombre='Empleado del IPN' ON CONFLICT(id_cuenta) DO NOTHING`,[id]);
      await c.query(`INSERT INTO ticket_trade."EmpleadoIPN" VALUES($1,$2) ON CONFLICT(id_cuenta) DO NOTHING`,[id,d.rfc]);
      await c.query(`INSERT INTO infra.perfil_interfaz(id_cuenta,numero_empleado) VALUES($1,$2) ON CONFLICT(id_cuenta) DO UPDATE SET numero_empleado=excluded.numero_empleado`,[id,d.numero]);
      let solicitud=(await c.query(`SELECT id_solicitud_verificacion FROM ticket_trade."SolicitudVerificacion" WHERE id_cuenta=$1 AND id_periodo_escolar=$2 ORDER BY id_solicitud_verificacion DESC LIMIT 1`,[id,periodo])).rows[0]?.id_solicitud_verificacion;
      if(!solicitud) solicitud=(await c.query(`INSERT INTO ticket_trade."SolicitudVerificacion"(id_cuenta,id_periodo_escolar,motivo_solicitud,enviada_en,id_estado_solicitud_verificacion,resuelta_en,id_cuenta_resolutora,motivo_resolucion)
        VALUES($1,$2,'Coordinar talleres y encuentros académicos de mi área.',now(),(SELECT id_estado_solicitud_verificacion FROM ticket_trade."EstadoSolicitudVerificacion" WHERE nombre='Aprobada'),now(),1002,'Adscripción y datos de contacto revisados.') RETURNING id_solicitud_verificacion`,[id,periodo])).rows[0].id_solicitud_verificacion;
      await c.query(`INSERT INTO ticket_trade."DatosVerificacionEmpleado" VALUES($1,$2) ON CONFLICT(id_solicitud_verificacion) DO UPDATE SET numero_empleado=excluded.numero_empleado`,[solicitud,d.numero]);
      await c.query(`INSERT INTO ticket_trade."Verificacion"(id_solicitud_verificacion_aprobada) VALUES($1) ON CONFLICT(id_solicitud_verificacion_aprobada) DO NOTHING`,[solicitud]);
      await guardarPdf(id,'adscripcion-'+d.numero,'Ficha de adscripción académica',`${d.nombres} ${d.primero} ${d.segundo}`,[`Número de empleado: ${d.numero}.`,`Área: ${d.academia || 'Ingeniería de Software'}.`,'Actividad académica: docencia, coordinación de talleres y acompañamiento de proyectos.','Periodo de referencia: 27/1. Fecha de emisión: 10 de noviembre de 2026.'],'Comprobante de adscripción',solicitud);
      if(d.academia){const academia=(await c.query(`INSERT INTO ticket_trade."Academia"(nombre) VALUES($1) ON CONFLICT(nombre) DO UPDATE SET nombre=excluded.nombre RETURNING id_academia`,[d.academia])).rows[0].id_academia;await c.query(`INSERT INTO ticket_trade."JefaturaAcademia" VALUES($1,$2,1002) ON CONFLICT(id_academia) DO NOTHING`,[academia,id]);}
      await c.query(`UPDATE ticket_trade."Evento" SET id_cuenta_organizadora=$1,correo_contacto=$2 WHERE id_evento=ANY($3::bigint[]) AND id_cuenta_organizadora=1003`,[id,d.correo,d.eventos]);
    }
    const externa=String((await c.query(`INSERT INTO ticket_trade."Cuenta"(nombres,primer_apellido,segundo_apellido,correo,contrasena_hash,correo_confirmado_en,id_tipo_cuenta,id_estado_cuenta)
      VALUES('Elena','Vargas','Cruz','tickettradescom+vinculacion@gmail.com',$1,now(),(SELECT id_tipo_cuenta FROM ticket_trade."TipoCuenta" WHERE nombre='Común'),(SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Activa'))
      ON CONFLICT(correo) DO UPDATE SET correo=excluded.correo RETURNING id_cuenta`,[await hashContrasena(password)])).rows[0].id_cuenta);
    await c.query(`INSERT INTO ticket_trade."PerfilUsuario" SELECT $1,id_rol_registro FROM ticket_trade."RolRegistro" WHERE nombre='Externo' ON CONFLICT(id_cuenta) DO NOTHING`,[externa]);
    await c.query(`INSERT INTO infra.perfil_interfaz(id_cuenta,nombre_entidad,cargo) VALUES($1,'Nodo Abierto A.C.','Coordinadora de Vinculación Académica') ON CONFLICT(id_cuenta) DO UPDATE SET nombre_entidad=excluded.nombre_entidad,cargo=excluded.cargo`,[externa]);
    let solicitudExterna=(await c.query(`SELECT id_solicitud_verificacion FROM ticket_trade."SolicitudVerificacion" WHERE id_cuenta=$1 AND id_periodo_escolar=$2 ORDER BY id_solicitud_verificacion DESC LIMIT 1`,[externa,periodo])).rows[0]?.id_solicitud_verificacion;
    if(!solicitudExterna) solicitudExterna=(await c.query(`INSERT INTO ticket_trade."SolicitudVerificacion"(id_cuenta,id_periodo_escolar,motivo_solicitud,enviada_en,id_estado_solicitud_verificacion,resuelta_en,id_cuenta_resolutora,motivo_resolucion)
      VALUES($1,$2,'Coordinar encuentros de vinculación y proyectos de servicio social.',now(),(SELECT id_estado_solicitud_verificacion FROM ticket_trade."EstadoSolicitudVerificacion" WHERE nombre='Aprobada'),now(),1002,'Información de la entidad y representación revisadas.') RETURNING id_solicitud_verificacion`,[externa,periodo])).rows[0].id_solicitud_verificacion;
    await c.query(`INSERT INTO ticket_trade."DatosVerificacionExterno" VALUES($1,'Nodo Abierto A.C.','Coordinadora de Vinculación Académica') ON CONFLICT(id_solicitud_verificacion) DO NOTHING`,[solicitudExterna]);
    await guardarPdf(externa,'entidad-nodo-abierto','Ficha de vinculación de la entidad','Nodo Abierto A.C.',['Área: colaboración académica y participación comunitaria.','Actividades: encuentros de portafolios y proyectos de servicio social.','Contacto: Elena Vargas Cruz. Fecha de referencia: 10 de noviembre de 2026.'],'Acreditación de existencia de la entidad',solicitudExterna);
    await guardarPdf(externa,'representacion-elena-vargas','Carta de representación académica','Elena Vargas Cruz',['Entidad: Nodo Abierto A.C.','Cargo: Coordinadora de Vinculación Académica.','Alcance: proponer actividades y coordinar la comunicación con la comunidad de ESCOM.','Periodo de referencia: noviembre y diciembre de 2026.'],'Acreditación de representación',solicitudExterna);
    await c.query(`INSERT INTO ticket_trade."Verificacion"(id_solicitud_verificacion_aprobada) VALUES($1) ON CONFLICT(id_solicitud_verificacion_aprobada) DO NOTHING`,[solicitudExterna]);
    await c.query(`UPDATE ticket_trade."Evento" SET id_cuenta_organizadora=$1,correo_contacto='tickettradescom+vinculacion@gmail.com' WHERE id_evento IN (1027,1036) AND id_cuenta_organizadora=1003`,[externa]);
    await c.query(`UPDATE ticket_trade."Academia" SET nombre='Sistemas Computacionales' WHERE id_academia=1001 AND nombre='Academia de prueba'`);
    await c.query(`UPDATE ticket_trade."DatosVerificacionEmpleado" SET numero_empleado='110323' WHERE id_solicitud_verificacion=1001 AND numero_empleado='PRUEBA-1003'`);
    await c.query(`UPDATE infra.perfil_interfaz SET numero_empleado='110323' WHERE id_cuenta=1003 AND numero_empleado ILIKE '%prueba%'`);
    await c.query(`UPDATE ticket_trade."SolicitudVerificacion" SET motivo_solicitud='Coordinar actividades de Sistemas Computacionales.',motivo_resolucion='Adscripción y datos de contacto revisados.' WHERE id_solicitud_verificacion=1001 AND id_cuenta=1003`);
    await c.query(`UPDATE ticket_trade."SolicitudVerificacion" SET motivo_solicitud='Organizar encuentros de vinculación entre la Fundación TechMX y la comunidad de ESCOM.' WHERE id_solicitud_verificacion=1002 AND id_cuenta=1005`);
    await c.query(`UPDATE ticket_trade."SolicitudVerificacion" SET motivo_solicitud='Organizar un encuentro de proyectos estudiantiles.',motivo_resolucion='Documentación escolar y periodo académico revisados.' WHERE id_solicitud_verificacion=1004 AND id_cuenta=1004`);
    await guardarPdf('1003','adscripcion-roberto-silva','Ficha de adscripción académica','Roberto Silva Reyes',['Número de empleado: 110323.','Área: Sistemas Computacionales.','Actividad: docencia y coordinación de proyectos de cómputo.','Periodo de referencia: 27/1. Fecha de emisión: 10 de noviembre de 2026.'],'Comprobante de adscripción','1001');
    await guardarPdf('1005','entidad-fundacion-techmx','Ficha de vinculación de la entidad','Fundación TechMX A.C.',['Área de trabajo: vinculación universitaria y divulgación tecnológica.','Propuesta: encuentros de ciberseguridad, investigación y colaboración académica.','Contacto responsable: Mariana Morales Navarro.','Fecha de referencia: 10 de noviembre de 2026.'],'Acreditación de existencia de la entidad','1002');
    await guardarPdf('1005','representacion-mariana-morales','Carta de representación académica','Mariana Morales Navarro',['Entidad: Fundación TechMX A.C.','Cargo: Directora de Vinculación Universitaria.','Alcance: coordinar la propuesta de encuentros y la comunicación con la comunidad académica.','Periodo de referencia: noviembre y diciembre de 2026.'],'Acreditación de representación','1002');
    const boleta=(await c.query('SELECT boleta FROM ticket_trade."Estudiante" WHERE id_cuenta=1004')).rows[0].boleta;
    await guardarPdf('1004','horario-carlos-mendez','Horario académico del periodo 27/1','Carlos Méndez Vega',[`Boleta: ${boleta}. Periodo: 27/1.`,'Lunes y miércoles, 09:00 a 11:00: Programación Orientada a Objetos.','Martes y jueves, 11:00 a 13:00: Bases de Datos.','Viernes, 09:00 a 11:00: Redes de Computadoras.','Fecha de emisión: 10 de noviembre de 2026.'],'Constancia de estudios','1004');
    await c.query(`UPDATE ticket_trade."BloqueoRecinto" SET motivo='Revisión preventiva del mobiliario y equipo de la Sala de Usos Múltiples 14.' WHERE id_bloqueo_recinto=1001 AND motivo='Mantenimiento de prueba'`);
    await c.query(`UPDATE infra.bloqueo_detalle SET titulo='Mantenimiento preventivo de Sala 14',motivo_cancelacion='Mantenimiento finalizado y recinto disponible para nuevas actividades.',historial=replace(replace(historial::text,'Mantenimiento de prueba','Mantenimiento preventivo de Sala 14'),'mantenimiento de prueba','mantenimiento preventivo')::jsonb WHERE id_bloqueo_recinto=1001`);
    await c.query(`UPDATE ticket_trade."TipoAccesorio" SET nombre='Proyector multimedia' WHERE nombre='Proyector de prueba'`);
    await c.query(`UPDATE ticket_trade."SolicitudEvento" SET motivo='Se solicita revisión extraordinaria por ajuste del calendario académico.' WHERE motivo='Urgencia de prueba'`);
    await c.query(`UPDATE ticket_trade."BoletoEvento" SET codigo_manual='TT-2026-A001' WHERE codigo_manual='PRUEBA-001'`);
    await c.query(`UPDATE ticket_trade."BoletoEspecial" SET codigo_manual='TT-2026-E001' WHERE codigo_manual='PRUEBA-002'`);
    await c.query(`UPDATE ticket_trade."Notificacion" SET titulo='Aviso de programación',mensaje='Consulta la programación y los detalles de tus actividades.' WHERE titulo='Aviso ficticio' AND mensaje='Mensaje de prueba'`);
    await c.query(`UPDATE ticket_trade."EnvioCorreo" SET asunto='Información de tu reservación' WHERE asunto='Mensaje ficticio'`);
    await c.query(`DELETE FROM ticket_trade."DiaInhabil" WHERE fecha='2099-12-25' AND motivo='Fecha exclusivamente de prueba'`);
    for (const [antes,despues] of [['Demostración de Prototipos de Robótica y Cómputo Embebido','Exhibición de Prototipos de Robótica y Cómputo Embebido'],['Demostración con lector de pantalla','Recorrido con lector de pantalla'],['Prototipos y pruebas rápidas','Validación de prototipos'],['Demostración de vehículos','Exhibición de vehículos'],['Revisión de proyectos y pruebas','Revisión y validación de proyectos']]) {
      await c.query(`UPDATE ticket_trade."Actividad" SET nombre=$2 WHERE nombre=$1`,[antes,despues]);
    }
    await c.query(`UPDATE ticket_trade."Actividad" SET descripcion=replace(descripcion,'pruebas de navegación','ejercicios de navegación') WHERE descripcion LIKE '%pruebas de navegación%'`);
    await c.query(`UPDATE ticket_trade."Evento" SET descripcion=replace(replace(descripcion,'Diseño y prueba de recorridos','Diseño y evaluación de recorridos'),'Demostración de vehículos','Exhibición de vehículos') WHERE id_cuenta_organizadora IN (1003,1005,$1,$2)`,ids);
    await c.query(`UPDATE ticket_trade."Actividad" SET aforo_solicitado=242 WHERE id_actividad=1015 AND id_evento=1018 AND id_recinto=1 AND aforo_solicitado=240`);
    // Retirar el contenido genérico antiguo solo si ya no respalda ningún expediente.
    const antiguo=await c.query(`SELECT id_archivo FROM ticket_trade."Archivo" a WHERE a.id_archivo=1001 AND a.nombre='comprobante-demostracion.pdf' AND NOT EXISTS(SELECT 1 FROM ticket_trade."DocumentoVerificacion" d WHERE d.id_archivo=a.id_archivo)`);
    if(antiguo.rowCount){
      const bytes=await fichaPresentacion('Guía de documentación académica','Ticket Trade',['Estudiantes: documento escolar del periodo vigente.','Personal docente: comprobante de adscripción y número de empleado.','Personas externas: información de la entidad y carta de representación.','Los archivos de cada expediente se consultan de forma privada.']);
      await c.query(`UPDATE ticket_trade."Archivo" SET nombre='guia-documentacion-academica.pdf',tamano_bytes=$1 WHERE id_archivo=1001`,[bytes.length]);
      await c.query(`UPDATE infra.archivo_contenido SET contenido=$1 WHERE id_archivo=1001`,[bytes]);
    }
    await c.query('SELECT ticket_trade.validar_integridad()'); await c.query(aplicar ? 'COMMIT' : 'ROLLBACK');
    return {docentes:ids,externa,documentos:8};
  }catch(error){await c.query('ROLLBACK');throw error;}
}
