/**
 * Conversión entre las filas SQL de Supabase (snake_case; `date`, `time`,
 * `timestamptz`) y los tipos del dominio (camelCase; 'YYYY-MM-DD', 'HH:mm', ISO).
 *
 * Los tipos `Fila*` reflejan las columnas de supabase/migrations/0001_esquema.sql.
 * Las funciones `a*` van de fila → dominio y las `de*` de dominio → fila.
 */
import { mesDe } from '@/domain/cobros';
import type {
  EntradaListaEspera, Consulta, EstadoConsulta, MensajeConsulta, MotivoConsulta,
  Actividad, Asistencia, Aviso, Categoria, Clase, Cliente, ConfigCentro, Contrato, DestinoAviso, DiaSemana, EstadoClase,
  EstadoContrato, EstadoPago, EstadoRecuperacion, EstadoReserva, Id, InformacionClinica, LecturaAviso, MetodoPago, Modalidad, MotivoRecuperacion,
  Ambito, Oferta, OrigenReserva, Pago, Permiso, PlantillaClase, PortadaImagen, PremioMes, Recuperacion, RegistroAuditoria, Reserva, RolTrabajador, Tarifa, TipoTarifa, Trabajador,
} from '@/domain/types';
import { METODOS_PAGO } from '@/domain/types';
import type { Usuario } from '../db';
import type { Seguimiento } from '@/domain/seguimiento';

// ---------------------------------------------------------------------------
// Tipos de fila (columnas exactas del esquema)
// ---------------------------------------------------------------------------

export interface FilaConfigCentro {
  id: boolean;
  nombre: string;
  minutos_antelacion_cancelacion: number;
  dias_ventana_reserva: number;
  recuperacion_caduca_con_contrato: boolean;
  dias_caducidad_recuperacion: number;
  dias_generacion_clases: number;
  zona_horaria: string;
  /** Columnas añadidas en 0010_actividades_web.sql. */
  direccion?: string; telefono?: string; whatsapp?: string; instagram?: string; email?: string;
  /** Columnas añadidas en 0014_logros.sql. */
  mensaje_cumpleanos?: string; resumen_anual_activo?: boolean; resumen_anual_desde?: string; resumen_anual_hasta?: string;
  cliente_del_mes_activo?: boolean;
  /** Columnas añadidas en 0052 (buzón). */
  buzon_activo?: boolean; buzon_desde?: string; buzon_hasta?: string;
  /** Columnas añadidas en 0058 (felicitación de Navidad). */
  navidad_activa?: boolean; mensaje_navidad?: string;
}
export interface FilaDiaCierre { fecha: string; motivo: string }

export interface FilaActividad {
  id: string; nombre: string; categoria: Categoria; descripcion: string; color: string; activa: boolean; orden: number;
  /** Columnas añadidas en 0010_actividades_web.sql. */
  nombre_web?: string; duracion_min?: number; lema?: string; descripcion_larga?: string; icono?: string; foto_url?: string;
}

export interface FilaTarifa {
  id: string; nombre: string; descripcion: string; tipo: TipoTarifa;
  bono_sesiones: number | null; bono_categoria: Categoria | null; bono_validez_meses: number | null;
  recuperacion_permitida: boolean; recuperacion_categorias_extra: Categoria[]; recuperacion_max_pendientes: number | null; cupo_categorias_extra?: Categoria[];
  precio_centimos: number | null; activa: boolean; orden: number;
}
export interface FilaTarifaCupo { tarifa_id: string; categoria: Categoria; sesiones_semana: number }

export interface FilaTrabajador {
  id: string; nombre: string; apellidos: string; email: string; telefono: string; rol: RolTrabajador;
  /** Columna añadida en 0005_ambito.sql (default CENTRO). */
  ambito?: Ambito | null;
  es_monitor: boolean; color: string; activo: boolean; user_id: string | null;
  /** Columna añadida en 0024_finanzas.sql (default false). */
  ve_finanzas?: boolean | null;
  /** Columna añadida en 0038 (default false). */
  gestiona_horario?: boolean | null;
  /** Columnas añadidas en 0052 (buzón de los alumnos). */
  atiende_buzon?: boolean | null;
  buzon_push?: boolean | null;
}
export interface FilaTrabajadorPermiso { trabajador_id: string; permiso: Permiso }
/** Vista `monitores`: lo que ve un cliente de los trabajadores (sin contacto). */
export interface FilaMonitor { id: string; nombre: string; apellidos: string; color: string; es_monitor: boolean; activo: boolean }

