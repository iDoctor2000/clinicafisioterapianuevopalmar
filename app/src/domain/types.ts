/**
 * Modelo de dominio de Nuevo Palmar Pilates.
 *
 * Convenciones:
 *  - Fechas de calendario: 'YYYY-MM-DD' (hora local del centro, Europe/Madrid).
 *  - Horas: 'HH:mm'.
 *  - Instantes (auditoría): ISO 8601 completo.
 *  - Los identificadores son cadenas (uuid en producción).
 */

export type ISODate = string; // 'YYYY-MM-DD'
export type HoraHHmm = string; // 'HH:mm'
export type ISOInstant = string; // '2026-09-26T10:00:00.000Z'
export type Id = string;

/** Familia de actividad. Es la unidad sobre la que se definen los derechos de una tarifa. */
export type Categoria = 'DIRIGIDA' | 'REFORMER';

export const CATEGORIA_LABEL: Record<Categoria, string> = {
  DIRIGIDA: 'Actividades dirigidas',
  REFORMER: 'Reformer',
};

// ---------------------------------------------------------------------------
// Configuración del centro
// ---------------------------------------------------------------------------

export interface DiaCierre {
  fecha: ISODate;
  motivo: string;
}

export interface ConfigCentro {
  nombre: string;
  /** Antelación mínima (en minutos) para que una cancelación sea recuperable. */
  minutosAntelacionCancelacion: number;
  /** Con cuántos días de antelación puede reservar un cliente de turno libre. */
  diasVentanaReserva: number;
  /** Las recuperaciones caducan al finalizar el contrato (true) o a los N días (false). */
  recuperacionCaducaConContrato: boolean;
  diasCaducidadRecuperacion: number;
  /** Días de cierre y festivos: no se generan clases ni reservas. */
  diasCierre: DiaCierre[];
  /** Zona horaria del centro. */
  zonaHoraria: string;
  /** Datos de contacto del centro de Pilates (se muestran en la web pública). */
  direccion?: string;
  telefono?: string;
  /** Con prefijo y sin espacios (34620600591). Vacío = sin WhatsApp. */
  whatsapp?: string;
  instagram?: string;
  email?: string;
  /** Texto de la felicitación de cumpleaños (vacío = el de por defecto). */
  mensajeCumpleanos?: string;
  /** "Tu año en Pilates": activo y ventana en la que se muestra (MM-DD, por defecto 12-15 → 01-15). */
  resumenAnualActivo?: boolean;
  resumenAnualDesde?: string;
  resumenAnualHasta?: string;
  /** Premio "Cliente del mes" (por defecto, activo). */
  clienteDelMesActivo?: boolean;
  /** Felicitación de Navidad (0058): activa (por defecto, sí) y texto del centro (vacío = el de por defecto). Sin la migración, sin definir. */
  navidadActiva?: boolean;
  mensajeNavidad?: string;
  /** Buzón (0052): los alumnos pueden escribir al centro. Ausente = no disponible (aún sin la migración). */
  buzonActivo?: boolean;
  /** Buzón: hora desde la que se contesta y hasta la que suena el móvil del equipo ("08:00"–"22:00"). */
  buzonDesde?: HoraHHmm;
  buzonHasta?: HoraHHmm;
}

// ---------------------------------------------------------------------------
// Actividades y tarifas
// ---------------------------------------------------------------------------

export interface Actividad {
  id: Id;
  nombre: string;
  categoria: Categoria;
  descripcion: string;
  /** Color de la actividad en calendarios (clase Tailwind o hex). */
  color: string;
  activa: boolean;
  /** Nombre completo para la web pública ("Pilates Reformer con Torre"). Vacío = nombre. */
  nombreWeb?: string;
  /** Duración por defecto de una clase (minutos). */
  duracionMin?: number;
  /** Frase final ("Siente el ritmo"). */
  lema?: string;
  /** Descripción completa (web y ficha de la actividad). */
  descripcionLarga?: string;
  /** Clave de icono incluido (ver lib/iconos) o URL de imagen subida. */
  icono?: string;
  /** Foto opcional (URL pública). */
  fotoUrl?: string;
}

/** Duración por defecto de una clase de la actividad (55 min si no se indica). */
export function duracionActividad(a: Pick<Actividad, 'duracionMin'> | undefined): number {
  return a?.duracionMin && a.duracionMin > 0 ? a.duracionMin : 55;
}

