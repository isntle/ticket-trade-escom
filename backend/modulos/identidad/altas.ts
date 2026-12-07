import {Router} from 'express';
import {conTransaccion} from '../../bd/pool.js';
import {exigirSesion} from './auth.js';
import {ruta,fallo,texto,idEntero} from '../../comun/http.js';
import {hashContrasena} from '../../comun/seguridad.js';
import {crearToken,consumirToken} from './tokens.js';
import {correoHabilitado} from '../correos/servicio.js';
import { boletaIdentidadValida } from '../../../src/dominio/identidad.js';
import { evaluarRequisitosContrasena } from '../../../src/utilidades/validaciones.js';

export const routerAltas = Router();
const validarCorreoServicio = () => {if(!correoHabilitado()) fallo('El envío de invitaciones no está disponible. Inténtalo cuando el servicio de correo esté habilitado.',503);};

routerAltas.post('/usuarios',exigirSesion,ruta(async(req,res)=>{
  if(!res.locals.usuario.roles.includes('admin')) fallo('Solo Administración puede registrar usuarios.',403);
  validarCorreoServicio();
  const b=req.body||{};
  const nombres=texto(b.nombres,'los nombres',120),primero=texto(b.primerApellido,'el primer apellido',100);
  const segundo=typeof b.segundoApellido==='string'?b.segundoApellido.trim():'';
  if(segundo.length>100) fallo('El segundo apellido admite hasta 100 caracteres.');
  const correo=texto(b.correo,'el correo',320).toLowerCase();
  const rol=texto(b.rol,'el perfil',30);
  if(!['Estudiante','Empleado del IPN','Externo'].includes(rol)) fallo('Selecciona estudiante, empleado del IPN o externo.');
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(correo) || (rol!=='Externo' && correo.split('@')[1] !== (rol==='Estudiante'?'alumno.ipn.mx':'ipn.mx'))) fallo('El correo no corresponde al perfil: estudiante @alumno.ipn.mx, empleado @ipn.mx o un correo válido para externos.');
  if(rol==='Estudiante' && (typeof b.boleta!=='string'||!boletaIdentidadValida(b.boleta))) fallo('La boleta debe tener 10 dígitos empezando con el año de ingreso (ej. 2024630123) o prefijo PE/PP seguido de 8 dígitos.');
  if(rol==='Empleado del IPN'&&(typeof b.rfc!=='string'||!/^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/i.test(b.rfc.trim()))) fallo('Captura un RFC válido de 12 o 13 caracteres.');
  const id=await conTransaccion(async c=>{
    await c.query('SELECT pg_advisory_xact_lock(744220261107::bigint)');
    const anterior=await c.query('SELECT 1 FROM ticket_trade."Cuenta" WHERE lower(correo)=$1',[correo]);
    if(anterior.rowCount) fallo('Ya existe una cuenta con este correo. Búscala en el directorio; si tiene una invitación pendiente puedes reenviarla.',409);
    const id=(await c.query(`INSERT INTO ticket_trade."Cuenta"(nombres,primer_apellido,segundo_apellido,correo,id_tipo_cuenta,id_estado_cuenta) VALUES($1,$2,$3,$4,(SELECT id_tipo_cuenta FROM ticket_trade."TipoCuenta" WHERE nombre='Común'),(SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Pendiente de activación')) RETURNING id_cuenta::text id`,[nombres,primero,segundo,correo])).rows[0].id;
    await c.query(`INSERT INTO ticket_trade."PerfilUsuario" VALUES($1,(SELECT id_rol_registro FROM ticket_trade."RolRegistro" WHERE nombre=$2))`,[id,rol]);
    if(rol==='Estudiante') await c.query('INSERT INTO ticket_trade."Estudiante" VALUES($1,$2)',[id,b.boleta.trim().toUpperCase()]);
    if(rol==='Empleado del IPN') await c.query('INSERT INTO ticket_trade."EmpleadoIPN" VALUES($1,$2)',[id,b.rfc.trim().toUpperCase()]);
    await crearToken(c,id,correo,'Confirmación de correo',{activacion:true});
    await c.query(`INSERT INTO ticket_trade."Notificacion"(id_cuenta_destinataria,tipo,titulo,mensaje,creada_en,referencia_destino) VALUES($1,'cuenta_registrada','Usuario registrado',$2,clock_timestamp(),'/admin')`,[res.locals.usuario.id,`Se registró a ${nombres} ${primero} y se generó su invitación de activación.`]);
    return id;
  });
  res.status(201).json({datos:{id,exito:true,mensaje:'Usuario registrado. Se preparó el correo de invitación para que cree su contraseña y active su cuenta.'}});
}));

