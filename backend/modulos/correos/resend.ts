interface AdjuntosCorreoApi {
  filename: string;
  content: Uint8Array;
  contentType: string;
  cid?: string;
}

export async function enviarPorResend(
  configuracion: { clave: string; remitente: string },
  id: string,
  mensaje: { to: string; subject: string; text: string; html: string; attachments: AdjuntosCorreoApi[] },
  solicitar: typeof fetch = fetch,
) {
  const respuesta = await solicitar("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${configuracion.clave}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `tickettrade/${id}`,
    },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      from: configuracion.remitente,
      to: [mensaje.to],
      subject: mensaje.subject,
      text: mensaje.text,
      html: mensaje.html,
      headers: { "Auto-Submitted": "auto-generated" },
      attachments: mensaje.attachments.map(adjunto => ({
        filename: adjunto.filename,
        content: Buffer.from(adjunto.content).toString("base64"),
        content_type: adjunto.contentType,
        ...(adjunto.cid ? { content_id: adjunto.cid } : {}),
      })),
    }),
  });
  if (respuesta.status === 429)
    throw Object.assign(Error("El proveedor limitó temporalmente el envío."), { responseCode: 450 });
  if (respuesta.status >= 400 && respuesta.status < 500 && ![408, 409].includes(respuesta.status))
    throw Object.assign(Error("El proveedor rechazó el envío."), { responseCode: 550 });
  if (!respuesta.ok) throw Error("El proveedor no confirmó el resultado del envío.");

  const datos = await respuesta.json() as { id?: unknown };
  if (typeof datos?.id !== "string" || !datos.id) throw Error("Falta el identificador del envío.");
  return datos.id;
}

export function configuracionResend(env: NodeJS.ProcessEnv = process.env) {
  if (env.TT_CORREO_TRANSPORTE !== "resend") return null;
  const clave = env.RESEND_API_KEY?.trim();
  const remitente = env.RESEND_FROM?.trim();
  if (!clave || !remitente) throw Error("Configura RESEND_API_KEY y RESEND_FROM para usar Resend.");
  return { clave, remitente };
}