export type TipoTarifa = 'RECURRENTE' | 'BONO' | 'CLASE_SUELTA';

/** Cupo semanal por categoría. Ej. Mixta = [{REFORMER,1},{DIRIGIDA,1}]. */
export interface CupoSemanal {
  categoria: Categoria;
  sesionesSemana: number;
}

export interface ReglasRecuperacion {
  permitida: boolean;
  /** Categorías en las que se puede usar la recuperación además de la de origen. */
  categoriasExtra: Categoria[];
  /** Máximo de recuperaciones pendientes simultáneas (null = sin límite). */
  maxPendientes: number | null;
}

export interface Tarifa {
  id: Id;
  nombre: string;
  descripcion: string;
  tipo: TipoTarifa;
  /** Solo RECURRENTE: cupos semanales por categoría. */
  cupos: CupoSemanal[];
  /** Solo BONO: número de sesiones y categoría. */
  bono: { sesiones: number; categoria: Categoria; validezMeses: number } | null;
  recuperacion: ReglasRecuperacion;
  /** Categorías en las que también valen las clases de la tarifa, a cambio de las suyas (0034). Ej.: Reformer → ['DIRIGIDA']. */
  clasesTambienEn: Categoria[];
  /** Precio en céntimos (preparado para pagos online). null = consultar. */
  precioCentimos: number | null;
  activa: boolean;
  orden: number;
}

// ---------------------------------------------------------------------------
// Clientes y contratos
// ---------------------------------------------------------------------------

export interface InformacionClinica {
  lesiones: string;
  patologias: string;
  observaciones: string;
  actualizadaEl: ISOInstant | null;
}

export interface Cliente {
  id: Id;
  nombre: string;
  apellidos: string;
  dni: string;
  direccion: string;
  email: string;
  telefono: string;
  /** Información clínica: acceso restringido por permiso. */
  clinica: InformacionClinica;
  notificacionesPush: boolean;
  activo: boolean;
  /** Usuario de acceso (auth) vinculado, si lo tiene. */
  userId: Id | null;
  altaEl: ISODate;
  bajaEl: ISODate | null;
  /**
   * Foto del cliente (para identificarle en clase). null = sin foto (se muestran las iniciales).
   * En demo es una data URL; en Supabase es la ruta del objeto en el bucket privado
   * `fotos-clientes` (`<clienteId>/avatar.jpg?v=<marca>`), que la app convierte en URL firmada.
   */
  fotoUrl: string | null;
  /** Fecha de nacimiento (opcional): solo para felicitarle el día de su cumpleaños. */
  fechaNacimiento?: ISODate | null;
  /** Código postal y población (0055, opcionales): para saber de dónde vienen los alumnos. Sin la migración, undefined. */
  codigoPostal?: string;
  poblacion?: string;
  /** Quiere el recordatorio de sus clases la tarde anterior (0057). Sin definir = sí (o sin la migración). */
  recordatorioClases?: boolean;
  /**
   * Instante en que el cliente aceptó la política de privacidad (en la app o firmada en papel).
   * null = consentimiento pendiente: en producción la app se lo pide antes de dejarle entrar.
   */
  consentimientoEl: ISOInstant | null;
  /** Versión de la política aceptada ('2026-09-27') o 'papel' si lo registró el personal. */
  consentimientoVersion: string | null;
  /**
   * Foto de la hoja firmada en papel (0025). En demo, una data URL; en Supabase, la ruta del objeto en el
   * bucket privado `consentimientos`. null o ausente = sin foto.
   */
  consentimientoAdjunto?: string | null;
}

export type Modalidad = 'FIJO' | 'LIBRE';
export type EstadoContrato = 'ACTIVO' | 'FINALIZADO' | 'CANCELADO';

/** Franja semanal contratada (horario fijo). Apunta a una plantilla de clase. */
export interface FranjaFija {
  plantillaId: Id;
}

