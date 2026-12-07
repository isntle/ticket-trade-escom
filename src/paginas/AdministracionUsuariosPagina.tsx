import {VentanaModal} from "../componentes/ui/VentanaModal";
import { BotonRegresar } from "../componentes/ui/BotonRegresar";
import {AltaUsuarioAdministracion} from '../componentes/usuarios/AltaUsuarioAdministracion';
import {transporteApi} from '../servicios/http';
import { apiActiva } from '../servicios/modoDatos';
import { afiliacionLegible } from "../utilidades/afiliacion";
import { volverASeccion } from '../dominio/navegacion';
import React, { useRef, useState } from "react";
import {
  Users,
  Shield,
  Check,
  X,
  ShieldAlert,
  UserPlus,
  Lock,
  KeyRound,
  Calendar,
  Search,
  Filter,
  CheckCircle,
  AlertTriangle,
} from "lucide-react";
import { useAutenticacion } from "../contextos/AutenticacionContexto";
import { useDatos } from "../contextos/DatosContexto";
import { useNotificaciones } from "../contextos/NotificacionesContexto";
import { RolUsuario, Usuario } from "../tipos";
import { MATRIZ_PERMISOS_ROLES } from "../utilidades/validaciones";

interface PropiedadesAdministracionUsuarios {
  navigate: (ruta: string) => void;
}

export const AdministracionUsuariosPagina: React.FC<
  PropiedadesAdministracionUsuarios
