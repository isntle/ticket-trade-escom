import { TipoAfiliacion, RolUsuario, PermisosPorRol } from '../tipos/index.js';
import { boletaIdentidadValida } from '../dominio/identidad.js';

/**
 * Validaciones institucionales ESCOM — IPN
 * Reglas de negocio para matrícula, correos institucionales y acreditación
 */

export interface ResultadoValidacion {
  esValido: boolean;
  mensaje?: string;
  sugerenciaAfiliacion?: TipoAfiliacion;
}

/**
 * Valida si un correo electrónico pertenece a la comunidad politécnica ESCOM / IPN
 */
export function validarCorreoInstitucional(correo: string): {
  esIPN: boolean;
  esAlumno: boolean;
  esPersonal: boolean;
  dominio: string;
} {
  const c = correo.trim().toLowerCase();
  const partes = c.split('@');
  const dominio = partes[1] || '';

  const esAlumno = dominio === 'alumno.ipn.mx';
  const esPersonal = dominio === 'ipn.mx';
  const esIPN = esAlumno || esPersonal;

  return {
    esIPN,
    esAlumno,
    esPersonal,
    dominio
  };
}

/**
 * Valida el formato oficial de la boleta de ESCOM / IPN
 * Formato: 10 dígitos numéricos (ej: 2022630412, donde los primeros 4 dígitos corresponden al año de ingreso)
 */
export function validarBoletaIPN(boleta: string): ResultadoValidacion {
  const b = boleta.trim();
  if (!b) {
    return { esValido: false, mensaje: 'La boleta institucional es obligatoria.' };
  }

  if (!boletaIdentidadValida(b)) {
    return {
      esValido: false,
      mensaje: 'La boleta debe tener 10 dígitos empezando con el año de ingreso (ej. 2024630123) o prefijo PE/PP seguido de 8 dígitos.'
    };
  }

  return { esValido: true };
}

/**
 * Valida el número de empleado docente o administrativo del IPN
 * Formato común: EMP-xxxxx, TEC-xxxxx, DIR-xxxxx o números de 5 a 8 dígitos
 */
export function validarNumeroEmpleadoIPN(numeroEmpleado: string): ResultadoValidacion {
  const n = numeroEmpleado.trim();
  if (!n) {
    return { esValido: false, mensaje: 'El número de empleado institucional es obligatorio.' };
  }

  if (n.length < 4 || n.length > 15) {
    return {
      esValido: false,
      mensaje: 'El número de empleado debe tener entre 4 y 15 caracteres (ej: EMP-98214 o 87342).'
    };
  }

  return { esValido: true };
}

export interface EstadoRequisitosContrasena {
  longitud: boolean;
  mayuscula: boolean;
  minuscula: boolean;
  numero: boolean;
  valida: boolean;
  faltantes: string[];
  mensajeFaltantes: string;
}

export function evaluarRequisitosContrasena(password: string): EstadoRequisitosContrasena {
  const valor = typeof password === 'string' ? password : '';
  const longitud = valor.length >= 8;
  const mayuscula = /[A-Z]/.test(valor);
  const minuscula = /[a-z]/.test(valor);
  const numero = /[0-9]/.test(valor);
  const faltantes: string[] = [];
  if (!longitud) faltantes.push('al menos 8 caracteres');
  if (!mayuscula) faltantes.push('una letra mayúscula');
  if (!minuscula) faltantes.push('una letra minúscula');
  if (!numero) faltantes.push('un número');
  const valida = faltantes.length === 0;
  const mensajeFaltantes = valida
    ? ''
    : `La contraseña debe incluir: ${faltantes.join(', ')}.`;
  return { longitud, mayuscula, minuscula, numero, valida, faltantes, mensajeFaltantes };
}

/**
 * Valida la robustez de contraseña
 * Requisitos: Mínimo 8 caracteres, al menos 1 mayúscula, 1 minúscula, 1 número
 */
export function validarContrasena(password: string): ResultadoValidacion {
  if (!password || password.length < 8) {
    return {
      esValido: false,
      mensaje: 'La contraseña debe contener al menos 8 caracteres.'
    };
  }

  const tieneMayuscula = /[A-Z]/.test(password);
  const tieneMinuscula = /[a-z]/.test(password);
  const tieneNumero = /\d/.test(password);

  if (!tieneMayuscula || !tieneMinuscula || !tieneNumero) {
    return {
      esValido: false,
      mensaje: 'La contraseña debe incluir al menos una letra mayúscula, una minúscula y un número.'
    };
  }

  return { esValido: true };
}

/**
 * Diccionario canónico de permisos por Rol en el sistema Ticket Trade
 */
export const MATRIZ_PERMISOS_ROLES: PermisosPorRol[] = [
  {
    rol: 'asistente',
    nombre: 'Alumno / Asistente General',
    descripcion: 'Miembro de la comunidad politécnica o visitante externo con acceso a cartelera y reservación de boletos.',
    permisos: [
      'Consultar eventos públicos y eventos privados con enlace autorizado',
      'Reservar hasta 1 asiento por fecha con apartado temporal (10 min)',
      'Descargar boleto digital y credencial con código QR',
      'Cancelar reservaciones propias',
      'Solicitar un aviso por correo cuando se libere cupo'
    ]
  },
  {
    rol: 'organizador',
    nombre: 'Comité Organizador Acreditado',
    descripcion: 'Personas verificadas que pueden solicitar eventos y configurar los lugares de sus actividades.',
    permisos: [
      'Crear y enviar solicitudes formales de eventos a Subdirección',
      'Configurar la distribución de lugares de sus actividades',
      'Asignar lugares generales, VIP, de personal de acceso y bloqueos técnicos',
      'Compartir enlaces privados de acceso a eventos',
      'Exportar reportes de participación y asistencia',
      'Designar personal de Staff de apoyo para sus eventos'
    ]
  },
  {
    rol: 'staff',
    nombre: 'Staff de Control de Acceso',
    descripcion: 'Personal operativo responsable de la validación de boletos y conteo de aforo en puerta física.',
    permisos: [
      'Escanear y validar códigos QR en tiempo real en recintos',
      'Procesar check-in de boletos con validación de un solo uso',
      'Consultar el semáforo de aforo y ocupación en vivo en el recinto asignado',
      'Registrar entradas con el código manual del boleto'
    ]
  },
  {
    rol: 'subdireccion',
    nombre: 'Subdirección de Servicios Educativos e Integración Social',
    descripcion: 'Autoridad institucional que autoriza solicitudes, gestiona la agenda y aplica bloqueos institucionales.',
    permisos: [
      'Revisar, autorizar o rechazar solicitudes formales de eventos',
      'Registrar, modificar y cerrar bloqueos institucionales de recintos',
      'Revisar solicitudes de verificación documental y su vigencia semestral',
      'Resolver conflictos de agenda y empalmes con margen de 30 minutos',
      'Consultar la ocupación y los reportes de asistencia'
    ]
  },
  {
    rol: 'admin',
    nombre: 'Administrador de Tecnologías de la Información',
    descripcion: 'Responsable del catálogo de usuarios, recintos, jefaturas y calendario de revisión.',
    permisos: [
      'Configurar días laborables e inhábiles sin recalcular plazos anteriores',
      'Registrar, modificar y cerrar mantenimiento y fuera de servicio de recintos',
      'Consultar y revocar verificaciones documentales con motivo',
      'Registrar usuarios mediante invitación y consultar el directorio',
      'Asignar y retirar jefaturas de academia a docentes verificados',
      'Asociar personal de Staff con eventos específicos',
      'Activar o suspender cuentas de usuario'
    ]
  }
];