export interface Contrato {
  id: Id;
  clienteId: Id;
  tarifaId: Id;
  fechaInicio: ISODate;
  fechaFin: ISODate;
  modalidad: Modalidad;
  /** Solo modalidad FIJO. */
  franjasFijas: FranjaFija[];
  /** Solo BONO: sesiones restantes. */
  sesionesRestantes: number | null;
  estado: EstadoContrato;
  /** Actividades concretas permitidas (vacío = todas las de las categorías de la tarifa). */
  actividadesPermitidasIds: Id[];
  notas: string;
  /** Oferta aplicada al contratar (por defecto NINGUNA). */
  oferta?: Oferta;
  /** Importe acordado por mes (recurrente) o total (bono / clase suelta), en céntimos. null = sin indicar. */
  importeCentimos?: number | null;
  /** Forma de pago habitual del cliente. */
  metodoPago?: MetodoPago | null;
  creadoEl: ISOInstant;
  creadoPor: Id;
}

// ---------------------------------------------------------------------------
// Cobros
// ---------------------------------------------------------------------------

export type Oferta = 'NINGUNA' | 'TRIMESTRAL' | 'FAMILIAR';
export const OFERTA_LABEL: Record<Oferta, string> = { NINGUNA: 'Sin oferta', TRIMESTRAL: 'Oferta trimestral', FAMILIAR: 'Oferta familiar' };

export const METODOS_PAGO = ['EFECTIVO', 'TARJETA', 'BIZUM', 'TRANSFERENCIA', 'DOMICILIACION'] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];
export const METODO_PAGO_LABEL: Record<MetodoPago, string> = {
  EFECTIVO: 'Efectivo', TARJETA: 'Tarjeta', BIZUM: 'Bizum', TRANSFERENCIA: 'Transferencia', DOMICILIACION: 'Domiciliación',
};

export type EstadoPago = 'PENDIENTE' | 'PAGADO' | 'CANCELADO';

/** Un cobro de un contrato: una cuota del plan (mes 1, mes 2…) o un cobro suelto. */
export interface Pago {
  id: Id;
  contratoId: Id | null;
  clienteId: Id;
  concepto: string;
  importeCentimos: number;
  /** Mes al que corresponde el cobro (día 1, AAAA-MM-01). Es lo que agrupa la pantalla Cobros y lo que evita duplicados. */
  mes: ISODate;
  /** Fecha en la que toca cobrarlo (null = sin fecha). */
  venceEl: ISODate | null;
  estado: EstadoPago;
  metodo: MetodoPago | null;
  pagadoEl: ISOInstant | null;
  creadoEl: ISOInstant;
}

// ---------------------------------------------------------------------------
// Horario, clases y reservas
// ---------------------------------------------------------------------------

/** 1 = lunes … 7 = domingo (ISO). */
export type DiaSemana = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface PlantillaClase {
  id: Id;
  actividadId: Id;
  diaSemana: DiaSemana;
  horaInicio: HoraHHmm;
  duracionMin: number;
  monitorId: Id;
  plazas: number;
  activa: boolean;
  vigenciaDesde: ISODate | null;
  vigenciaHasta: ISODate | null;
  /** Franja eliminada del horario (0021): se conserva por el historial de sus clases, pero no se muestra. */
  eliminadaEl?: ISOInstant | null;
  /** false = sin publicar (0039): los alumnos no ven la franja ni sus clases hasta «Publicar cambios». Ausente = publicada. */
  publicada?: boolean;
}

export type EstadoClase = 'PROGRAMADA' | 'CANCELADA';

export interface Clase {
  id: Id;
  plantillaId: Id | null;
  actividadId: Id;
  fecha: ISODate;
  horaInicio: HoraHHmm;
  duracionMin: number;
  monitorId: Id;
  plazas: number;
  estado: EstadoClase;
  extraordinaria: boolean;
  /** Si el centro la cancela, puede proponer una clase alternativa. */
  claseAlternativaId: Id | null;
  motivoCancelacion: string | null;
  canceladaEl: ISOInstant | null;
  canceladaPor: Id | null;
  /**
   * Plazas ocupadas según el servidor (solo en Supabase, vista ocupacion_clases). Un alumno
   * solo recibe sus propias reservas, así que contar las reservas cargadas se queda corto.
   */
  ocupadas?: number;
  /** Alumnos en lista de espera según el servidor (solo en Supabase, vista ocupacion_clases). */
  enEspera?: number;
  /** false = sin publicar (0039): un alumno no la ve salvo que tenga plaza. Ausente = publicada. */
  publicada?: boolean;
  /** Plazas que liberó el equipo y que los alumnos no ven hasta «Publicar cambios» (0039). Ausente = 0. */
  plazasRetenidas?: number;
}

