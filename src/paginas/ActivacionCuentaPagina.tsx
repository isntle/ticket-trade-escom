import React, { useRef, useState } from "react";
import { MarcoAcceso } from "../componentes/layout/MarcoAcceso";
import { RequisitosContrasena } from "../componentes/ui/RequisitosContrasena";
import { useNotificaciones } from "../contextos/NotificacionesContexto";
import { transporteApi } from "../servicios/http";
import { evaluarRequisitosContrasena } from "../utilidades/validaciones";

const api = transporteApi();

export function ActivacionCuentaPagina({
  navigate,
}: {
  navigate: (ruta: string) => void;
}) {
  const token = new URLSearchParams(window.location.search).get("token") || "";
  const [ocupado, setOcupado] = useState(false);
  const [activada, setActivada] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const pendiente = useRef(false);
  const { mostrarNotificacion } = useNotificaciones();

  return (
    <MarcoAcceso>
      <h1 className="text-3xl font-black">Activa tu cuenta</h1>
      <p className="my-4 text-sm leading-6 text-neutral-600">
        Administración creó tu cuenta. Elige una contraseña personal para
        confirmar tu correo y empezar a usar Ticket Trade.
      </p>
      {activada ? (
        <>
          <p className="mb-4 text-sm">
            Tu cuenta está activa y tu correo quedó confirmado.
          </p>
          <button
            onClick={() => navigate("/login")}
            className="w-full rounded-xl bg-[#7a132b] px-4 py-3 font-semibold text-white"
          >
            Iniciar sesión
          </button>
        </>
      ) : !token ? (
        <p className="rounded-xl border border-neutral-200 p-4 text-sm leading-6">
          Abre el enlace de invitación que recibiste por correo. Si no lo
          encuentras o ya venció, pide a Administración que te envíe una nueva
          invitación.
        </p>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (pendiente.current) return;
            const evalPass = evaluarRequisitosContrasena(password);
            if (!evalPass.valida) {
              mostrarNotificacion(
                "Revisa tu contraseña",
                evalPass.mensajeFaltantes,
                "advertencia",
              );
              return;
            }
            if (password !== confirmacion) {
              mostrarNotificacion(
                "Revisa tu contraseña",
                "Las contraseñas no coinciden.",
                "advertencia",
              );
              return;
            }
            pendiente.current = true;
            setOcupado(true);
            try {
              const r = await api<{ mensaje: string }>("/auth/activar-cuenta", {
                metodo: "POST",
                datos: { token, password },
              });
              setActivada(true);
              window.history.replaceState(null, "", "/activar-cuenta");
              mostrarNotificacion("Cuenta activada", r.mensaje, "exito");
            } catch (error) {
              mostrarNotificacion(
                "No se pudo activar la cuenta",
                error instanceof Error
                  ? error.message
                  : "Solicita una nueva invitación a Administración.",
                "error",
              );
            } finally {
              pendiente.current = false;
              setOcupado(false);
            }
          }}
        >
          <fieldset disabled={ocupado} className="space-y-4">
            <label className="block text-sm font-semibold">
              Contraseña
              <input
                type="password"
                name="password"
                autoComplete="new-password"
                maxLength={1024}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-2 block w-full rounded-xl border border-neutral-300 p-3 text-sm"
              />
            </label>
            <label className="block text-sm font-semibold">
              Repite la contraseña
              <input
                type="password"
                name="confirmacion"
                autoComplete="new-password"
                maxLength={1024}
                value={confirmacion}
                onChange={(e) => setConfirmacion(e.target.value)}
                className="mt-2 block w-full rounded-xl border border-neutral-300 p-3 text-sm"
              />
            </label>
            <RequisitosContrasena
              password={password}
              confirmacion={confirmacion}
              mostrarCoincidencia
            />
            <p className="text-xs leading-5 text-neutral-500">
              El enlace vence a las 24 horas y solo puede utilizarse una vez.
            </p>
            <button className="w-full rounded-xl bg-[#7a132b] px-4 py-3 font-semibold text-white disabled:opacity-50">
              {ocupado ? "Activando…" : "Crear contraseña y activar cuenta"}
            </button>
          </fieldset>
        </form>
      )}
    </MarcoAcceso>
  );
}
