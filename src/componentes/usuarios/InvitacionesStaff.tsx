import React, {useEffect,useState} from 'react';
import {transporteApi} from '../../servicios/http';
import {useAutenticacion} from '../../contextos/AutenticacionContexto';
import {useNotificaciones} from '../../contextos/NotificacionesContexto';
const api=transporteApi();
const boton='min-h-11 rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm font-semibold text-[#7a132b] hover:bg-neutral-50 disabled:opacity-50';
export function InvitacionesStaff({evento}:{evento?:string}) {
 const [invitaciones,setInvitaciones]=useState<{id:string;titulo:string}[]>([]);
 const [ocupado,setOcupado]=useState(false),[correo,setCorreo]=useState(''),[error,setError]=useState('');
 const {mostrarNotificacion}=useNotificaciones();
 const auth=useAutenticacion();
 useEffect(()=>{if(evento)return;let vigente=true;api<{id:string;titulo:string}[]>('/auth/invitaciones-staff').then(r=>{if(vigente)setInvitaciones(r);}).catch(e=>{if(vigente)setError(e.message);});return()=>{vigente=false;};},[evento]);
 if(evento)return <form className="space-y-3 rounded-xl border border-neutral-200 p-4" noValidate onSubmit={async e=>{e.preventDefault();if(ocupado)return;setOcupado(true);try{const r=await api<{mensaje:string}>(`/auth/staff/${encodeURIComponent(evento)}/invitaciones`,{metodo:'POST',datos:{correo}});setCorreo('');mostrarNotificacion('Invitación enviada',r.mensaje,'exito');}catch(e){mostrarNotificacion('No se pudo invitar',e instanceof Error?e.message:'Inténtalo nuevamente.','error');}finally{setOcupado(false);}}}>
  <label className="block text-sm font-semibold">Invitar personal de acceso por correo<input type="email" value={correo} onChange={e=>setCorreo(e.target.value)} className="mt-2 w-full rounded-xl border border-neutral-300 p-3"/></label><p className="text-sm text-neutral-600">La persona debe tener cuenta y correo confirmado. Recibirá la invitación en Mi perfil y podrá aceptarla o rechazarla antes de que comience el evento.</p><button disabled={ocupado} className={boton}>{ocupado?'Enviando…':'Enviar invitación'}</button>
 </form>;
 if(error)return <p role="alert" className="text-sm">No se pudieron consultar tus invitaciones. Actualiza la página para volver a intentarlo.</p>;
 if(!invitaciones.length)return null;
 return <section className="my-5 space-y-3 rounded-2xl border border-neutral-200 bg-white p-5"><h2 className="font-bold">Invitaciones como personal de acceso</h2>{invitaciones.map(i=><div key={i.id} className="space-y-3 rounded-xl border border-neutral-200 p-4"><p className="font-semibold">{i.titulo}</p><p className="text-sm text-neutral-600">Al aceptar podrás validar boletos únicamente para este evento.</p><div className="flex flex-wrap gap-3">{[true,false].map(aceptar=><button key={String(aceptar)} disabled={ocupado} className={boton} onClick={async()=>{if(ocupado)return;setOcupado(true);try{const r=await api<{mensaje:string}>(`/auth/invitaciones-staff/${i.id}`,{metodo:'POST',datos:{aceptar}});if(aceptar){const yo=await api<{usuario:typeof auth.usuarioActual}>('/auth/yo');if(yo.usuario)auth.iniciarSesionConUsuario(yo.usuario);window.dispatchEvent(new Event('tt:datos-remotos'));}setInvitaciones(prev=>prev.filter(x=>x.id!==i.id));mostrarNotificacion('Respuesta guardada',r.mensaje,'exito');}catch(e){mostrarNotificacion('No se pudo responder',e instanceof Error?e.message:'Actualiza la página.','error');}finally{setOcupado(false);}}}>{aceptar?'Aceptar invitación':'Rechazar invitación'}</button>)}</div></div>)}<p className="text-sm text-neutral-600">Después de aceptar, aparecerá la pestaña Control de acceso en tu barra superior para abrir el lector.</p></section>;
}