/** Alumno esperando plaza en una clase completa (0021). */
export interface EntradaListaEspera {
  id: Id;
  claseId: Id;
  clienteId: Id;
  /** Reserva propia que se cambiaría por esta clase si entra (null = reserva normal con su tarifa). */
  reservaCambioId: Id | null;
  creadaEl: ISOInstant;
  /** Posición en la lista (1 = el siguiente en entrar). En Supabase la calcula el servidor para el propio alumno. */
  posicion?: number;
  /** 0050: espera su propia clase fija (va por delante y entra con su horario fijo). */
  contratoFijoId?: Id | null;
}

export type OrigenReserva =
  | 'AUTOMATICA' // generada por horario fijo
  | 'CLIENTE' // reservada por el cliente (turno libre)
  | 'MANUAL' // creada por un trabajador
  | 'RECUPERACION' // usando una recuperación
  | 'BONO' // descontada de un bono
  | 'CLASE_SUELTA'; // CS, sin tarifa

export type EstadoReserva =
  | 'RESERVADA'
  | 'CANCELADA_RECUPERABLE'
  | 'CANCELADA_NO_RECUPERABLE'
  | 'CANCELADA_CENTRO';

export type Asistencia = 'PENDIENTE' | 'ASISTE' | 'NO_ASISTE';

export interface Reserva {
  id: Id;
  claseId: Id;
  clienteId: Id;
  contratoId: Id | null;
  origen: OrigenReserva;
  estado: EstadoReserva;
  asistencia: Asistencia;
  /** Recuperación consumida para hacer esta reserva. */
  recuperacionUsadaId: Id | null;
  creadaEl: ISOInstant;
  creadaPor: Id; // userId (cliente o trabajador) o 'sistema'
  canceladaEl: ISOInstant | null;
  canceladaPor: Id | null;
  /** 0050: entró sola desde la lista de espera de su clase fija: cancelarla nunca le hace perder la clase. */
  cancelacionLibre?: boolean;
  /**
   * 0054: viene de cambiar otra clase suya por esta. Cuenta en la semana (o el mes) de la clase original, no en la
   * suya: así cambiar una clase nunca da una de más. Ausente = cuenta en la fecha de su clase.
   */
  cuentaEn?: ISODate | null;
}

export type EstadoRecuperacion = 'DISPONIBLE' | 'USADA' | 'CADUCADA';
export type MotivoRecuperacion = 'CANCELACION_CLIENTE' | 'CANCELACION_CENTRO' | 'AUTORIZACION_MANUAL';

export interface Recuperacion {
  id: Id;
  clienteId: Id;
  contratoId: Id | null;
  reservaOrigenId: Id | null;
  categoriaOrigen: Categoria;
  /** Categorías en las que puede utilizarse (incluye la de origen; puede ampliarse por excepción). */
  categoriasPermitidas: Categoria[];
  motivo: MotivoRecuperacion;
  estado: EstadoRecuperacion;
  caducaEl: ISODate;
  usadaEnReservaId: Id | null;
  creadaEl: ISOInstant;
  creadaPor: Id;
  nota: string;
}

// ---------------------------------------------------------------------------
// Avisos
// ---------------------------------------------------------------------------

export type DestinoAviso =
  | { tipo: 'TODOS' }
  | { tipo: 'CLASE'; claseId: Id }
  | { tipo: 'ACTIVIDAD'; actividadId: Id }
  | { tipo: 'CLIENTES'; clienteIds: Id[] };

export interface Aviso {
  id: Id;
  titulo: string;
  cuerpo: string;
  destino: DestinoAviso;
  /** Clientes destinatarios resueltos en el momento de publicar. */
  destinatariosIds: Id[];
  importante: boolean;
  publicadoEl: ISOInstant;
  publicadoPor: Id;
  /** Aviso al alumno de que el centro ha respondido a esta consulta (0052): no sale en la lista de avisos del centro. */
  consultaId?: Id | null;
}

// ---------------------------------------------------------------------------
// Buzón: consultas de los alumnos al centro (0052)
// ---------------------------------------------------------------------------

export type MotivoConsulta = 'CLASES' | 'LESION' | 'TARIFA' | 'OTRO';
export type EstadoConsulta = 'PENDIENTE' | 'RESPONDIDA' | 'CERRADA';

export interface MensajeConsulta {
  id: Id;
  autor: 'CLIENTE' | 'CENTRO';
  texto: string;
  creadoEl: ISOInstant;
  /** Quién del equipo lo escribió. Solo lo recibe quien atiende el buzón: al alumno le firma "Nuevo Palmar". */
  trabajadorId?: Id | null;
}