export interface FilaCliente {
  id: string; nombre: string; apellidos: string; dni: string; direccion: string; email: string; telefono: string;
  notificaciones_push: boolean; activo: boolean; user_id: string | null; alta_el: string; baja_el: string | null;
  /** Ruta del objeto en el bucket `fotos-clientes` (+ `?v=` para invalidar caché); null = sin foto. Columna de 0006. */
  foto_url?: string | null;
  /** Consentimiento de privacidad (columnas de 0007): instante y versión de la política ('2026-09-27' o 'papel'). */
  consentimiento_el?: string | null;
  consentimiento_version?: string | null;
  /** Foto de la hoja firmada en papel (columna de 0025): ruta en el bucket `consentimientos`. */
  consentimiento_adjunto?: string | null;
  /** Columna de 0014 (opcional). */
  fecha_nacimiento?: string | null;
  /** Columnas de 0055 (opcionales, '' por defecto). */
  codigo_postal?: string;
  poblacion?: string;
  /** Columna de 0057 (true por defecto). La cambia solo el alumno (actualizarPreferenciasCliente). */
  recordatorio_clases?: boolean;
}
export interface FilaClienteClinica {
  cliente_id: string; lesiones: string; patologias: string; observaciones: string; actualizada_por: string | null; actualizado_el: string;
}

export interface FilaPlantillaClase {
  id: string; actividad_id: string; dia_semana: number; hora_inicio: string; duracion_min: number; monitor_id: string | null;
  plazas: number; activa: boolean; vigencia_desde: string | null; vigencia_hasta: string | null;
  /** 0021 (ausente antes de esa migración). Solo se lee: la escribe eliminar_plantilla. */
  eliminada_el?: string | null;
  /** 0039: false = borrador. */
  publicada?: boolean;
}

export interface FilaClase {
  id: string; plantilla_id: string | null; actividad_id: string; fecha: string; hora_inicio: string; duracion_min: number;
  monitor_id: string | null; plazas: number; estado: EstadoClase; extraordinaria: boolean; clase_alternativa_id: string | null;
  motivo_cancelacion: string | null; cancelado_el: string | null; cancelado_por: string | null;
  /** 0039 (ausentes antes de esa migración). */
  publicada?: boolean; plazas_retenidas?: number | null;
}

export interface FilaContrato {
  id: string; cliente_id: string; tarifa_id: string; fecha_inicio: string; fecha_fin: string; modalidad: Modalidad;
  sesiones_restantes: number | null; estado: EstadoContrato; actividades_permitidas_ids: string[]; notas: string;
  creado_por: string | null; creado_el: string;
  // 0013 (pueden faltar si la migración no está aplicada)
  oferta?: Oferta | null; importe_centimos?: number | null; metodo_pago?: MetodoPago | null;
}

/** Vista contratos_finanzas (0024): solo devuelve filas a quien ve las finanzas. */
export interface FilaContratoFinanzas { id: string; oferta: Oferta | null; importe_centimos: number | null; metodo_pago: MetodoPago | null }

export interface FilaPago {
  id: string; contrato_id: string | null; cliente_id: string; importe_centimos: number; estado: string; proveedor: string;
  concepto?: string | null; vence_el?: string | null; pagado_el: string | null; creado_el: string;
  /** Mes al que corresponde (0029). Si falta (migración sin aplicar), se deduce de la fecha de cobro. */
  mes?: string | null;
}
export interface FilaContratoFranja { contrato_id: string; plantilla_id: string }

export interface FilaReserva {
  id: string; clase_id: string; cliente_id: string; contrato_id: string | null; origen: OrigenReserva; estado: EstadoReserva;
  asistencia: Asistencia; recuperacion_usada_id: string | null; creado_por: string | null; creado_el: string;
  cancelado_el: string | null; cancelado_por: string | null;
  /** 0050 (ausente antes de esa migración). */
  cancelacion_libre?: boolean | null;
  /** 0054 (ausente antes de esa migración). */
  cuenta_en?: string | null;
}

export interface FilaRecuperacion {
  id: string; cliente_id: string; contrato_id: string | null; reserva_origen_id: string | null; categoria_origen: Categoria;
  categorias_permitidas: Categoria[]; motivo: MotivoRecuperacion; estado: EstadoRecuperacion; caduca_el: string;
  usada_en_reserva_id: string | null; nota: string; creado_por: string | null; creado_el: string;
}

export interface FilaAviso {
  id: string; titulo: string; cuerpo: string; destino_tipo: DestinoAviso['tipo']; destino_clase_id: string | null;
  destino_actividad_id: string | null; importante: boolean; publicado_el: string; publicado_por: string | null;
  /** Columna añadida en 0052: aviso de respuesta a una consulta. */
  consulta_id?: string | null;
}
/** Buzón (0052). */
export interface FilaConsulta {
  id: string; cliente_id: string; motivo: MotivoConsulta; estado: EstadoConsulta; creada_el: string; actualizada_el: string; leida_cliente_el: string | null;
}
export interface FilaConsultaMensaje { id: string; consulta_id: string; autor: 'CLIENTE' | 'CENTRO'; texto: string; creado_el: string }
export interface FilaConsultaRespuesta { mensaje_id: string; trabajador_id: string | null }
export interface FilaAvisoDestinatario { aviso_id: string; cliente_id: string }
export interface FilaAvisoLectura { aviso_id: string; cliente_id: string; leido_el: string }

export interface FilaPortadaImagen { id: string; url: string; pie: string; orden: number; activa: boolean; creado_el: string }

export interface FilaAuditoria {
  id: string; instante: string; actor_id: string | null; actor_nombre: string; accion: string; entidad: string; entidad_id: string; detalle: string;
}

