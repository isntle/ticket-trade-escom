import 'dotenv/config';
import pg from 'pg';
import {opciones} from './bd.js';
import {pathToFileURL} from 'node:url';

/** Escenario de exposición: solo afecta a la cuenta compartida conocida y cuatro eventos concretos. */
export async function prepararPersonalPresentacion(c:pg.Client,aplicar=false) {
 await c.query('BEGIN');
 try {
  const cuenta=(await c.query(`SELECT id_cuenta FROM ticket_trade."Cuenta" WHERE id_cuenta=1006 AND correo='tickettradescom+staff@gmail.com'`)).rows[0];
  if(!cuenta)throw Error('No se encontró la cuenta compartida esperada; no se modificó ninguna cuenta.');
  const eventos=(await c.query(`SELECT e.id_evento,e.titulo FROM ticket_trade."Evento" e JOIN ticket_trade."EstadoEvento" ee USING(id_estado_evento) WHERE e.id_evento=ANY($1::bigint[]) AND ee.nombre='Publicado' AND EXISTS(SELECT 1 FROM ticket_trade."Actividad" a JOIN ticket_trade."EstadoActividad" ea USING(id_estado_actividad) JOIN ticket_trade."TipoAcceso" ta USING(id_tipo_acceso) WHERE a.id_evento=e.id_evento AND ea.nombre='Programada' AND a.fecha>=CURRENT_DATE AND ta.nombre<>'Entrada libre') ORDER BY e.id_evento`,[[1038,1011,1016,1039]])).rows;
  for(const e of eventos){
   await c.query(`UPDATE ticket_trade."InvitacionStaff" SET id_estado_invitacion_staff=(SELECT id_estado_invitacion_staff FROM ticket_trade."EstadoInvitacionStaff" WHERE nombre='Aceptada') WHERE id_evento=$1 AND id_cuenta_invitada=$2`,[e.id_evento,cuenta.id_cuenta]);
   await c.query(`INSERT INTO ticket_trade."InvitacionStaff"(id_evento,id_cuenta_invitada,id_estado_invitacion_staff,enviada_en) SELECT $1,$2,(SELECT id_estado_invitacion_staff FROM ticket_trade."EstadoInvitacionStaff" WHERE nombre='Aceptada'),clock_timestamp() WHERE NOT EXISTS(SELECT 1 FROM ticket_trade."InvitacionStaff" WHERE id_evento=$1 AND id_cuenta_invitada=$2)`,[e.id_evento,cuenta.id_cuenta]);
   await c.query(`INSERT INTO ticket_trade."StaffEvento"(id_evento,id_cuenta) VALUES($1,$2) ON CONFLICT DO NOTHING`,[e.id_evento,cuenta.id_cuenta]);
  }
  await c.query(aplicar?'COMMIT':'ROLLBACK');return{aplicado:aplicar,eventos};
 }catch(e){await c.query('ROLLBACK');throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const c=new pg.Client(opciones());try{await c.connect();console.log(JSON.stringify(await prepararPersonalPresentacion(c,process.argv.includes('--aplicar')),null,2));}finally{await c.end();}}