export interface Consulta {
  id: Id;
  clienteId: Id;
  motivo: MotivoConsulta;
  estado: EstadoConsulta;
  creadaEl: ISOInstant;
  /** Último mensaje o cambio de estado. */
  actualizadaEl: ISOInstant;
  /** Última vez que el alumno la abrió: lo posterior del centro está sin leer. */
  leidaClienteEl: ISOInstant | null;
  /** Por orden de envío. */
  mensajes: MensajeConsulta[];
}

export interface LecturaAviso {
  avisoId: Id;
  clienteId: Id;
  leidoEl: ISOInstant;
}

// ---------------------------------------------------------------------------
// Portada del cliente (carrusel de fotos del centro)
// ---------------------------------------------------------------------------

/** Premio "Cliente del mes". */
export interface PremioMes {
  /** Primer día del mes premiado (AAAA-MM-01). */
  mes: ISODate;
  clienteId: Id;
  /** Clases que hizo ese mes (al anunciarlo). */
  clases: number;
  motivo: string;
  anunciadoEl: ISOInstant;
  /** El ganador decide: null sin contestar, true lo pueden ver todos, false no. */
  publico: boolean | null;
  /** Nombre para mostrar a los demás alumnos ("Ana G."), solo si publico. */
  nombrePublico: string;
}

export interface PortadaImagen {
  id: Id;
  /** URL lista para `<img>`: pública del bucket `portada` en Supabase; data URL o ruta local en demo. */
  url: string;
  /** Pie de foto opcional (vacío = sin pie). */
  pie: string;
  /** Posición en el carrusel (ascendente). */
  orden: number;
  /** Solo las activas se muestran a los clientes. */
  activa: boolean;
  creadoEl: ISOInstant;
}

// ---------------------------------------------------------------------------
// Trabajadores, permisos y auditoría
// ---------------------------------------------------------------------------

export const PERMISOS = [
  'CLIENTES_EDITAR',
  'CLIENTES_VER',
  'CLINICA_VER',
  'RESERVAS_GESTIONAR',
  'HORARIOS_GESTIONAR',
  'CLASES_CREAR_CANCELAR',
  'CLASES_SUELTAS',
  'AVISOS_ENVIAR',
  'TARIFAS_GESTIONAR',
  'ESTADISTICAS_VER',
  'TRABAJADORES_GESTIONAR',
  'ASISTENCIA_REGISTRAR',
] as const;

export type Permiso = (typeof PERMISOS)[number];

export const PERMISO_LABEL: Record<Permiso, string> = {
  CLIENTES_EDITAR: 'Crear y modificar fichas de clientes',
  CLIENTES_VER: 'Consultar fichas de clientes',
  CLINICA_VER: 'Consultar información clínica',
  RESERVAS_GESTIONAR: 'Gestionar reservas y recuperaciones',
  HORARIOS_GESTIONAR: 'Gestionar horarios semanales',
  CLASES_CREAR_CANCELAR: 'Crear y cancelar clases',
  CLASES_SUELTAS: 'Introducir clases sueltas',
  AVISOS_ENVIAR: 'Crear y enviar avisos',
  TARIFAS_GESTIONAR: 'Gestionar actividades y tarifas',
  ESTADISTICAS_VER: 'Consultar estadísticas',
  TRABAJADORES_GESTIONAR: 'Gestionar trabajadores y permisos',
  ASISTENCIA_REGISTRAR: 'Registrar asistencia',
};

/**
 * Permisos del horario (0038): no los da el rol ADMIN ni la lista de permisos, sino
 * `gestionaHorario`, persona a persona (como las finanzas).
 */
export const PERMISOS_HORARIO: readonly Permiso[] = ['HORARIOS_GESTIONAR', 'CLASES_CREAR_CANCELAR'];

export type RolTrabajador = 'ADMIN' | 'MONITOR' | 'RECEPCION';

/**
 * Ámbito de un trabajador: sobre qué clases (y, por tanto, qué alumnos, avisos y
 * estadísticas) actúan sus permisos.
 *  - CENTRO: todo el centro.
 *  - SUS_CLASES: solo las clases que imparte (clase.monitorId = trabajador).
 * Un ADMIN siempre tiene ámbito CENTRO.
 */