// ---------------------------------------------------------------------------
// Conversión de valores escalares
// ---------------------------------------------------------------------------

/** `time` de Postgres ('09:00:00') → 'HH:mm'. */
export function aHora(t: string): string {
  return t.slice(0, 5);
}
/** 'HH:mm' → `time` ('09:00:00'). */
export function deHora(h: string): string {
  return h.length === 5 ? `${h}:00` : h;
}
/** `date` de Postgres → 'YYYY-MM-DD' (por si llega con hora). */
export function aFecha(d: string): string {
  return d.slice(0, 10);
}
/** `timestamptz` ('2026-09-26 10:00:00.123+00' o ISO) → ISO 8601 en UTC. */
export function aInstante(t: string): string {
  // Normaliza el formato textual de Postgres: espacio en vez de 'T', hasta 6 decimales y desfase '+00' sin minutos.
  const iso = t.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d{2})$/, '$1:00');
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? t : d.toISOString();
}
export function aInstanteONull(t: string | null | undefined): string | null {
  return t == null ? null : aInstante(t);
}
/** Los `*_por` guardan auth.users.id; NULL significa "sistema". */
const actor = (id: string | null | undefined): Id => id ?? 'sistema';

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------

export const CONFIG_POR_DEFECTO: ConfigCentro = {
  nombre: 'Nuevo Palmar Pilates', minutosAntelacionCancelacion: 60, diasVentanaReserva: 14, recuperacionCaducaConContrato: true,
  diasCaducidadRecuperacion: 30, diasCierre: [], zonaHoraria: 'Europe/Madrid',
};

export function aConfig(fila: FilaConfigCentro | null, cierres: FilaDiaCierre[]): ConfigCentro {
  const diasCierre = cierres.map((d) => ({ fecha: aFecha(d.fecha), motivo: d.motivo })).sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (!fila) return { ...CONFIG_POR_DEFECTO, diasCierre };
  return {
    nombre: fila.nombre,
    minutosAntelacionCancelacion: fila.minutos_antelacion_cancelacion,
    diasVentanaReserva: fila.dias_ventana_reserva,
    recuperacionCaducaConContrato: fila.recuperacion_caduca_con_contrato,
    diasCaducidadRecuperacion: fila.dias_caducidad_recuperacion,
    zonaHoraria: fila.zona_horaria,
    direccion: fila.direccion ?? '', telefono: fila.telefono ?? '', whatsapp: fila.whatsapp ?? '', instagram: fila.instagram ?? '', email: fila.email ?? '',
    mensajeCumpleanos: fila.mensaje_cumpleanos ?? '', resumenAnualActivo: fila.resumen_anual_activo ?? true,
    resumenAnualDesde: fila.resumen_anual_desde ?? '12-15', resumenAnualHasta: fila.resumen_anual_hasta ?? '01-15',
    clienteDelMesActivo: fila.cliente_del_mes_activo ?? true,
    // 0058: sin la migración las columnas no existen; se dejan sin definir para no mandarlas al guardar.
    ...(fila.navidad_activa !== undefined ? { navidadActiva: fila.navidad_activa } : {}),
    ...(fila.mensaje_navidad !== undefined ? { mensajeNavidad: fila.mensaje_navidad } : {}),
    // 0052: sin la migración la columna no existe y el buzón no se enseña.
    buzonActivo: fila.buzon_activo === true, buzonDesde: aHoraCorta(fila.buzon_desde, '08:00'), buzonHasta: aHoraCorta(fila.buzon_hasta, '22:00'),
    diasCierre,
  };
}

/** "08:00:00" → "08:00". */
function aHoraCorta(v: string | null | undefined, porDefecto: string): string {
  return /^\d{2}:\d{2}/.test(v ?? '') ? v!.slice(0, 5) : porDefecto;
}

/** Columnas de config_centro a actualizar (solo las presentes en el parcial). */
export function deConfig(c: Partial<ConfigCentro>): Partial<Omit<FilaConfigCentro, 'id' | 'dias_generacion_clases'>> {
  const fila: Partial<Omit<FilaConfigCentro, 'id' | 'dias_generacion_clases'>> = {};
  if (c.nombre !== undefined) fila.nombre = c.nombre;
  if (c.minutosAntelacionCancelacion !== undefined) fila.minutos_antelacion_cancelacion = c.minutosAntelacionCancelacion;
  if (c.diasVentanaReserva !== undefined) fila.dias_ventana_reserva = c.diasVentanaReserva;
  if (c.recuperacionCaducaConContrato !== undefined) fila.recuperacion_caduca_con_contrato = c.recuperacionCaducaConContrato;
  if (c.diasCaducidadRecuperacion !== undefined) fila.dias_caducidad_recuperacion = c.diasCaducidadRecuperacion;
  if (c.zonaHoraria !== undefined) fila.zona_horaria = c.zonaHoraria;
  if (c.direccion !== undefined) fila.direccion = c.direccion;
  if (c.telefono !== undefined) fila.telefono = c.telefono;
  if (c.whatsapp !== undefined) fila.whatsapp = c.whatsapp;
  if (c.instagram !== undefined) fila.instagram = c.instagram;
  if (c.email !== undefined) fila.email = c.email;
  if (c.mensajeCumpleanos !== undefined) fila.mensaje_cumpleanos = c.mensajeCumpleanos;
  if (c.resumenAnualActivo !== undefined) fila.resumen_anual_activo = c.resumenAnualActivo;
  if (c.resumenAnualDesde !== undefined) fila.resumen_anual_desde = c.resumenAnualDesde;
  if (c.resumenAnualHasta !== undefined) fila.resumen_anual_hasta = c.resumenAnualHasta;
  if (c.clienteDelMesActivo !== undefined) fila.cliente_del_mes_activo = c.clienteDelMesActivo;
  if (c.navidadActiva !== undefined) fila.navidad_activa = c.navidadActiva;
  if (c.mensajeNavidad !== undefined) fila.mensaje_navidad = c.mensajeNavidad;
  if (c.buzonActivo !== undefined) fila.buzon_activo = c.buzonActivo;
  if (c.buzonDesde !== undefined) fila.buzon_desde = c.buzonDesde;
  if (c.buzonHasta !== undefined) fila.buzon_hasta = c.buzonHasta;
  return fila;
}

