import { BotonRegresar } from "./componentes/ui/BotonRegresar";
import { DistribucionActividadRemota } from "./paginas/DistribucionActividadRemota";
import { apiActiva } from './servicios/modoDatos';
import { GestionAcademicaPagina } from "./paginas/GestionAcademicaPagina";
import { modoDemostracionActivo } from './dominio/demostracion';
import { modoPruebasActivo } from './dominio/pruebasUsabilidad';
import { DockPruebasUsabilidad } from './componentes/pruebas/DockPruebasUsabilidad';
import { ResultadosEvaluacionPagina } from './paginas/ResultadosEvaluacionPagina';
import { PanelPruebasUsabilidadPagina } from './paginas/PanelPruebasUsabilidadPagina';
import { esRegreso, alternativaRegreso, destinoInternoSeguro, volverASeccion } from './dominio/navegacion';
import { CatalogoRecintosPagina } from "./paginas/CatalogoRecintosPagina";
import React, { useState, useEffect } from "react";

// Proveedores de Estado Global Institucional
import { ProveedorAutenticacion, useAutenticacion } from "./contextos";
import { ProveedorDatos } from "./contextos";
import { ProveedorNotificaciones } from "./contextos";
import { ShieldAlert, UserCheck } from "lucide-react";

// Componentes de Estructura y Navegación
import { BarraSuperior, PieDePagina, ExploradorCasosUso } from "./componentes";

// Páginas de los 4 Subsistemas de Ticket Trade ESCOM
import {
  CarteleraEventosPagina,
  DetalleEventoPagina,
  SeleccionAsientoPagina,
  MisBoletosPagina,
  SolicitudEventoPagina,
  DetalleSolicitudPagina,
  PanelOrganizadorPagina,
  ConfiguracionEventoPagina,
  GestionBoletosEspecialesPagina,
  GestionInscripcionesPagina,
  PanelTaquillaParticipacionPagina,
  EditorArreglosPagina,
  PanelSubdireccionPagina,
  EscaneoStaffPagina,
  HistorialAccesosPagina,
  OcupabilidadVivoPagina,
  AdministracionUsuariosPagina,
  PerfilUsuarioPagina,
  AutenticacionPagina,
  AdministracionRecintosPagina,
} from "./paginas";
import { GestionIdentidadPagina } from "./paginas/GestionIdentidadPagina";
import { ConfirmacionCorreoPagina } from "./paginas/ConfirmacionCorreoPagina";
import {ActivacionCuentaPagina} from './paginas/ActivacionCuentaPagina';

/**
 * Componente principal de contenido y enrutador SPA
 * Maneja la navegación fluida mediante historial del navegador
 */
