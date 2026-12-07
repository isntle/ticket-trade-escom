import { fechaRecintoValida, horarioRecintoValido } from "../../../src/dominio/disponibilidadRecintos.js";
import { Router } from "express";
import { fallo, idEntero, ruta, texto } from "../../comun/http.js";
import { conConfiguracion } from "./calendario.js";
import { revisarDisponibilidadServidor, exigirPropuestaSinCruces } from "./disponibilidad.js";
import { comprobarArchivo } from "../archivos/rutas.js";
import { inicioEnMexico } from "../../../src/dominio/solicitudes.js";

export const routerGestionRecintos = Router();
function administrador(u: any) {
  if (!u.roles.includes("admin")) fallo("Solo Administración puede gestionar el catálogo y las ocupaciones internas.", 403);
}
function horario(b: any) {
  const inicio = inicioEnMexico(b.fechaInicio, b.horaInicio);
  const fin = inicioEnMexico(b.fechaFin, b.horaFin);
  if (!fechaRecintoValida(b.fechaInicio) || !fechaRecintoValida(b.fechaFin) || !horarioRecintoValido(b.horaInicio,b.horaFin) || !Number.isFinite(inicio) || !Number.isFinite(fin) || inicio <= Date.now() ||
      b.fechaFin < b.fechaInicio || b.horaInicio >= b.horaFin ||
      b.horaInicio < "07:00" || b.horaFin > "21:00" || fin - inicio > 366 * 86400000)
    fallo("Indica fechas futuras y un horario entre las 07:00 y las 21:00. El periodo máximo es de un año.");
}
routerGestionRecintos.put("/recintos/:id", ruta(async (req, res) => {
  administrador(res.locals.usuario);
  const id = idEntero(req.params.id), b = req.body || {};
  const nombre = texto(b.nombre, "el nombre del recinto", 200);
  const codigo = texto(b.codigo, "el código del recinto", 100);
  if (!Number.isInteger(b.capacidad) || b.capacidad < 1 || !Number.isInteger(b.version))
    fallo("Indica una capacidad entera mayor que cero y actualiza el recinto antes de guardar.");
  const campos = ["descripcion", "ubicacion", "indicaciones"];
  if (campos.some(k => typeof b[k] !== "string" || b[k].length > 4000) ||
      !Array.isArray(b.equipamiento) || b.equipamiento.length > 30 ||
      b.equipamiento.some((e: unknown) => typeof e !== "string" || e.length > 200))
    fallo("Revisa la descripción, ubicación, indicaciones y equipamiento del recinto.");
  const datos = await conConfiguracion(async c => {
    const actual = await c.query(`SELECT r.*,coalesce(er.version,0) version
      FROM ticket_trade."Recinto" r LEFT JOIN infra.estado_recinto er USING(id_recinto)
      WHERE r.id_recinto=$1`, [id]);
    if (!actual.rowCount) fallo("El recinto no existe.", 404);
    if (actual.rows[0].version !== b.version) fallo("El recinto cambió. Actualiza la página antes de guardar.", 409);
    if ((await c.query('SELECT 1 FROM ticket_trade."Recinto" WHERE id_recinto<>$1 AND lower(numero_salon)=lower($2)', [id,codigo])).rowCount)
      fallo("Ese código ya pertenece a otro recinto.");
    const fisicos = (await c.query('SELECT count(*)::int n FROM ticket_trade."LugarRecinto" WHERE id_recinto=$1', [id])).rows[0].n;
    if (fisicos && b.capacidad > fisicos) fallo(`El mapa tiene ${fisicos} lugares. La capacidad no puede superarlos.`);
    if ((await c.query(`SELECT 1 FROM ticket_trade."Actividad" a JOIN ticket_trade."EstadoActividad" ea USING(id_estado_actividad)
      WHERE id_recinto=$1 AND ea.nombre<>'Cancelada' AND (fecha+hora_fin) AT TIME ZONE 'America/Mexico_City'>now()
      AND aforo_solicitado>$2 LIMIT 1`, [id,b.capacidad])).rowCount)
      fallo("Hay actividades próximas con un cupo mayor. Ajusta primero esas actividades o conserva la capacidad.", 409);
    await c.query('UPDATE ticket_trade."Recinto" SET nombre=$2,numero_salon=$3,aforo_maximo=$4,descripcion=$5 WHERE id_recinto=$1',
      [id,nombre,codigo,b.capacidad,b.descripcion.trim()]);
    await c.query(`INSERT INTO infra.recinto_detalle(id_recinto,ubicacion,indicaciones,equipamiento) VALUES($1,$2,$3,$4::jsonb)
      ON CONFLICT(id_recinto) DO UPDATE SET ubicacion=excluded.ubicacion,indicaciones=excluded.indicaciones,equipamiento=excluded.equipamiento`,
      [id,b.ubicacion.trim(),b.indicaciones.trim(),JSON.stringify(b.equipamiento)]);
    await c.query(`INSERT INTO infra.estado_recinto(id_recinto,activo,id_cuenta) VALUES($1,true,$2)
      ON CONFLICT(id_recinto) DO UPDATE SET version=infra.estado_recinto.version+1,id_cuenta=excluded.id_cuenta,actualizado_en=now()`,
      [id,res.locals.usuario.id]);
    return { exito:true };
  });
  res.json({datos});
}));
routerGestionRecintos.post("/ocupaciones", ruta(async (req,res) => {
  const u=res.locals.usuario, b=req.body || {};
  administrador(u);
  const id=idEntero(b.idRecinto), titulo=texto(b.titulo,"el nombre de la ocupación",200);
  const descripcion=typeof b.descripcion==="string" ? b.descripcion.trim() : "";
  if (descripcion.length>4000) fallo("La descripción admite hasta 4000 caracteres.");
  horario(b);
  const datos=await conConfiguracion(async c=>{
    const dias=(await c.query(`SELECT to_char(d,'YYYY-MM-DD') fecha FROM generate_series($1::date,$2::date,interval '1 day') d`,[b.fechaInicio,b.fechaFin])).rows;
    const actividades=dias.map(d=>({id:d.fecha,idRecinto:id,fecha:d.fecha,horaInicio:b.horaInicio,horaFin:b.horaFin}));
    for (let inicio=0; inicio<actividades.length; inicio+=100)
      exigirPropuestaSinCruces(await revisarDisponibilidadServidor(c,u,actividades.slice(inicio,inicio+100)),true);
    if ((await c.query(`SELECT 1 FROM ticket_trade."ActividadInterna" a
      WHERE a.id_recinto=$1 AND a.inicio_vigencia=$2 AND a.fin_vigencia=$3 AND a.hora_inicio=$4 AND a.hora_fin=$5
      AND NOT EXISTS(SELECT 1 FROM infra.ocupacion_detalle d WHERE d.id_actividad_interna=a.id_actividad_interna AND d.cancelada_en IS NOT NULL)`,
      [id,b.fechaInicio,b.fechaFin,b.horaInicio,b.horaFin])).rowCount)
      fallo("Ya existe una ocupación con ese recinto, periodo y horario.",409);
    const creada=(await c.query(`INSERT INTO ticket_trade."ActividadInterna"(id_recinto,inicio_vigencia,fin_vigencia,hora_inicio,hora_fin)
      VALUES($1,$2,$3,$4,$5) RETURNING id_actividad_interna::text id`,[id,b.fechaInicio,b.fechaFin,b.horaInicio,b.horaFin])).rows[0];
    await c.query('INSERT INTO ticket_trade."DiaActividadInterna"(id_actividad_interna,dia_semana) SELECT $1,generate_series(1,7)',[creada.id]);
    await c.query('INSERT INTO infra.ocupacion_detalle(id_actividad_interna,titulo,descripcion,id_cuenta) VALUES($1,$2,$3,$4)',
      [creada.id,titulo,descripcion,u.id]);
    return {exito:true,id:creada.id};
  });
  res.status(201).json({datos});
}));
routerGestionRecintos.post("/ocupaciones/:id/cancelacion",ruta(async(req,res)=>{
  administrador(res.locals.usuario);
  const id=idEntero(req.params.id);
  const datos=await conConfiguracion(async c=>{
    if (!(await c.query('SELECT 1 FROM ticket_trade."ActividadInterna" WHERE id_actividad_interna=$1',[id])).rowCount)
      fallo("La ocupación no existe.",404);
    await c.query(`INSERT INTO infra.ocupacion_detalle(id_actividad_interna,titulo,id_cuenta,cancelada_en)
      VALUES($1,'Ocupación interna',$2,now()) ON CONFLICT(id_actividad_interna) DO UPDATE SET cancelada_en=coalesce(infra.ocupacion_detalle.cancelada_en,now())`,[id,res.locals.usuario.id]);
    return {exito:true};
  });
  res.json({datos});
}));
routerGestionRecintos.post("/eventos-institucionales",ruta(async(req,res)=>{
  const u=res.locals.usuario,b=req.body || {};
  if (!u.roles.includes("subdireccion")) fallo("Solo Subdirección puede publicar eventos institucionales.",403);
  const titulo=texto(b.titulo,"el título del evento",300),descripcion=texto(b.descripcion,"la descripción del evento",12000);
  const fechas=Array.isArray(b.fechas)?b.fechas:[];
  if (!fechas.length || fechas.length>20) fallo("Indica al menos una actividad con fecha, horario y recinto.");
  type ActInst={id:string;idRecinto:string;fecha:string;horaInicio:string;horaFin:string;nombre:string;detalle:string};
  const actividades:ActInst[]=fechas.map((f:any,idx:number)=>{
    horario({fechaInicio:f?.fecha,fechaFin:f?.fecha,horaInicio:f?.horaInicio,horaFin:f?.horaFin});
    const recinto=idEntero(f?.idRecinto);
    const nombre=(typeof f?.nombreActividad==='string'&&f.nombreActividad.trim())?texto(f.nombreActividad,'el nombre de la actividad',200):titulo;
    const detalle=(typeof f?.descripcionActividad==='string'&&f.descripcionActividad.trim())?texto(f.descripcionActividad,'la descripción de la actividad',4000):descripcion;
    return {id:`nueva-${idx+1}`,idRecinto:recinto,fecha:String(f.fecha),horaInicio:String(f.horaInicio),horaFin:String(f.horaFin),nombre,detalle};
  });
  const cartel=idEntero(b.idArchivoCartel);
  const datos=await conConfiguracion(async c=>{
    await comprobarArchivo(c,cartel,u.id,["image/jpeg","image/png"]);
    exigirPropuestaSinCruces(await revisarDisponibilidadServidor(c,u,actividades.map(a=>({id:a.id,idRecinto:a.idRecinto,fecha:a.fecha,horaInicio:a.horaInicio,horaFin:a.horaFin}))),true);
    const recintosUnicos=[...new Set(actividades.map(a=>a.idRecinto))];
    const salasRes=await c.query('SELECT r.id_recinto::text id,r.aforo_maximo,t.nombre tipo FROM ticket_trade."Recinto" r JOIN ticket_trade."TipoRecinto" t USING(id_tipo_recinto) WHERE id_recinto=ANY($1::bigint[])',[recintosUnicos]);
    const salas=new Map(salasRes.rows.map((r:any)=>[r.id,r]));
    for (const a of actividades) {
      const sala=salas.get(a.idRecinto);
      if (!sala) fallo("El recinto seleccionado no existe.",404);
      if (sala.tipo.toLowerCase().includes("laboratorio"))
        fallo("Para usar un laboratorio solicita una actividad con registro o selección de computadora.");
    }
    const correo=(await c.query('SELECT correo FROM ticket_trade."Cuenta" WHERE id_cuenta=$1',[u.id])).rows[0].correo;
    const e=(await c.query(`INSERT INTO ticket_trade."Evento"(id_cuenta_organizadora,titulo,descripcion,correo_contacto,telefono_contacto,id_categoria_evento,id_visibilidad_evento,id_archivo_cartel,id_estado_evento,publicado_en)
      VALUES($1,$2,$3,$4,'No aplica',(SELECT id_categoria_evento FROM ticket_trade."CategoriaEvento" ORDER BY (nombre='Conferencia') DESC,id_categoria_evento LIMIT 1),
      (SELECT id_visibilidad_evento FROM ticket_trade."VisibilidadEvento" WHERE nombre='Público'),$5,
      (SELECT id_estado_evento FROM ticket_trade."EstadoEvento" WHERE nombre='Publicado'),now()) RETURNING id_evento::text id`,[u.id,titulo,descripcion,correo,cartel])).rows[0];
    for (const a of actividades) {
      const sala=salas.get(a.idRecinto)!;
      await c.query(`INSERT INTO ticket_trade."Actividad"(id_evento,nombre,descripcion,fecha,hora_inicio,hora_fin,id_recinto,id_tipo_acceso,aforo_solicitado,id_estado_actividad)
        VALUES($1,$2,$3,$4,$5,$6,$7,(SELECT id_tipo_acceso FROM ticket_trade."TipoAcceso" WHERE nombre='Entrada libre'),$8,
        (SELECT id_estado_actividad FROM ticket_trade."EstadoActividad" WHERE nombre='Programada'))`,[e.id,a.nombre,a.detalle,a.fecha,a.horaInicio,a.horaFin,a.idRecinto,sala.aforo_maximo]);
    }
    return {exito:true,id:e.id};
  });
  res.status(201).json({datos});
}));