export function deDiasCierre(dias: ConfigCentro['diasCierre']): FilaDiaCierre[] {
  return dias.map((d) => ({ fecha: d.fecha, motivo: d.motivo }));
}

// ---------------------------------------------------------------------------
// Actividades y tarifas
// ---------------------------------------------------------------------------

export function aActividad(f: FilaActividad): Actividad {
  return {
    id: f.id, nombre: f.nombre, categoria: f.categoria, descripcion: f.descripcion, color: f.color, activa: f.activa,
    nombreWeb: f.nombre_web ?? '', duracionMin: f.duracion_min ?? 55, lema: f.lema ?? '', descripcionLarga: f.descripcion_larga ?? '', icono: f.icono ?? '', fotoUrl: f.foto_url ?? '',
  };
}
export function deActividad(a: Actividad): Omit<FilaActividad, 'orden'> {
  return {
    id: a.id, nombre: a.nombre, categoria: a.categoria, descripcion: a.descripcion, color: a.color, activa: a.activa,
    nombre_web: a.nombreWeb ?? '', duracion_min: a.duracionMin ?? 55, lema: a.lema ?? '', descripcion_larga: a.descripcionLarga ?? '', icono: a.icono ?? '', foto_url: a.fotoUrl ?? '',
  };
}

export function aTarifa(f: FilaTarifa, cupos: FilaTarifaCupo[]): Tarifa {
  return {
    id: f.id, nombre: f.nombre, descripcion: f.descripcion, tipo: f.tipo,
    cupos: cupos.filter((c) => c.tarifa_id === f.id).map((c) => ({ categoria: c.categoria, sesionesSemana: c.sesiones_semana })),
    bono: f.tipo === 'BONO' && f.bono_sesiones != null && f.bono_categoria != null
      ? { sesiones: f.bono_sesiones, categoria: f.bono_categoria, validezMeses: f.bono_validez_meses ?? 6 }
      : null,
    recuperacion: { permitida: f.recuperacion_permitida, categoriasExtra: f.recuperacion_categorias_extra ?? [], maxPendientes: f.recuperacion_max_pendientes },
    clasesTambienEn: f.cupo_categorias_extra ?? [],
    precioCentimos: f.precio_centimos, activa: f.activa, orden: f.orden,
  };
}
export function deTarifa(t: Tarifa): { tarifa: FilaTarifa; cupos: FilaTarifaCupo[] } {
  return {
    tarifa: {
      id: t.id, nombre: t.nombre, descripcion: t.descripcion, tipo: t.tipo,
      bono_sesiones: t.tipo === 'BONO' ? t.bono?.sesiones ?? null : null,
      bono_categoria: t.tipo === 'BONO' ? t.bono?.categoria ?? null : null,
      bono_validez_meses: t.tipo === 'BONO' ? t.bono?.validezMeses ?? null : null,
      recuperacion_permitida: t.recuperacion.permitida,
      recuperacion_categorias_extra: t.recuperacion.categoriasExtra,
      recuperacion_max_pendientes: t.recuperacion.maxPendientes,
      cupo_categorias_extra: t.clasesTambienEn,
      precio_centimos: t.precioCentimos, activa: t.activa, orden: t.orden,
    },
    cupos: (t.tipo === 'RECURRENTE' ? t.cupos : []).map((c) => ({ tarifa_id: t.id, categoria: c.categoria, sesiones_semana: c.sesionesSemana })),
  };
}

// ---------------------------------------------------------------------------
// Trabajadores
// ---------------------------------------------------------------------------