> = ({ navigate }) => {
  const {
    todosLosUsuarios,
    asignarRolesAUsuario,
    asociarStaffAEvento,
    alternarEstadoUsuario,
    refrescarUsuarios,
  } = useAutenticacion();
  const { listaEventos } = useDatos();
  const { mostrarNotificacion } = useNotificaciones();

  const [busqueda, setBusqueda] = useState("");
  const [altaAbierta,setAltaAbierta]=useState(false);
  const [usuarioEstado,setUsuarioEstado]=useState<Usuario|null>(null),[motivoEstado,setMotivoEstado]=useState(''),[cambiandoEstado,setCambiandoEstado]=useState(false);
  const cambioEstadoPendiente=useRef(false);
  const [reenviando,setReenviando]=useState<string>();
  const envioInvitacion=useRef(false);
  const reenviarInvitacion=async(id:string)=>{
    if(envioInvitacion.current)return;envioInvitacion.current=true;setReenviando(id);
    try{const r=await transporteApi()<{mensaje:string}>('/auth/usuarios/'+id+'/invitacion',{metodo:'POST',datos:{}});await refrescarUsuarios?.();mostrarNotificacion('Invitación enviada',r.mensaje,'exito');}
    catch(error){mostrarNotificacion('No se pudo reenviar la invitación',error instanceof Error?error.message:'Inténtalo de nuevo.','error');}
    finally{envioInvitacion.current=false;setReenviando(undefined);}
  };
  const [procesandoConfirmacion,setProcesandoConfirmacion]=useState<string>();
  const confirmacionEnCurso=useRef(false);
  const confirmarCorreoAdmin=async(id:string)=>{
    if(confirmacionEnCurso.current)return;confirmacionEnCurso.current=true;setProcesandoConfirmacion('confirmar:'+id);
    try{const r=await transporteApi()<{mensaje:string}>('/auth/usuarios/'+id+'/confirmar-correo',{metodo:'POST',datos:{}});await refrescarUsuarios?.();mostrarNotificacion('Correo confirmado',r.mensaje,'exito');}
    catch(error){mostrarNotificacion('No se pudo confirmar el correo',error instanceof Error?error.message:'Inténtalo de nuevo.','error');}
    finally{confirmacionEnCurso.current=false;setProcesandoConfirmacion(undefined);}
  };
  const reenviarConfirmacionAdmin=async(id:string)=>{
    if(confirmacionEnCurso.current)return;confirmacionEnCurso.current=true;setProcesandoConfirmacion('reenviar:'+id);
    try{const r=await transporteApi()<{mensaje:string}>('/auth/usuarios/'+id+'/reenviar-confirmacion',{metodo:'POST',datos:{}});mostrarNotificacion('Enlace enviado',r.mensaje,'exito');}
    catch(error){mostrarNotificacion('No se pudo reenviar el enlace',error instanceof Error?error.message:'Inténtalo de nuevo.','error');}
    finally{confirmacionEnCurso.current=false;setProcesandoConfirmacion(undefined);}
  };
  const [filtroRol, setFiltroRol] = useState<string>("todos");

  // Modal para gestionar roles
  const [usuarioEditandoRoles, setUsuarioEditandoRoles] =
    useState<Usuario | null>(null);
  const [rolesSeleccionados, setRolesSeleccionados] = useState<RolUsuario[]>(
    [],
  );

  // Modal para asociar staff a eventos
  const [usuarioEditandoStaff, setUsuarioEditandoStaff] =
    useState<Usuario | null>(null);

  const usuariosFiltrados = todosLosUsuarios.filter((u) => {
    const coincideTexto =
      u.nombre.toLowerCase().includes(busqueda.toLowerCase()) ||
      u.correo.toLowerCase().includes(busqueda.toLowerCase()) ||
      (u.boleta && u.boleta.includes(busqueda)) ||
      (u.numeroEmpleado &&
        u.numeroEmpleado.toLowerCase().includes(busqueda.toLowerCase()));

    const coincideRol =
      filtroRol === "todos" || u.roles.includes(filtroRol as RolUsuario);

    return coincideTexto && coincideRol;
  });

  const abrirModalRoles = (u: Usuario) => {
    setUsuarioEditandoRoles(u);
    setRolesSeleccionados([...u.roles]);
  };

  const alternarRol = (r: RolUsuario) => {
    if (r === "asistente" && rolesSeleccionados.includes("asistente")) {
      mostrarNotificacion(
        "Aviso",
        "El rol de Asistente es la base y no puede removerse.",
        "informacion",
      );
      return;
    }

    if (rolesSeleccionados.includes(r)) {
      setRolesSeleccionados(rolesSeleccionados.filter((item) => item !== r));
    } else {
      setRolesSeleccionados([...rolesSeleccionados, r]);
    }
  };

  const guardarRoles = async () => {
    if (!usuarioEditandoRoles) return;
    const res = (await asignarRolesAUsuario(
      usuarioEditandoRoles.id,
      rolesSeleccionados,
    ));
    if (res.exito) {
      mostrarNotificacion("Permisos Actualizados", res.mensaje, "exito");
      setUsuarioEditandoRoles(null);
    } else {
      mostrarNotificacion("Error", res.mensaje, "error");
    }
  };

  const alternarEstado = async (u: Usuario) => {
    if(cambioEstadoPendiente.current)return;
    if(u.estaActivo&&!motivoEstado.trim()){mostrarNotificacion('Indica el motivo','Explica por qué se suspende la cuenta.','advertencia');return;}
    cambioEstadoPendiente.current=true;setCambiandoEstado(true);
    try {
    const motivo = u.estaActivo ? motivoEstado.trim() : undefined;
    const res = await alternarEstadoUsuario(u.id, motivo);
    if (res.exito) {
      setUsuarioEstado(null);
      mostrarNotificacion(
        "Estado de Cuenta Actualizado",
        res.mensaje || (u.estaActivo ? "Cuenta suspendida." : "Cuenta activada."),
        "exito",
      );
    } else {
      mostrarNotificacion("Error", res.mensaje, "error");
    }
    } catch(error){mostrarNotificacion('No se pudo cambiar el estado',error instanceof Error?error.message:'Vuelve a consultar la cuenta.','error');}
    finally {cambioEstadoPendiente.current=false;setCambiandoEstado(false);}
  };

  const abrirModalStaff = (u: Usuario) => {
    setUsuarioEditandoStaff(u);
  };

  const alternarAsignacionStaffEvento = async (idEvento: string) => {
    if (!usuarioEditandoStaff) return;
    const yaAsignado =
      usuarioEditandoStaff.eventosAsignadosStaff?.includes(idEvento) || false;
    const res = (await asociarStaffAEvento(
      usuarioEditandoStaff.id,
      idEvento,
      !yaAsignado,
    ));
    if (res.exito) {
      mostrarNotificacion("Staff Actualizado", res.mensaje, "exito");
      // Actualizar estado local del modal
      const actuales = usuarioEditandoStaff.eventosAsignadosStaff || [];
      const nuevos = yaAsignado
        ? actuales.filter((id) => id !== idEvento)
        : [...actuales, idEvento];
      setUsuarioEditandoStaff({
        ...usuarioEditandoStaff,
        eventosAsignadosStaff: nuevos,
      });
    } else {
      mostrarNotificacion(
        "No se pudo actualizar el staff",
        res.mensaje || "Inténtalo de nuevo.",
        "error",
      );
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 animate-in fade-in duration-200">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
        <BotonRegresar destino="Volver a la cartelera" alVolver={() => navigate(volverASeccion("/eventos"))} />

        <button
          type="button"
          onClick={() => apiActiva ? setAltaAbierta(true) : navigate("/registro")}
          className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#7a132b] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#620f23] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7a132b]"
        >
          <UserPlus size={17} aria-hidden="true" />
          <span>Registrar usuario</span>
        </button>
      </div>

      <div className="mb-6">
        <span className="text-[11px] font-bold text-[#7a132b] uppercase tracking-wider">
          Módulo Técnico y de Soporte TI
        </span>
        <h1 className="text-2xl font-extrabold text-neutral-900 tracking-tight mt-0.5">
          Administración de Cuentas, Roles y Permisos
        </h1>
        <p className="text-xs text-neutral-500 mt-1">
          Gestiona el estado de las cuentas y
          asocia al personal operativo con sus eventos.
        </p>
      </div>

      <nav aria-label="Herramientas de Administración" className="mb-6 flex flex-wrap gap-3 text-sm">
        {[
          { ruta: "/admin/recintos", etiqueta: "Recintos y mantenimiento" },
          { ruta: "/admin/expedientes", etiqueta: "Revisar expedientes" },
          { ruta: "/admin/jefaturas", etiqueta: "Jefaturas de academia y periodos" },
          { ruta: "/admin/staff", etiqueta: "Asignar personal de acceso" },
          { ruta: "/admin/bitacora", etiqueta: "Bitácora institucional" },
          { ruta: "/pruebas/resultados", etiqueta: "Resultados de evaluación" },
        ].map(({ ruta, etiqueta }) => (
          <button key={ruta} type="button" onClick={() => navigate(ruta)}
            className="rounded-xl border border-neutral-200 bg-white p-3 text-left font-semibold hover:border-[#7a132b] hover:bg-[#7a132b]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7a132b]">
            {etiqueta}
          </button>
        ))}
      </nav>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Cuentas de usuario</h2>
        <button type="button" onClick={() => navigate("/admin/restricciones")}
          className="rounded-lg px-2 py-2 text-sm font-semibold text-[#7a132b] hover:bg-[#7a132b]/5 focus-visible:outline-2 focus-visible:outline-[#7a132b]">
          Restricciones de cuentas
        </button>
      </div>
      {/* Barra de Filtros y Búsqueda */}
      <div className="bg-white rounded-2xl border border-neutral-200 p-4 mb-6 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="relative w-full sm:w-80">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            placeholder="Buscar por nombre, correo, boleta o empleado..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs focus:border-[#7a132b]"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Filter className="w-3.5 h-3.5 text-neutral-400" />
          <span className="text-neutral-500 font-semibold text-[11px]">
            Filtrar por Rol:
          </span>
          <select
            value={filtroRol}
            onChange={(e) => setFiltroRol(e.target.value)}
            className="px-2.5 py-1.5 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-semibold text-neutral-800"
          >
            <option value="todos">Todos los roles</option>
            <option value="asistente">Asistente</option>
            <option value="organizador">Organizador</option>
            <option value="staff">Staff de Acceso</option>
            <option value="subdireccion">Subdirección</option>
            <option value="admin">Administrador TI</option>
          </select>
        </div>
      </div>

      {/* Tabla de Usuarios */}
      <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden shadow-xs mb-8">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 uppercase font-bold text-[10px] tracking-wider">
              <tr>
                <th className="px-5 py-3.5">Usuario / Correo</th>
                <th className="px-5 py-3.5">Afiliación</th>
                <th className="px-5 py-3.5">Identificador IPN</th>
                <th className="px-5 py-3.5">Roles Asignados</th>
                <th className="px-5 py-3.5">Eventos Staff</th>
                <th className="px-5 py-3.5">Estado</th>
                {!apiActiva && <th className="px-5 py-3.5 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {usuariosFiltrados.map((u) => (
                <tr
                  key={u.id}
                  className="hover:bg-neutral-50/50 transition-colors"
                >
                  <td className="px-5 py-3.5">
                    <div className="font-bold text-neutral-900">{u.nombre}</div>
                    <div className="text-[11px] text-neutral-400 font-mono">
                      {u.correo}
                    </div>
                  </td>

                  <td className="px-5 py-3.5">
                    <span className="px-2 py-0.5 rounded-md bg-neutral-100 text-neutral-700 capitalize font-medium text-[11px]">
                      {afiliacionLegible(u.afiliacion)}
                    </span>
                  </td>

                  <td className="px-5 py-3.5 font-mono text-neutral-700 text-[11px]">
                    {u.boleta ? (
                      <span title="Boleta ESCOM">Boleta: {u.boleta}</span>
                    ) : u.numeroEmpleado ? (
                      <span title="Empleado IPN">Emp: {u.numeroEmpleado}</span>
                    ) : u.nombreOrganizacion ? (
                      <span title="Entidad">{u.nombreOrganizacion}</span>
                    ) : (
                      <span className="text-neutral-400">N/A</span>
                    )}
                  </td>

                  <td className="px-5 py-3.5">
                    <div className="flex flex-wrap gap-1">
                      {u.roles.map((r) => (
                        <span
                          key={r}
                          className="px-2 py-0.5 rounded-md bg-neutral-100 border border-neutral-200 text-neutral-700 font-semibold text-[10px] capitalize"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  </td>

                  <td className="px-5 py-3.5">
                    {u.roles.includes("staff") ? (
                      <button
                        type="button"
                        onClick={() => abrirModalStaff(u)}
                        className="text-[11px] font-bold text-purple-700 hover:text-purple-900 underline cursor-pointer"
                      >
                        {u.eventosAsignadosStaff?.length || 0} asignados
                      </button>
                    ) : (
                      <span className="text-neutral-300">—</span>
                    )}
                  </td>

                  <td className="px-5 py-3.5">
                    {!u.estaDesactivada && u.invitacionPendiente ? <div className="space-y-2"><span className="block text-xs font-semibold text-neutral-600">Invitación pendiente</span><button type="button" disabled={!!reenviando} onClick={()=>void reenviarInvitacion(u.id)} className="text-xs font-semibold text-[#7a132b] underline disabled:opacity-50">{reenviando===u.id?'Enviando…':'Reenviar invitación'}</button></div> : !u.estaDesactivada && u.correoConfirmado===false ? <div className="space-y-1.5"><span className="block text-xs font-semibold text-amber-800">Correo pendiente de confirmar</span>{apiActiva && <div className="flex flex-wrap gap-2"><button type="button" disabled={!!procesandoConfirmacion} onClick={()=>void confirmarCorreoAdmin(u.id)} className="rounded-md bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer">{procesandoConfirmacion==='confirmar:'+u.id?'Confirmando…':'Confirmar correo'}</button><button type="button" disabled={!!procesandoConfirmacion} onClick={()=>void reenviarConfirmacionAdmin(u.id)} className="text-[11px] font-semibold text-[#7a132b] underline disabled:opacity-50 cursor-pointer">{procesandoConfirmacion==='reenviar:'+u.id?'Enviando…':'Reenviar enlace'}</button></div>}</div> : <button
                      type="button"
                      onClick={() => {setMotivoEstado('');setUsuarioEstado(u);}}
                      className={`inline-flex items-center gap-1 font-bold text-[11px] cursor-pointer ${
                        u.estaActivo
                          ? "text-emerald-700"
                          : "text-neutral-400 line-through"
                      }`}
                    >
                      {u.estaActivo ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Activo</span>
                        </>
                      ) : (
                        <>
                          <X className="w-3.5 h-3.5" />
                          <span>Suspendido</span>
                        </>
                      )}
                    </button>}
                  </td>

                  {!apiActiva && (
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => abrirModalRoles(u)}
                      className="px-2.5 py-1 rounded-lg border border-neutral-200 hover:border-neutral-400 text-neutral-700 font-semibold text-[11px] transition-colors"
                    >
                      Editar Roles
                    </button>
                  </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Matriz de Permisos Institucional como Referencia */}
      <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-xs">
        <h2 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2 mb-4">
          <Shield className="w-4 h-4 text-[#7a132b]" />
          <span>Matriz Oficial de Capacidades y Permisos por Rol</span>
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          {MATRIZ_PERMISOS_ROLES.map((matriz) => (
            <div
              key={matriz.rol}
              className="p-4 bg-neutral-50 rounded-xl border border-neutral-200 flex flex-col justify-between"
            >
              <div>
                <span className="font-bold text-neutral-900 text-sm block mb-1">
                  {matriz.nombre}
                </span>
                <p className="text-[11px] text-neutral-500 mb-3">
                  {matriz.descripcion}
                </p>
                <ul className="space-y-1.5 text-[11px] text-neutral-700">
                  {matriz.permisos.map((p, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span className="text-[#7a132b] font-bold mt-0.5">•</span>
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ========================================================================= */}
      {usuarioEstado && <VentanaModal estaAbierto titulo={usuarioEstado.estaActivo?'Suspender cuenta':'Activar cuenta'} alCerrar={()=>{if(!cambiandoEstado)setUsuarioEstado(null);}}>
        <p className="text-sm leading-6 text-neutral-600">{usuarioEstado.estaActivo?'Se suspenderá el acceso a la cuenta de ':'Se habilitará el acceso a la cuenta de '}<strong>{usuarioEstado.nombre}</strong>.</p>
        <form noValidate className="mt-4 space-y-4" onSubmit={e=>{e.preventDefault();void alternarEstado(usuarioEstado);}}>
          {usuarioEstado.estaActivo && <label className="block text-sm font-semibold">Motivo de suspensión<textarea maxLength={500} disabled={cambiandoEstado} value={motivoEstado} onChange={e=>setMotivoEstado(e.target.value)} className="mt-2 block w-full rounded-xl border border-neutral-300 p-3 text-sm"/></label>}
          <div className="flex justify-end gap-3"><button type="button" disabled={cambiandoEstado} onClick={()=>setUsuarioEstado(null)} className="rounded-xl border px-4 py-2.5 text-sm font-semibold">Cancelar</button><button disabled={cambiandoEstado} className="rounded-xl bg-[#7a132b] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{cambiandoEstado?'Guardando…':'Confirmar cambio'}</button></div>
        </form>
      </VentanaModal>}
      {altaAbierta && <AltaUsuarioAdministracion alCerrar={()=>setAltaAbierta(false)}/>}
      {/* MODAL 1: EDITAR ROLES                                                     */}
      {/* ========================================================================= */}
      {usuarioEditandoRoles && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-xl border border-neutral-200 text-xs animate-in zoom-in-95">
            <h3 className="text-base font-bold text-neutral-900 mb-1">
              Configurar Roles de Usuario
            </h3>
            <p className="text-neutral-500 text-[11px] mb-4">
              {usuarioEditandoRoles.nombre} ({usuarioEditandoRoles.correo})
            </p>

            <div className="space-y-2 mb-6">
              {(
                [
                  "asistente",
                  "organizador",
                  "staff",
                  "subdireccion",
                  "admin",
                ] as RolUsuario[]
              ).map((rol) => {
                const seleccionado = rolesSeleccionados.includes(rol);
                return (
                  <button
                    key={rol}
                    type="button"
                    onClick={() => alternarRol(rol)}
                    className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-left transition-all ${
                      seleccionado
                        ? "border-[#7a132b] bg-[#7a132b]/5 text-[#7a132b] font-bold"
                        : "border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                    }`}
                  >
                    <span className="capitalize">{rol}</span>
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center text-[10px] ${
                        seleccionado
                          ? "border-[#7a132b] bg-[#7a132b] text-white"
                          : "border-neutral-300"
                      }`}
                    >
                      {seleccionado && "✓"}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="mb-4 text-sm text-neutral-500">La asignación de jefes de academia corresponde a Subdirección.</p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setUsuarioEditandoRoles(null)}
                className="px-4 py-2 border rounded-xl font-semibold text-neutral-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={guardarRoles}
                className="px-5 py-2 bg-[#7a132b] text-white rounded-xl font-bold hover:bg-[#620f23]"
              >
                Guardar Roles
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: ASOCIAR STAFF A EVENTOS                                          */}
      {/* ========================================================================= */}
      {usuarioEditandoStaff && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-xl border border-neutral-200 text-xs animate-in zoom-in-95">
            <h3 className="text-base font-bold text-neutral-900 mb-1 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-purple-700" />
              <span>Asociar Staff con Eventos Oficiales</span>
            </h3>
            <p className="text-neutral-500 text-[11px] mb-4">
              Selecciona los eventos donde{" "}
              <strong className="text-neutral-800">
                {usuarioEditandoStaff.nombre}
              </strong>{" "}
              tendrá autorización de escaneo y acceso.
            </p>

            <div className="space-y-2 max-h-72 overflow-y-auto mb-6 pr-1">
              {listaEventos.map((ev) => {
                const asignado =
                  usuarioEditandoStaff.eventosAsignadosStaff?.includes(ev.id) ||
                  false;
                return (
                  <div
                    key={ev.id}
                    onClick={() => alternarAsignacionStaffEvento(ev.id)}
                    className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                      asignado
                        ? "border-purple-300 bg-purple-50/80 text-purple-950 font-bold"
                        : "border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                    }`}
                  >
                    <div>
                      <div className="text-xs">{ev.titulo}</div>
                      <div className="text-[10px] text-neutral-400 font-normal mt-0.5">
                        {ev.fechas[0]?.fecha} · {ev.categoria}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        asignado
                          ? "bg-purple-600 text-white"
                          : "bg-neutral-100 text-neutral-500"
                      }`}
                    >
                      {asignado ? "Asignado" : "Sin asignar"}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setUsuarioEditandoStaff(null)}
                className="px-5 py-2 bg-neutral-900 text-white rounded-xl font-bold hover:bg-neutral-800"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