export type Ambito = 'CENTRO' | 'SUS_CLASES';

export const AMBITO_LABEL: Record<Ambito, string> = {
  CENTRO: 'Todo el centro',
  SUS_CLASES: 'Solo sus clases',
};

export const AMBITO_DESCRIPCION: Record<Ambito, string> = {
  CENTRO: 'Ve y gestiona todas las clases y clientes del centro, según sus permisos.',
  SUS_CLASES: 'Solo ve y gestiona las clases que imparte y a sus alumnos. No puede modificar horarios ni enviar avisos generales.',
};

export interface Trabajador {
  id: Id;
  nombre: string;
  apellidos: string;
  email: string;
  telefono: string;
  rol: RolTrabajador;
  permisos: Permiso[];
  /** Alcance de sus permisos: todo el centro o solo las clases que imparte. */
  ambito: Ambito;
  /** Puede impartir clases (aparece como monitor en horarios). */
  esMonitor: boolean;
  color: string;
  activo: boolean;
  userId: Id | null;
  /**
   * Ve importes, ofertas, forma de pago y cobros (0024). Es explícito, persona a persona: el rol ADMIN
   * no lo incluye. Solo quien lo tiene puede concedérselo a otros.
   */
  veFinanzas?: boolean;
  /**
   * Gestiona el horario y las clases (0038): franjas, clases extraordinarias, cancelar, reactivar y publicar
   * cambios. Explícito, persona a persona: el rol ADMIN no lo incluye. Solo quien lo tiene puede concederlo.
   */
  gestionaHorario?: boolean;
  /**
   * Atiende el buzón de los alumnos (0052): lee y contesta sus consultas. Explícito, persona a persona: el rol
   * ADMIN no lo incluye. Solo quien lo tiene puede concederlo.
   */
  atiendeBuzon?: boolean;
  /** Si atiende el buzón: quiere que le suene el móvil con las consultas nuevas (por defecto, sí). */
  buzonPush?: boolean;
}

export interface RegistroAuditoria {
  id: Id;
  instante: ISOInstant;
  actorId: Id;
  actorNombre: string;
  accion: string;
  entidad: string;
  entidadId: Id;
  detalle: string;
}

// ---------------------------------------------------------------------------
// Sesión de usuario
// ---------------------------------------------------------------------------

export type Sesion =
  | { tipo: 'CLIENTE'; userId: Id; clienteId: Id; nombre: string }
  | {
      tipo: 'TRABAJADOR'; userId: Id; trabajadorId: Id; nombre: string; permisos: Permiso[]; rol: RolTrabajador;
      /** Ámbito del trabajador. Si falta, se resuelve desde su ficha (ver domain/ambito.ts). */
      ambito?: Ambito;
      /** Acceso a las finanzas (ver Trabajador.veFinanzas). */
      veFinanzas?: boolean;
      /** Gestiona el horario y las clases (ver Trabajador.gestionaHorario). */
      gestionaHorario?: boolean;
      /** Atiende el buzón de los alumnos (ver Trabajador.atiendeBuzon). */
      atiendeBuzon?: boolean;
    };

export function tienePermiso(sesion: Sesion | null, permiso: Permiso): boolean {
  if (!sesion || sesion.tipo !== 'TRABAJADOR') return false;
  if (PERMISOS_HORARIO.includes(permiso)) return sesion.gestionaHorario === true;
  return sesion.rol === 'ADMIN' || sesion.permisos.includes(permiso);
}

/** true si la sesión es de un trabajador que gestiona el horario y las clases. El rol ADMIN no lo da. */
export function gestionaHorario(sesion: Sesion | null): boolean {
  return !!sesion && sesion.tipo === 'TRABAJADOR' && sesion.gestionaHorario === true;
}

/** true si la sesión es de un trabajador con acceso a las finanzas. A diferencia de los permisos, el rol ADMIN no lo da. */
export function veFinanzas(sesion: Sesion | null): boolean {
  return !!sesion && sesion.tipo === 'TRABAJADOR' && sesion.veFinanzas === true;
}

/** true si la sesión es de un trabajador que atiende el buzón de los alumnos. El rol ADMIN no lo da. */
export function atiendeBuzon(sesion: Sesion | null): boolean {
  return !!sesion && sesion.tipo === 'TRABAJADOR' && sesion.atiendeBuzon === true;
}