routerAltas.post('/usuarios/:id/invitacion',exigirSesion,ruta(async(req,res)=>{
  if(!res.locals.usuario.roles.includes('admin')) fallo('Solo Administración puede reenviar invitaciones.',403);
  validarCorreoServicio();
  const id=idEntero(req.params.id);
  await conTransaccion(async c=>{
    const u=(await c.query(`SELECT correo FROM ticket_trade."Cuenta" c JOIN ticket_trade."EstadoCuenta" e USING(id_estado_cuenta) WHERE c.id_cuenta=$1 AND c.contrasena_hash IS NULL AND e.nombre='Pendiente de activación' FOR UPDATE OF c`,[id])).rows[0];
    if(!u) fallo('Esta cuenta no tiene una invitación de activación pendiente.',409);
    await crearToken(c,id,u.correo,'Confirmación de correo',{activacion:true});
  });
  res.json({datos:{exito:true,mensaje:'Se generó una nueva invitación. El enlace anterior dejó de ser válido.'}});
}));

routerAltas.post('/usuarios/:id/confirmar-correo',exigirSesion,ruta(async(req,res)=>{
  if(!res.locals.usuario.roles.includes('admin')) fallo('Solo Administración puede confirmar cuentas manualmente.',403);
  const id=idEntero(req.params.id);
  await conTransaccion(async c=>{
    const q=await c.query(
      `SELECT c.id_cuenta,c.correo_confirmado_en,c.contrasena_hash,e.nombre AS estado
       FROM ticket_trade."Cuenta" c JOIN ticket_trade."EstadoCuenta" e USING(id_estado_cuenta)
       WHERE c.id_cuenta=$1 FOR UPDATE OF c`,
      [id],
    );
    const cuenta=q.rows[0];
    if(!cuenta) fallo('Cuenta no encontrada.',404);
    if(cuenta.estado==='Desactivada') fallo('La cuenta está desactivada. Reactívala antes de confirmar su correo.',409);
    if(cuenta.contrasena_hash===null) fallo('Esta cuenta aún debe definir su contraseña mediante su enlace de invitación.',409);
    await c.query(
      `UPDATE ticket_trade."Cuenta"
       SET correo_confirmado_en=COALESCE(correo_confirmado_en,clock_timestamp()),
           id_estado_cuenta=CASE
             WHEN id_estado_cuenta=(SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Pendiente de activación')
             THEN (SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Activa')
             ELSE id_estado_cuenta
           END
       WHERE id_cuenta=$1`,
      [id],
    );
    await c.query(
      `INSERT INTO ticket_trade."Notificacion"(id_cuenta_destinataria,tipo,titulo,mensaje,creada_en,referencia_destino)
       VALUES($1,'correo_confirmado_admin','Correo confirmado por Administración','Tu correo fue confirmado administrativamente. Ya puedes iniciar sesión y reservar en eventos.',clock_timestamp(),'/perfil')`,
      [id],
    );
  });
  res.json({datos:{exito:true,mensaje:'Correo confirmado manualmente. La cuenta ya está activa para iniciar sesión.'}});
}));

routerAltas.post('/usuarios/:id/reenviar-confirmacion',exigirSesion,ruta(async(req,res)=>{
  if(!res.locals.usuario.roles.includes('admin')) fallo('Solo Administración puede reenviar enlaces de confirmación.',403);
  validarCorreoServicio();
  const id=idEntero(req.params.id);
  await conTransaccion(async c=>{
    const u=(await c.query(
      `SELECT c.correo,c.correo_confirmado_en,c.contrasena_hash,e.nombre AS estado
       FROM ticket_trade."Cuenta" c JOIN ticket_trade."EstadoCuenta" e USING(id_estado_cuenta)
       WHERE c.id_cuenta=$1 FOR UPDATE OF c`,
      [id],
    )).rows[0];
    if(!u) fallo('Cuenta no encontrada.',404);
    if(u.estado==='Desactivada') fallo('La cuenta está desactivada.',409);
    if(u.contrasena_hash===null) fallo('Esta cuenta es una invitación pendiente; usa «Reenviar invitación».',409);
    if(u.correo_confirmado_en) fallo('El correo de esta cuenta ya está confirmado.',409);
    await crearToken(c,id,u.correo,'Confirmación de correo');
  });
  res.json({datos:{exito:true,mensaje:'Se envió un nuevo enlace de confirmación al correo del usuario.'}});
}));

routerAltas.post('/activar-cuenta',ruta(async(req,res)=>{
  const password=texto(req.body?.password,'la contraseña',1024);
  const evalPass=evaluarRequisitosContrasena(password);
  if(!evalPass.valida) fallo(evalPass.mensajeFaltantes);
  const hash=await hashContrasena(password);
  await conTransaccion(async c=>{
    const t=await consumirToken(c,req.body?.token,'Confirmación de correo');
    const r=await c.query(`UPDATE ticket_trade."Cuenta" SET contrasena_hash=$1,correo_confirmado_en=clock_timestamp(),id_estado_cuenta=(SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Activa') WHERE id_cuenta=$2 AND lower(correo)=lower($3) AND contrasena_hash IS NULL AND id_estado_cuenta=(SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Pendiente de activación') RETURNING id_cuenta`,[hash,t.id,t.correo]);
    if(!r.rowCount) fallo('Esta invitación no está disponible. Solicita a Administración que revise el estado de la cuenta.',409);
  });
  res.json({datos:{exito:true,mensaje:'Tu cuenta quedó activada y tu correo confirmado. Ya puedes iniciar sesión.'}});
}));
