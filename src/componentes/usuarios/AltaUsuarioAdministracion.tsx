import React,{useRef,useState} from 'react';
import {VentanaModal} from '../ui/VentanaModal';
import {AvisoResultado} from '../ui/AvisoResultado';
import {useNotificaciones} from '../../contextos/NotificacionesContexto';
import {useAutenticacion} from '../../contextos/AutenticacionContexto';
import {transporteApi} from '../../servicios/http';
const api=transporteApi();
const campo='mt-1 block w-full rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7a132b]/20';
export function AltaUsuarioAdministracion({alCerrar}:{alCerrar:()=>void}) {
 const [perfil,setPerfil]=useState('Estudiante'),[ocupado,setOcupado]=useState(false),[errorAlta,setErrorAlta]=useState('');
 const pendiente=useRef(false);
 const {mostrarNotificacion}=useNotificaciones(); const auth=useAutenticacion();
 return <VentanaModal estaAbierto titulo="Registrar usuario" subtitulo="Administración de cuentas" anchoMaximo="2xl" alCerrar={()=>{if(!pendiente.current)alCerrar();}}>
  <p className="mb-5 text-sm leading-6 text-neutral-600">La persona recibirá un enlace para confirmar su correo y crear su contraseña. Tu sesión de Administración seguirá abierta. La verificación para organizar eventos se tramita por separado.</p>
  <form noValidate className="space-y-4" onSubmit={async e=>{
   e.preventDefault(); if(pendiente.current)return; pendiente.current=true;setOcupado(true);setErrorAlta('');
   const f=new FormData(e.currentTarget);const datos=Object.fromEntries(f.entries());
   try{const r=await api<{mensaje:string}>('/auth/usuarios',{metodo:'POST',datos:{...datos,rol:perfil}});await auth.refrescarUsuarios?.();alCerrar();mostrarNotificacion('Usuario registrado',r.mensaje,'exito');}
   catch(error){setErrorAlta(error instanceof Error?error.message:'Revisa los datos e inténtalo de nuevo.');}
   finally{pendiente.current=false;setOcupado(false);}
  }}>
   {errorAlta && <AvisoResultado titulo="No se pudo registrar al usuario" mensaje={errorAlta} tipo="error" alCerrar={()=>setErrorAlta('')} />}
   <fieldset disabled={ocupado} className="grid gap-4 sm:grid-cols-2">
    <label className="text-sm font-semibold sm:col-span-2">Perfil<select className={campo} value={perfil} onChange={e=>{setPerfil(e.target.value);setErrorAlta('');}}><option>Estudiante</option><option>Empleado del IPN</option><option>Externo</option></select></label>
    <label className="text-sm font-semibold sm:col-span-2">Nombres<input name="nombres" autoComplete="given-name" maxLength={120} className={campo}/></label>
    <label className="text-sm font-semibold">Primer apellido<input name="primerApellido" autoComplete="family-name" maxLength={100} className={campo}/></label>
    <label className="text-sm font-semibold">Segundo apellido (opcional)<input name="segundoApellido" maxLength={100} className={campo}/></label>
    <label className="text-sm font-semibold sm:col-span-2">Correo electrónico<input name="correo" type="email" autoComplete="email" maxLength={320} className={campo}/><span className="mt-1 block text-xs font-normal text-neutral-500">{perfil==='Estudiante'?'Debe terminar exactamente en @alumno.ipn.mx':perfil==='Empleado del IPN'?'Debe terminar exactamente en @ipn.mx':'Correo de contacto de la persona'}</span></label>
    {perfil==='Estudiante'&&<label className="text-sm font-semibold sm:col-span-2">Boleta<input name="boleta" maxLength={10} placeholder="Ej. 2024630123 o PE12345678" className={campo}/><span className="mt-1 block text-xs font-normal text-neutral-500">10 dígitos iniciando con año (19xx/20xx) o prefijo PE/PP + 8 dígitos.</span></label>}
    {perfil==='Empleado del IPN'&&<label className="text-sm font-semibold sm:col-span-2">RFC<input name="rfc" maxLength={13} placeholder="Ej. ABCD900101XYZ" className={campo}/><span className="mt-1 block text-xs font-normal text-neutral-500">RFC válido de 12 o 13 caracteres.</span></label>}
   </fieldset>
   <div className="flex flex-wrap justify-end gap-3 border-t border-neutral-100 pt-4"><button type="button" disabled={ocupado} onClick={alCerrar} className="rounded-xl border px-4 py-2.5 text-sm font-semibold">Cancelar</button><button disabled={ocupado} className="rounded-xl bg-[#7a132b] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{ocupado?'Registrando…':'Registrar y enviar invitación'}</button></div>
  </form>
 </VentanaModal>;
}
