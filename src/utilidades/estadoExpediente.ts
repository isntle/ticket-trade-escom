const etiquetas: Record<string, string> = {
  sin_enviar: 'Sin enviar',
  en_revision: 'En revisión',
  requiere_correccion: 'Corrección solicitada',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  revocado: 'Verificación revocada',
};
export const estadoExpedienteLegible = (estado?: string) =>
  etiquetas[estado || 'sin_enviar'] || estado!.replaceAll('_', ' ');