export function aTrabajador(f: FilaTrabajador, permisos: FilaTrabajadorPermiso[]): Trabajador {
  return {
    id: f.id, nombre: f.nombre, apellidos: f.apellidos, email: f.email, telefono: f.telefono, rol: f.rol,
    permisos: permisos.filter((p) => p.trabajador_id === f.id).map((p) => p.permiso),
    ambito: f.rol === 'ADMIN' ? 'CENTRO' : f.ambito ?? 'CENTRO',
    esMonitor: f.es_monitor, color: f.color, activo: f.activo, userId: f.user_id, veFinanzas: f.ve_finanzas === true, gestionaHorario: f.gestiona_horario === true,
    atiendeBuzon: f.atiende_buzon === true, buzonPush: f.buzon_push !== false,
  };
}
/** Un cliente solo ve la vista `monitores`: sin contacto, rol MONITOR y sin permisos. */
export function aTrabajadorDesdeMonitor(f: FilaMonitor): Trabajador {
  return {
    id: f.id, nombre: f.nombre, apellidos: f.apellidos, email: '', telefono: '', rol: 'MONITOR', permisos: [], ambito: 'CENTRO',
    esMonitor: f.es_monitor, color: f.color, activo: f.activo, userId: null,
  };
}
/** No incluye user_id: la vinculación con la cuenta de acceso se hace desde Supabase, no desde la app. */
/**
 * `conFinanzas`: solo quien ve las finanzas manda la columna ve_finanzas (el servidor la conservaría igual,
 * pero así ni siquiera viaja). `conHorario`: lo mismo con gestiona_horario (0038). `conBuzon`: con atiende_buzon (0052).
 */
export function deTrabajador(t: Trabajador, conFinanzas = false, conHorario = false, conBuzon = false): { trabajador: Omit<FilaTrabajador, 'user_id'>; permisos: FilaTrabajadorPermiso[] } {
  return {
    trabajador: {
      id: t.id, nombre: t.nombre, apellidos: t.apellidos, email: t.email, telefono: t.telefono, rol: t.rol,
      ambito: t.rol === 'ADMIN' ? 'CENTRO' : t.ambito, es_monitor: t.esMonitor, color: t.color, activo: t.activo,
      ...(conFinanzas ? { ve_finanzas: t.veFinanzas === true } : {}),
      ...(conHorario ? { gestiona_horario: t.gestionaHorario === true } : {}),
      // 0052: solo quien atiende el buzón manda la columna (antes de la migración no existe y nadie lo atiende).
      ...(conBuzon ? { atiende_buzon: t.atiendeBuzon === true } : {}),
    },
    permisos: t.permisos.map((p) => ({ trabajador_id: t.id, permiso: p })),
  };
}

// ---------------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------------

export const CLINICA_VACIA: InformacionClinica = { lesiones: '', patologias: '', observaciones: '', actualizadaEl: null };

export function aCliente(f: FilaCliente, clinica: FilaClienteClinica | null | undefined): Cliente {
  return {
    id: f.id, nombre: f.nombre, apellidos: f.apellidos, dni: f.dni, direccion: f.direccion, email: f.email, telefono: f.telefono,
    clinica: clinica
      ? { lesiones: clinica.lesiones, patologias: clinica.patologias, observaciones: clinica.observaciones, actualizadaEl: aInstanteONull(clinica.actualizado_el) }
      : { ...CLINICA_VACIA },
    notificacionesPush: f.notificaciones_push, activo: f.activo, userId: f.user_id, altaEl: aFecha(f.alta_el), bajaEl: f.baja_el ? aFecha(f.baja_el) : null,
    fotoUrl: f.foto_url ?? null,
    consentimientoEl: aInstanteONull(f.consentimiento_el), consentimientoVersion: f.consentimiento_version ?? null,
    consentimientoAdjunto: f.consentimiento_adjunto ?? null,
    fechaNacimiento: f.fecha_nacimiento ? aFecha(f.fecha_nacimiento) : null,
    // Sin la migración 0055 las columnas no llegan: se dejan sin definir para no mandarlas al guardar.
    ...(f.codigo_postal !== undefined ? { codigoPostal: f.codigo_postal } : {}),
    ...(f.poblacion !== undefined ? { poblacion: f.poblacion } : {}),
    ...(f.recordatorio_clases !== undefined ? { recordatorioClases: f.recordatorio_clases } : {}),
  };
}
/**
 * Sin user_id (se vincula desde Supabase), sin la parte clínica (tabla aparte), sin la foto
 * (la gestiona `actualizarFotoCliente` junto con el bucket) y sin el consentimiento (lo registran
 * `registrarConsentimiento`/`registrarConsentimientoPapel`); así guardar la ficha nunca los pisa.
 */
export function deCliente(c: Cliente): Omit<FilaCliente, 'user_id' | 'foto_url' | 'consentimiento_el' | 'consentimiento_version' | 'consentimiento_adjunto' | 'recordatorio_clases'> {
  return {
    id: c.id, nombre: c.nombre, apellidos: c.apellidos, dni: c.dni, direccion: c.direccion, email: c.email, telefono: c.telefono,
    notificaciones_push: c.notificacionesPush, activo: c.activo, alta_el: c.altaEl, baja_el: c.bajaEl,
    ...(c.fechaNacimiento !== undefined ? { fecha_nacimiento: c.fechaNacimiento || null } : {}),
    ...(c.codigoPostal !== undefined ? { codigo_postal: c.codigoPostal } : {}),
    ...(c.poblacion !== undefined ? { poblacion: c.poblacion } : {}),
  };
}
export function deClinica(clienteId: Id, clinica: InformacionClinica, actualizadaPor: Id | null): Omit<FilaClienteClinica, 'actualizado_el'> {
  return { cliente_id: clienteId, lesiones: clinica.lesiones, patologias: clinica.patologias, observaciones: clinica.observaciones, actualizada_por: actualizadaPor };
}

