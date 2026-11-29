import assert from "node:assert/strict";
import { test } from "node:test";
import { configuracionResend, enviarPorResend } from "../backend/modulos/correos/resend";

const config = { clave: "clave-ficticia", remitente: "Ticket Trade <boletos@example.invalid>" };
const mensaje = {
  to: "destino@example.invalid",
  subject: "Tu boleto",
  text: "Presenta el QR",
  html: '<img src="cid:qr-tickettrade">',
  attachments: [{ filename: "qr.png", content: Uint8Array.of(1, 2, 3), contentType: "image/png", cid: "qr-tickettrade" }],
};

test("Resend conserva el QR embebido y usa una clave estable de envío", async () => {
  const referencia = await enviarPorResend(config, "correo-123", mensaje, async (url, opciones) => {
    assert.equal(url, "https://api.resend.com/emails");
    const headers = new Headers(opciones?.headers);
    assert.equal(headers.get("Idempotency-Key"), "tickettrade/correo-123");
    assert.equal(headers.get("Authorization"), "Bearer clave-ficticia");
    const cuerpo = JSON.parse(String(opciones?.body));
    assert.deepEqual(cuerpo.to, [mensaje.to]);
    assert.equal(cuerpo.from, config.remitente);
    assert.equal(cuerpo.html, mensaje.html);
    assert.deepEqual(cuerpo.attachments, [{
      filename: "qr.png", content: "AQID", content_type: "image/png", content_id: "qr-tickettrade",
    }]);
    return Response.json({ id: "envio-123" });
  });
  assert.equal(referencia, "envio-123");
});

test("Resend distingue límite temporal, rechazo y resultado incierto", async () => {
  const enviar = (status: number) =>
    enviarPorResend(config, "correo-123", mensaje, async () => new Response(null, { status }));
  await assert.rejects(enviar(429), { responseCode: 450 });
  await assert.rejects(enviar(403), { responseCode: 550 });
  await assert.rejects(enviar(500), /no confirmó/);
  await assert.rejects(enviar(409), /no confirmó/);
  assert.equal(configuracionResend({}), null);
  assert.throws(() => configuracionResend({ TT_CORREO_TRANSPORTE: "resend" }), /RESEND_API_KEY/);
});