function ContenidoApp() {
  const [rutaActual, setRutaActual] = useState<string>(() => {
    return window.location.pathname || "/";
  });

  const [parametrosBusqueda, setParametrosBusqueda] = useState<string>(() => {
    return window.location.search || "";
  });

  const [modoPruebas, setModoPruebas] = useState<boolean>(() => modoPruebasActivo());

  // Escuchar eventos de navegación del navegador (adelante / atrás)
  useEffect(() => {
    const alCambiarHistorial = () => {
      setRutaActual(window.location.pathname || "/");
      setParametrosBusqueda(window.location.search || "");
      setModoPruebas(modoPruebasActivo());
      requestAnimationFrame(()=>window.scrollTo({top:window.history.state?.scrollTT || 0,behavior:"instant"}));
    };
    window.addEventListener("popstate", alCambiarHistorial);
    return () => window.removeEventListener("popstate", alCambiarHistorial);
  }, []);

  // Función de navegación centralizada
  const navegarA = (rutaConParametros: string) => {
    if (esRegreso(rutaConParametros)) {
      const origen = window.history.state?.origenTT;
      if (origen && destinoInternoSeguro(origen,'') && origen !== window.location.pathname+window.location.search+window.location.hash) { window.history.back(); return; }
      rutaConParametros = alternativaRegreso(rutaConParametros);
    }
    rutaConParametros = destinoInternoSeguro(rutaConParametros);
    const actual = window.location.pathname + window.location.search + window.location.hash;
    if (actual === rutaConParametros) return;
    const url = new URL(rutaConParametros, window.location.origin);
    if (modoDemostracionActivo() && !url.searchParams.has('demo')) url.searchParams.set('demo','1');
    if (modoPruebasActivo() && !url.searchParams.has('pruebas')) url.searchParams.set('pruebas','1');
    rutaConParametros = url.pathname + url.search + url.hash;
    window.history.replaceState({...window.history.state,scrollTT:window.scrollY},'',actual);
    const acceso = ['/login','/registro','/confirmar-correo'].includes(window.location.pathname);
    // Autenticarse para continuar la misma operación no debe duplicarla en el historial.
    const accesoParaContinuar = !acceso && ['/login','/confirmar-correo'].includes(url.pathname) && url.searchParams.get('continuar') === actual;
    const origen = acceso || accesoParaContinuar ? window.history.state?.origenTT : actual;
    const estado = {origenTT:origen===rutaConParametros?undefined:origen, scrollTT:0};
    if (accesoParaContinuar || acceso && !['/login','/registro','/confirmar-correo'].includes(url.pathname)) window.history.replaceState(estado,'',rutaConParametros);
    else window.history.pushState(estado, '', rutaConParametros);
    setRutaActual(url.pathname);
    setParametrosBusqueda(url.search);
    setModoPruebas(modoPruebasActivo());
    window.dispatchEvent(new Event('tt:navegacion'));
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const { usuarioActual, rolActivo, cambiarRolActivo } = useAutenticacion();

  const esDistribucionAnterior = ["/distribucion", "/arreglos", "/editor-asientos", "/recintos/distribucion"].includes(rutaActual);
  const inicioDistribucion = rolActivo === "subdireccion" ? "/subdireccion" : rolActivo === "admin" ? "/admin" : "/organizador";
  useEffect(() => {
    if (!esDistribucionAnterior || !usuarioActual || !["organizador", "subdireccion", "admin"].includes(rolActivo)) return;
    const ubicacion = new URL(inicioDistribucion, window.location.origin);
    if (modoDemostracionActivo()) ubicacion.searchParams.set("demo", "1");
    window.history.replaceState({ scrollTT: 0 }, "", ubicacion.pathname + ubicacion.search);
    setRutaActual(ubicacion.pathname);
    setParametrosBusqueda(ubicacion.search);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [esDistribucionAnterior, inicioDistribucion, rolActivo, usuarioActual]);

  // Parámetros de consulta (query params)
  const parametrosUrl = new URLSearchParams(parametrosBusqueda);
  useEffect(() => {
    const interfaz = new URLSearchParams(parametrosBusqueda).get('interfaz');
    if (!interfaz) return;
    const cuadro = requestAnimationFrame(() => {
      const destino = [...document.querySelectorAll<HTMLElement>('[data-interfaz]')].find(nodo => nodo.dataset.interfaz === interfaz);
      destino?.scrollIntoView({block:'start',behavior:'instant'});
      destino?.focus({preventScroll:true});
    });
    return () => cancelAnimationFrame(cuadro);
  }, [rutaActual,parametrosBusqueda]);

  // Mapeo declarativo de rutas de la aplicación
  const renderizarRuta = () => {
    // Protección de rutas administrativas para Alumnos / Asistentes
    const esRutaOrganizador =
      (rutaActual.startsWith("/organizador") &&
        !rutaActual.startsWith("/organizador/solicitudes")) ||
      esDistribucionAnterior;

    const esRutaSubdireccion = rutaActual.startsWith("/subdireccion");
    const esRutaAdministracion = rutaActual.startsWith("/admin");
    const esRutaStaff =
      rutaActual === "/staff" || rutaActual.startsWith("/staff/");
    const esRutaAdministrativa =
      esRutaOrganizador ||
      esRutaSubdireccion ||
      esRutaAdministracion ||
      esRutaStaff;

    const rolesPermitidos: string[] = esRutaAdministracion
      ? ["admin"]
      : esRutaSubdireccion
        ? ["subdireccion", "admin"]
        : esRutaStaff && rutaActual === "/staff/historial"
          ? ["organizador", "subdireccion", "admin"]
          : esRutaStaff && rutaActual.startsWith("/staff/ocupacion")
            ? ["staff", "organizador", "admin"]
            : esRutaStaff
              ? ["staff", "organizador", "admin"]
              : ["organizador", "subdireccion", "admin"];

    const tieneRolActivoAutorizado = rolesPermitidos.includes(rolActivo);

    if (esRutaAdministrativa && !tieneRolActivoAutorizado) {
      const tieneRolAutorizado = usuarioActual
        ? usuarioActual.roles.some((r) => rolesPermitidos.includes(r))
        : false;
      const nombreModulo = esRutaAdministracion
        ? "Administración"
        : esRutaSubdireccion
          ? "Subdirección"
          : esRutaStaff && rutaActual === '/staff/historial'
            ? 'organizadores, Subdirección o Administración'
          : esRutaStaff
            ? "personal de acceso"
            : "organizadores";

      return (
        <section className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-14" aria-labelledby="titulo-acceso-restringido">
          <div className="rounded-2xl border border-neutral-200 bg-white p-5 sm:p-7">
            <div className="mb-5 flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#7a132b]/5 text-[#7a132b]">
                <ShieldAlert className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="mb-1 text-sm font-semibold text-[#7a132b]">Permisos de tu cuenta</p>
                <h1 id="titulo-acceso-restringido" className="text-xl font-bold leading-tight text-neutral-900 sm:text-2xl">
                  Esta sección requiere otro perfil
                </h1>
              </div>
            </div>
            <p className="mb-6 text-sm leading-6 text-neutral-600">
              {tieneRolAutorizado
                ? `Tu cuenta tiene acceso a ${nombreModulo}, pero estás usando otro perfil. Cambia al perfil autorizado para continuar.`
                : `Esta sección está disponible para ${nombreModulo}. Tu cuenta no tiene ese permiso. Puedes seguir consultando la cartelera o revisar tus permisos en Mi perfil.`}
            </p>

            <div className="flex flex-col gap-3 border-t border-neutral-100 pt-5 sm:flex-row sm:flex-wrap sm:items-center [&>button]:mb-0 [&>button]:justify-center">
              <BotonRegresar destino="Volver a la cartelera" alVolver={() => navegarA(volverASeccion("/eventos"))} />
              {tieneRolAutorizado ? (
                <button
                  type="button"
                  onClick={() => {
                    if (usuarioActual) {
                      const primerRol = usuarioActual.roles.find((r) =>
                        rolesPermitidos.includes(r),
                      );
                      if (primerRol) cambiarRolActivo(primerRol);
                    }
                  }}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#7a132b] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#620f23] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7a132b]"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Usar un perfil autorizado</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navegarA("/perfil")}
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-[#7a132b] hover:border-[#7a132b] hover:bg-[#7a132b]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7a132b]"
                >
                  <span>Ver mi perfil</span>
                </button>
              )}
            </div>
          </div>
        </section>
      );
    }
    // -------------------------------------------------------------
    // SUBSISTEMA 03: MOTOR DE TAQUILLA Y CARTELERA DE ASISTENTE
    // -------------------------------------------------------------
    if (rutaActual === "/" || rutaActual === "/eventos") {
      return <CarteleraEventosPagina navigate={navegarA} />;
    }

    if (rutaActual.match(/^\/eventos\/[^/]+\/reservar$/)) {
      const segmentos = rutaActual.split("/");
      const idEvento = segmentos[2];
      const idFecha = parametrosUrl.get("dateId") || "";
      return (
        <SeleccionAsientoPagina
          key={idEvento + ":" + idFecha}
          eventId={idEvento}
          dateId={idFecha}
          accessKey={parametrosUrl.get("key") || undefined}
          navigate={navegarA}
        />
      );
    }

    if (rutaActual.startsWith("/eventos/")) {
      const segmentos = rutaActual.split("/");
      const idEvento = segmentos[2];
      const claveAcceso = parametrosUrl.get("key") || undefined;
      return (
        <DetalleEventoPagina
          eventId={idEvento}
          accessKey={claveAcceso}
          navigate={navegarA}
        />
      );
    }

    if (rutaActual === "/mis-reservaciones") {
      return <MisBoletosPagina navigate={navegarA} />;
    }

    // -------------------------------------------------------------
    // SUBSISTEMA 02: ORGANIZACIÓN, RECINTOS Y ARREGLOS
    // -------------------------------------------------------------
    if (rutaActual === "/recintos")
      return <CatalogoRecintosPagina navigate={navegarA} />;
    const bloqueosAdministracion = rolActivo === "admin"
      && rutaActual === "/subdireccion" && parametrosUrl.get("tab") === "bloqueos";
    if (rutaActual === "/admin/recintos" || bloqueosAdministracion)
      return (
        <AdministracionRecintosPagina modo="catalogo" verBloqueos={parametrosUrl.get("tab") === "bloqueos"} navigate={navegarA} />
      );
    if (rutaActual === "/admin/ocupaciones")
      return (
        <AdministracionRecintosPagina modo="ocupaciones" navigate={navegarA} />
      );

    if (
      rutaActual === "/solicitar-evento" ||
      rutaActual === "/organizador/solicitudes/nueva"
    ) {
      return (
        <SolicitudEventoPagina
          key={[usuarioActual?.id || 'anon',parametrosUrl.get('editar') || 'nueva',parametrosUrl.get('tipo'),parametrosUrl.get('recinto'),parametrosUrl.get('distribucion'),parametrosUrl.get('interfaz')].join(':')}
          navigate={navegarA}
          requestId={parametrosUrl.get("editar") || undefined}
        />
      );
    }

    if (rutaActual.startsWith("/organizador/solicitudes/")) {
      const segmentos = rutaActual.split("/");
      const idSolicitud = segmentos[3];
      return (
        <DetalleSolicitudPagina requestId={idSolicitud} navigate={navegarA} />
      );
    }

    if (
      rutaActual.match(
        /^\/organizador\/eventos\/[^/]+\/fechas\/[^/]+\/arreglos$/,
      )
    ) {
      const segmentos = rutaActual.split("/");
      const idEvento = segmentos[3];
      const idFecha = segmentos[5];
      if (apiActiva) return <DistribucionActividadRemota key={idEvento + "/" + idFecha} eventId={idEvento} dateId={idFecha} navigate={navegarA} />;
      return (
        <EditorArreglosPagina
          eventId={idEvento}
          dateId={idFecha}
          navigate={navegarA}
        />
      );
    }

    if (
      rutaActual.match(/^\/organizador\/eventos\/[^/]+\/boletos-especiales$/)
    ) {
      const segmentos = rutaActual.split("/");
      const idEvento = segmentos[3];
      return (
        <GestionBoletosEspecialesPagina
          eventId={idEvento}
          navigate={navegarA}
        />
      );
    }

    if (rutaActual.match(/^\/organizador\/eventos\/[^/]+\/inscripciones$/)) {
      const segmentos = rutaActual.split("/");
      const idEvento = segmentos[3];
      return (
        <GestionInscripcionesPagina eventId={idEvento} navigate={navegarA} />
      );
    }

    if (
      rutaActual.match(
        /^\/organizador\/eventos\/[^/]+\/taquilla-participacion$/,
      )
    ) {
      const segmentos = rutaActual.split("/");
      const idEvento = segmentos[3];
      return (
        <PanelTaquillaParticipacionPagina
          eventId={idEvento}
          navigate={navegarA}
        />
      );
    }

    if (esDistribucionAnterior) return null;

    if (rutaActual.startsWith("/organizador/eventos/")) {
      const segmentos = rutaActual.split("/");
      const idEvento = segmentos[3];
      return (
        <ConfiguracionEventoPagina eventId={idEvento} navigate={navegarA} />
      );
    }

    if (rutaActual === "/organizador/staff" || rutaActual === "/admin/staff")
      return <GestionIdentidadPagina vista="staff" navigate={navegarA} />;
    if (rutaActual === "/mis-solicitudes")
      return <PanelOrganizadorPagina soloSolicitudes navigate={navegarA} />;
    if (
      rutaActual === "/organizador" ||
      rutaActual === "/organizador/eventos"
    ) {
      return <PanelOrganizadorPagina navigate={navegarA} />;
    }

    if (rutaActual === "/subdireccion/verificaciones") return <GestionIdentidadPagina vista="revision" navigate={navegarA}/>;
    if (rutaActual === "/subdireccion/restricciones")
      return (
        <GestionIdentidadPagina vista="restricciones" navigate={navegarA} />
      );
    if (rutaActual.startsWith("/subdireccion/solicitudes/"))
      return (
        <DetalleSolicitudPagina
          requestId={rutaActual.split("/")[3]}
          navigate={navegarA}
        />
      );

    // Operaciones Institucionales de Subdirección
    if (rutaActual.startsWith("/subdireccion")) {
      if (rutaActual === "/subdireccion/recintos")
        return (
          <AdministracionRecintosPagina modo="catalogo" navigate={navegarA} />
        );
      if (rutaActual === "/subdireccion/ocupaciones")
        return (
          <AdministracionRecintosPagina
            modo="ocupaciones"
            navigate={navegarA}
          />
        );
      const tab = parametrosUrl.get("tab");
      const pestañaInicial = [
        "solicitudes",
        "agenda",
        "bloqueos",
        "evento_directo",
      ].includes(tab || "")
        ? (tab as "solicitudes" | "agenda" | "bloqueos" | "evento_directo")
        : "solicitudes";
      return (
        <PanelSubdireccionPagina
          navigate={navegarA}
          initialTab={pestañaInicial}
        />
      );
    }

    // -------------------------------------------------------------
    // SUBSISTEMA 04: CONTROL DE ACCESO (CHECK-IN) Y OCUPABILIDAD
    // -------------------------------------------------------------
    if (rutaActual === "/staff" || rutaActual === "/staff/checkin") {
      return (
        <EscaneoStaffPagina
          navigate={navegarA}
          initialEventId={parametrosUrl.get("eventId") || undefined}
          initialDateId={parametrosUrl.get("dateId") || undefined}
        />
      );
    }

    if (rutaActual === "/staff/historial") {
      return (
        <HistorialAccesosPagina
          navigate={navegarA}
          initialEventId={parametrosUrl.get("eventId") || undefined}
          initialDateId={parametrosUrl.get("dateId") || undefined}
        />
      );
    }

    if (rutaActual.startsWith("/staff/ocupacion")) {
      const idEvento = parametrosUrl.get("eventId") || undefined;
      const idFecha = parametrosUrl.get("dateId") || undefined;
      return (
        <OcupabilidadVivoPagina
          navigate={navegarA}
          initialEventId={idEvento}
          initialDateId={idFecha}
        />
      );
    }

    // -------------------------------------------------------------
    // SUBSISTEMA 01: IDENTIDAD, PERFILES Y ADMINISTRACIÓN TÉCNICA
    // -------------------------------------------------------------
    if (rutaActual === "/admin/bitacora") {
      return <HistorialAccesosPagina navigate={navegarA} vistaInicial="bitacora" />;
    }
    if (rutaActual === "/admin/expedientes")
      return <GestionIdentidadPagina vista="revision" navigate={navegarA} />;
    if (rutaActual === "/admin/restricciones")
      return (
        <GestionIdentidadPagina vista="restricciones" navigate={navegarA} />
      );
    if (
      rutaActual === "/admin/jefaturas" ||
      rutaActual === "/admin/jefes-academia" ||
      rutaActual === "/admin/periodos"
    ) {
      return <GestionAcademicaPagina navigate={navegarA} />;
    }
    if (rutaActual.startsWith("/admin")) {
      return <AdministracionUsuariosPagina navigate={navegarA} />;
    }

    if (
      rutaActual === "/mi-expediente" ||
      rutaActual === "/identidad/expediente"
    )
      return <GestionIdentidadPagina vista="expediente" navigate={navegarA} />;
    if (rutaActual === '/activar-cuenta') return <ActivacionCuentaPagina navigate={navegarA}/>;
    if (rutaActual === "/confirmar-correo")
      return (
        <ConfirmacionCorreoPagina
          key={parametrosBusqueda}
          navigate={navegarA}
        />
      );
    if (rutaActual === "/perfil" || rutaActual === "/mi-cuenta") {
      return <PerfilUsuarioPagina navigate={navegarA} />;
    }

    if (rutaActual === "/login") {
      return <AutenticacionPagina view="login" navigate={navegarA} />;
    }
    if (rutaActual === "/registro") {
      return <AutenticacionPagina view="registro" navigate={navegarA} />;
    }
    if (rutaActual === "/recuperar-password") {
      return <AutenticacionPagina view="recuperar" navigate={navegarA} />;
    }
    if (rutaActual === "/pruebas/panel" || rutaActual === "/pruebas/resultados") {
      if (usuarioActual?.roles.includes("admin")) {
        return rutaActual === "/pruebas/resultados"
          ? <ResultadosEvaluacionPagina navegarA={navegarA} />
          : <PanelPruebasUsabilidadPagina navegarA={navegarA} />;
      }
      return <section className="mx-auto max-w-xl px-5 py-16">
        <h1 className="text-2xl font-bold">Resultados de evaluación</h1>
        <p className="mt-3 text-neutral-600">Esta consulta está reservada a Administración.</p>
        <div className="mt-4"><BotonRegresar destino="Volver a la cartelera" alVolver={() => navegarA("/eventos")} /></div>
      </section>;
    }

    // Ruta por defecto: Cartelera general de eventos
    return <section className="mx-auto max-w-xl px-5 py-16"><h1 className="text-2xl font-bold">Página no disponible</h1><p className="mt-3 text-neutral-600">Este enlace no corresponde a una pantalla disponible. Puedes continuar desde la cartelera.</p><BotonRegresar destino="Volver a la cartelera" alVolver={() => navegarA(volverASeccion("/eventos"))} /></section>;
  };

  const esRutaAutenticacion = [
    "/login",
    "/registro",
    "/recuperar-password",
    "/confirmar-correo",
    '/activar-cuenta',
  ].includes(rutaActual);

  return (
    <div className="min-h-screen flex flex-col bg-[#fafaf9] text-neutral-900 selection:bg-[#7a132b]/15 selection:text-[#7a132b]">
      {!esRutaAutenticacion && (
        <BarraSuperior rutaActual={rutaActual} navegarA={navegarA} />
      )}

      {/* Contenedor Dinámico de la Página */}
      <main key={rutaActual+parametrosBusqueda} className={esRutaAutenticacion ? "min-h-screen" : "flex-1"}>
        {renderizarRuta()}
      </main>

      {!esRutaAutenticacion && (
        <>
          {/* Pie de Página Institucional ESCOM */}
          <PieDePagina />

          {/* Explorador académico de casos de uso y escenarios de demostración */}
          {!apiActiva && <ExploradorCasosUso navegarA={navegarA} />}
        </>
      )}

      {/* Modo Pruebas de Usabilidad en Tiempo Real (?pruebas=1) */}
      {modoPruebas && !rutaActual.startsWith("/pruebas/") && (
        <DockPruebasUsabilidad
          rutaActual={rutaActual}
          rolActivo={rolActivo || "visitante"}
          puedeVerResultados={usuarioActual?.roles.includes("admin") ?? false}
          navegarA={navegarA}
          alSalir={() => {
            setModoPruebas(false);
            const url = new URL(window.location.href);
            url.searchParams.delete("pruebas");
            url.searchParams.delete("evaluacion");
            window.history.replaceState(window.history.state, "", url.pathname + url.search);
            setParametrosBusqueda(url.search);
          }}
        />
      )}
    </div>
  );
}

/**
 * Punto de entrada con proveedores de contexto institucional anidados
 */
export default function App() {
  return (
    <ProveedorNotificaciones>
      <ProveedorAutenticacion>
        <ProveedorDatos>
          <ContenidoApp />
        </ProveedorDatos>
      </ProveedorAutenticacion>
    </ProveedorNotificaciones>
  );
}