// ---------------------------------------------------------------------------
// Horario y clases
// ---------------------------------------------------------------------------

export function aPlantilla(f: FilaPlantillaClase): PlantillaClase {
  return {
    id: f.id, actividadId: f.actividad_id, diaSemana: f.dia_semana as DiaSemana, horaInicio: aHora(f.hora_inicio), duracionMin: f.duracion_min,
    monitorId: f.monitor_id ?? '', plazas: f.plazas, activa: f.activa,
    vigenciaDesde: f.vigencia_desde ? aFecha(f.vigencia_desde) : null, vigenciaHasta: f.vigencia_hasta ? aFecha(f.vigencia_hasta) : null,
    ...(f.eliminada_el ? { eliminadaEl: aInstante(f.eliminada_el) } : {}),
    ...(f.publicada === false ? { publicada: false } : {}),
  };
}
/** `publicada` solo viaja si se conoce (franja nueva: false; al editar se conserva lo que tenga el servidor). */
export function dePlantilla(p: PlantillaClase): FilaPlantillaClase {
  return {
    id: p.id, actividad_id: p.actividadId, dia_semana: p.diaSemana, hora_inicio: deHora(p.horaInicio), duracion_min: p.duracionMin,
    monitor_id: p.monitorId || null, plazas: p.plazas, activa: p.activa, vigencia_desde: p.vigenciaDesde || null, vigencia_hasta: p.vigenciaHasta || null,
    ...(p.publicada !== undefined ? { publicada: p.publicada } : {}),
  };
}

export interface FilaOcupacionClase { clase_id: string; fecha: string; ocupadas: number; en_espera?: number | null }

export function aClase(f: FilaClase, ocupadas?: number, enEspera?: number | null): Clase {
  return {
    ...(ocupadas !== undefined ? { ocupadas } : {}),
    ...(typeof enEspera === 'number' ? { enEspera } : {}),
    ...(f.publicada === false ? { publicada: false } : {}),
    ...(f.plazas_retenidas ? { plazasRetenidas: f.plazas_retenidas } : {}),
    id: f.id, plantillaId: f.plantilla_id, actividadId: f.actividad_id, fecha: aFecha(f.fecha), horaInicio: aHora(f.hora_inicio), duracionMin: f.duracion_min,
    monitorId: f.monitor_id ?? '', plazas: f.plazas, estado: f.estado, extraordinaria: f.extraordinaria, claseAlternativaId: f.clase_alternativa_id,
    motivoCancelacion: f.motivo_cancelacion, canceladaEl: aInstanteONull(f.cancelado_el), canceladaPor: f.cancelado_por,
  };
}
/** Fila para insertar una clase extraordinaria (sin plantilla, estado PROGRAMADA). Nace sin publicar (0039). */
export function deClaseNueva(c: Pick<Clase, 'id' | 'actividadId' | 'fecha' | 'horaInicio' | 'duracionMin' | 'monitorId' | 'plazas'>): Pick<FilaClase, 'id' | 'plantilla_id' | 'actividad_id' | 'fecha' | 'hora_inicio' | 'duracion_min' | 'monitor_id' | 'plazas' | 'estado' | 'extraordinaria' | 'publicada'> {
  return {
    id: c.id, plantilla_id: null, actividad_id: c.actividadId, fecha: c.fecha, hora_inicio: deHora(c.horaInicio), duracion_min: c.duracionMin,
    monitor_id: c.monitorId || null, plazas: c.plazas, estado: 'PROGRAMADA', extraordinaria: true, publicada: false,
  };
}

// ---------------------------------------------------------------------------
// Contratos, reservas y recuperaciones
// ---------------------------------------------------------------------------

export function aContrato(f: FilaContrato, franjas: FilaContratoFranja[]): Contrato {
  return {
    id: f.id, clienteId: f.cliente_id, tarifaId: f.tarifa_id, fechaInicio: aFecha(f.fecha_inicio), fechaFin: aFecha(f.fecha_fin), modalidad: f.modalidad,
    franjasFijas: franjas.filter((x) => x.contrato_id === f.id).map((x) => ({ plantillaId: x.plantilla_id })),
    sesionesRestantes: f.sesiones_restantes, estado: f.estado, actividadesPermitidasIds: f.actividades_permitidas_ids ?? [], notas: f.notas,
    oferta: f.oferta ?? 'NINGUNA', importeCentimos: f.importe_centimos ?? null, metodoPago: f.metodo_pago ?? null,
    creadoEl: aInstante(f.creado_el), creadoPor: actor(f.creado_por),
  };
}

const METODOS = new Set<string>(METODOS_PAGO);
/** En la tabla `pagos` el método va en `proveedor` (preparada para Stripe). Los estados que la app no usa cuentan como cancelados. */
export function aPago(f: FilaPago): Pago {
  const estado: EstadoPago = f.estado === 'PAGADO' || f.estado === 'PENDIENTE' ? f.estado : 'CANCELADO';
  return {
    id: f.id, contratoId: f.contrato_id, clienteId: f.cliente_id, concepto: f.concepto ?? '', importeCentimos: f.importe_centimos,
    venceEl: f.vence_el ? aFecha(f.vence_el) : null, estado, metodo: METODOS.has(f.proveedor) ? (f.proveedor as MetodoPago) : null,
    pagadoEl: f.pagado_el ? aInstante(f.pagado_el) : null, creadoEl: aInstante(f.creado_el),
    mes: f.mes ? mesDe(aFecha(f.mes)) : mesDe(f.vence_el ? aFecha(f.vence_el) : f.pagado_el ? aFecha(f.pagado_el) : aFecha(f.creado_el)),
  };
}

export function dePago(p: Omit<Pago, 'creadoEl'>): Record<string, unknown> {
  return {
    id: p.id, contrato_id: p.contratoId, cliente_id: p.clienteId, concepto: p.concepto, importe_centimos: p.importeCentimos,
    vence_el: p.venceEl, mes: p.mes, estado: p.estado, proveedor: p.metodo ?? 'SIN_INDICAR', pagado_el: p.estado === 'PAGADO' ? p.pagadoEl ?? new Date().toISOString() : null,
  };
}

export function aReserva(f: FilaReserva): Reserva {
  return {
    id: f.id, claseId: f.clase_id, clienteId: f.cliente_id, contratoId: f.contrato_id, origen: f.origen, estado: f.estado, asistencia: f.asistencia,
    recuperacionUsadaId: f.recuperacion_usada_id, creadaEl: aInstante(f.creado_el), creadaPor: actor(f.creado_por),
    canceladaEl: aInstanteONull(f.cancelado_el), canceladaPor: f.cancelado_por,
    ...(f.cancelacion_libre ? { cancelacionLibre: true } : {}),
    ...(f.cuenta_en ? { cuentaEn: aFecha(f.cuenta_en) } : {}),
  };
}

export function aRecuperacion(f: FilaRecuperacion): Recuperacion {
  return {
    id: f.id, clienteId: f.cliente_id, contratoId: f.contrato_id, reservaOrigenId: f.reserva_origen_id, categoriaOrigen: f.categoria_origen,
    categoriasPermitidas: f.categorias_permitidas ?? [], motivo: f.motivo, estado: f.estado, caducaEl: aFecha(f.caduca_el),
    usadaEnReservaId: f.usada_en_reserva_id, creadaEl: aInstante(f.creado_el), creadaPor: actor(f.creado_por), nota: f.nota,
  };
}

// ---------------------------------------------------------------------------
// Avisos
// ---------------------------------------------------------------------------

export function aDestino(f: Pick<FilaAviso, 'destino_tipo' | 'destino_clase_id' | 'destino_actividad_id'>, destinatariosIds: Id[]): DestinoAviso {
  switch (f.destino_tipo) {
    case 'CLASE':
      return { tipo: 'CLASE', claseId: f.destino_clase_id ?? '' };
    case 'ACTIVIDAD':
      return { tipo: 'ACTIVIDAD', actividadId: f.destino_actividad_id ?? '' };
    case 'CLIENTES':
      return { tipo: 'CLIENTES', clienteIds: destinatariosIds };
    default:
      return { tipo: 'TODOS' };
  }
}

export function aAviso(f: FilaAviso, destinatarios: FilaAvisoDestinatario[]): Aviso {
  const destinatariosIds = destinatarios.filter((d) => d.aviso_id === f.id).map((d) => d.cliente_id);
  return {
    id: f.id, titulo: f.titulo, cuerpo: f.cuerpo, destino: aDestino(f, destinatariosIds), destinatariosIds, importante: f.importante,
    publicadoEl: aInstante(f.publicado_el), publicadoPor: actor(f.publicado_por),
    ...(f.consulta_id ? { consultaId: f.consulta_id } : {}),
  };
}

/** Seguimiento (0056): notas y pausas del equipo sobre los alumnos que dejan de venir. */
export interface FilaSeguimiento { id: string; cliente_id: string; nota: string; pausa_hasta: string | null; creado_el: string; creado_por: string | null }
export function aSeguimiento(f: FilaSeguimiento): Seguimiento {
  return { id: f.id, clienteId: f.cliente_id, nota: f.nota, pausaHasta: f.pausa_hasta ? aFecha(f.pausa_hasta) : null, creadoEl: aInstante(f.creado_el), creadoPor: f.creado_por };
}

/** Consultas del buzón con sus mensajes en orden. `respuestas` (quién contestó) solo llega a quien atiende el buzón. */
export function aConsultas(filas: FilaConsulta[], mensajes: FilaConsultaMensaje[], respuestas: FilaConsultaRespuesta[]): Consulta[] {
  const autorDe = new Map(respuestas.map((r) => [r.mensaje_id, r.trabajador_id]));
  const porConsulta = new Map<string, MensajeConsulta[]>();
  for (const m of [...mensajes].sort((a, b) => a.creado_el.localeCompare(b.creado_el))) {
    const lista = porConsulta.get(m.consulta_id) ?? [];
    lista.push({ id: m.id, autor: m.autor, texto: m.texto, creadoEl: aInstante(m.creado_el), ...(autorDe.has(m.id) ? { trabajadorId: autorDe.get(m.id) ?? null } : {}) });
    porConsulta.set(m.consulta_id, lista);
  }
  return filas.map((f) => ({
    id: f.id, clienteId: f.cliente_id, motivo: f.motivo, estado: f.estado, creadaEl: aInstante(f.creada_el), actualizadaEl: aInstante(f.actualizada_el),
    leidaClienteEl: f.leida_cliente_el ? aInstante(f.leida_cliente_el) : null, mensajes: porConsulta.get(f.id) ?? [],
  }));
}

/** Parámetros de la RPC publicar_aviso a partir de un DestinoAviso. */
export function deDestino(d: DestinoAviso): { p_destino_tipo: DestinoAviso['tipo']; p_destino_id: Id | null; p_cliente_ids: Id[] | null } {
  switch (d.tipo) {
    case 'CLASE':
      return { p_destino_tipo: 'CLASE', p_destino_id: d.claseId, p_cliente_ids: null };
    case 'ACTIVIDAD':
      return { p_destino_tipo: 'ACTIVIDAD', p_destino_id: d.actividadId, p_cliente_ids: null };
    case 'CLIENTES':
      return { p_destino_tipo: 'CLIENTES', p_destino_id: null, p_cliente_ids: d.clienteIds };
    default:
      return { p_destino_tipo: 'TODOS', p_destino_id: null, p_cliente_ids: null };
  }
}

export function aLectura(f: FilaAvisoLectura): LecturaAviso {
  return { avisoId: f.aviso_id, clienteId: f.cliente_id, leidoEl: aInstante(f.leido_el) };
}

// ---------------------------------------------------------------------------
// Auditoría y usuarios
// ---------------------------------------------------------------------------

/** Tabla lista_espera (0021): el personal ve las de su ámbito; cada alumno las suyas. */
/** Días quitados de una franja (0042/0047). RLS: solo el personal. */
export interface FilaClaseQuitada { plantilla_id: string; fecha: string }
export function aClaseQuitada(f: FilaClaseQuitada): { plantillaId: string; fecha: string } {
  return { plantillaId: f.plantilla_id, fecha: f.fecha };
}

export interface FilaListaEspera { id: string; clase_id: string; cliente_id: string; reserva_cambio_id: string | null; creado_el: string; contrato_fijo_id?: string | null }
/** Vista mi_lista_espera (0021): la posición del alumno autenticado en cada lista. */
export interface FilaMiListaEspera { id: string; clase_id: string; posicion: number }
export function aEntradaListaEspera(f: FilaListaEspera, posicion?: number): EntradaListaEspera {
  return {
    ...(posicion !== undefined ? { posicion } : {}),
    id: f.id, claseId: f.clase_id, clienteId: f.cliente_id, reservaCambioId: f.reserva_cambio_id, creadaEl: aInstante(f.creado_el),
    ...(f.contrato_fijo_id ? { contratoFijoId: f.contrato_fijo_id } : {}),
  };
}

export interface FilaPremioMes {
  mes: string; cliente_id: string; clases: number; motivo: string; anunciado_el: string; publico: boolean | null; nombre_publico: string;
}
export function aPremioMes(f: FilaPremioMes): PremioMes {
  return { mes: aFecha(f.mes), clienteId: f.cliente_id, clases: f.clases, motivo: f.motivo ?? '', anunciadoEl: aInstante(f.anunciado_el), publico: f.publico, nombrePublico: f.nombre_publico ?? '' };
}

export function aPortadaImagen(f: FilaPortadaImagen): PortadaImagen {
  return { id: f.id, url: f.url, pie: f.pie ?? '', orden: f.orden, activa: f.activa, creadoEl: aInstante(f.creado_el) };
}
export function dePortadaImagen(p: PortadaImagen): Omit<FilaPortadaImagen, 'creado_el'> {
  return { id: p.id, url: p.url, pie: p.pie, orden: p.orden, activa: p.activa };
}

export function aAuditoria(f: FilaAuditoria): RegistroAuditoria {
  return {
    id: f.id, instante: aInstante(f.instante), actorId: actor(f.actor_id), actorNombre: f.actor_nombre, accion: f.accion,
    entidad: f.entidad, entidadId: f.entidad_id, detalle: f.detalle,
  };
}

/** `usuarios` no existe como tabla: se deriva de clientes y trabajadores con cuenta vinculada. */
export function derivarUsuarios(clientes: Cliente[], trabajadores: Trabajador[]): Usuario[] {
  return [
    ...trabajadores.filter((t) => t.userId).map((t): Usuario => ({ id: t.userId!, email: t.email, tipo: 'TRABAJADOR', clienteId: null, trabajadorId: t.id })),
    ...clientes.filter((c) => c.userId).map((c): Usuario => ({ id: c.userId!, email: c.email, tipo: 'CLIENTE', clienteId: c.id, trabajadorId: null })),
  ];
}
