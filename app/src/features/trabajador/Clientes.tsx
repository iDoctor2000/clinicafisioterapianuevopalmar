import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, UserPlus, Users } from 'lucide-react';
import type { Cliente } from '@/domain/types';
import { hoyISO } from '@/domain/fechas';
import { nombreCompleto } from '@/data/selectores';
import { Boton, Chip, Entrada, Interruptor, Tarjeta, Vacio, toast } from '@/ui';
import { useTrabajador } from './useTrabajador';
import { buscarClientes, fichasConMismoNombre, resumenCliente } from './consultas';
import { pagosVencidos } from '@/domain/cobros';
import { esCumpleanos } from '@/domain/logros';
import { MAX_CODIGO_POSTAL, MAX_POBLACION, limpiarCodigoPostal, limpiarTexto, poblacionesConocidas, poblacionesPorCodigoPostal } from '@/domain/poblacion';
import { AvatarCliente, CampoBusqueda, Confirmacion, Encabezado, Segmentado } from './comunes';
import { ChipConsentimiento, estadoConsentimiento } from './Consentimientos';
import { BotonRenovaciones } from './Renovaciones';

type FiltroConsentimiento = 'TODOS' | 'FIRMADOS' | 'PENDIENTES';
const FILTROS_CONSENTIMIENTO: FiltroConsentimiento[] = ['TODOS', 'FIRMADOS', 'PENDIENTES'];

export function Clientes() {
  const { db, puede, limitado } = useTrabajador();
  const navigate = useNavigate();
  const [texto, setTexto] = useState('');
  const [filtro, setFiltro] = useState<'ACTIVOS' | 'TODOS'>('ACTIVOS');
  // El panel de administración enlaza con ?consentimiento=PENDIENTES (o FIRMADOS).
  const [params, setParams] = useSearchParams();
  const pedido = params.get('consentimiento') as FiltroConsentimiento | null;
  const consentimiento: FiltroConsentimiento = pedido && FILTROS_CONSENTIMIENTO.includes(pedido) ? pedido : 'TODOS';
  const setConsentimiento = (v: FiltroConsentimiento) => setParams(v === 'TODOS' ? {} : { consentimiento: v }, { replace: true });
  const hoy = hoyISO();
  const base = buscarClientes(db, texto, filtro === 'ACTIVOS');
  const lista = consentimiento === 'TODOS' ? base : base.filter((c) => (estadoConsentimiento(c) === 'PENDIENTE') === (consentimiento === 'PENDIENTES'));
  const pendientes = base.filter((c) => estadoConsentimiento(c) === 'PENDIENTE').length;

  return (
    <div>
      <Encabezado
        titulo={limitado ? 'Mis alumnos' : 'Clientes'}
        subtitulo={`${db.clientes.filter((c) => c.activo).length} activos · ${db.clientes.length} en total${limitado ? ' · solo alumnos de tus clases' : ''}`}
        acciones={puede('CLIENTES_EDITAR') && !limitado && <><BotonRenovaciones /><Boton tamano="sm" onClick={() => navigate('/clientes/nuevo')}><UserPlus className="h-5 w-5" /> Nuevo cliente</Boton></>}
      />
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <CampoBusqueda valor={texto} onCambio={setTexto} placeholder="Buscar por nombre, apellidos, DNI o teléfono" className="flex-1" />
        <Segmentado valor={filtro} onCambio={setFiltro} opciones={[{ valor: 'ACTIVOS', texto: 'Activos' }, { valor: 'TODOS', texto: 'Todos' }]} />
      </div>
      {!limitado && (
        <div className="flex items-center gap-2 flex-wrap mb-4">
          <span className="text-sm text-ink-muted">Consentimiento:</span>
          <Segmentado valor={consentimiento} onCambio={setConsentimiento} opciones={[{ valor: 'TODOS', texto: 'Todos' }, { valor: 'FIRMADOS', texto: `Firmados (${base.length - pendientes})` }, { valor: 'PENDIENTES', texto: `Pendientes (${pendientes})` }]} />
        </div>
      )}
      {lista.length === 0 ? (
        <Vacio icono={Users} titulo="Sin resultados" texto={texto ? 'Prueba con otro nombre, DNI o teléfono.' : limitado ? 'Aquí aparecerán los clientes con reserva en alguna de tus clases.' : 'Todavía no hay clientes.'} />
      ) : (
        <Tarjeta>
          <ul className="divide-y divide-ink/5">
            {lista.map((c) => {
              const r = resumenCliente(db, c, hoy);
              return (
                <li key={c.id}>
                  <Link to={`/clientes/${c.id}`} className="flex items-center gap-3 p-3 sm:px-4 hover:bg-sand tap">
                    <AvatarCliente cliente={c} />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold truncate">{nombreCompleto(c)}</span>
                        {!c.activo && <Chip tono="rojo">Baja</Chip>}
                        {pagosVencidos(db.pagos, c.id, hoy).length > 0 && <Chip tono="rojo">Pago pendiente</Chip>}
                        {esCumpleanos(c.fechaNacimiento, hoy) && <Chip tono="ambar">🎂 Cumple hoy</Chip>}
                        {(consentimiento !== 'TODOS' || estadoConsentimiento(c) === 'PENDIENTE') && c.activo && <ChipConsentimiento cliente={c} />}
                      </span>
                      <span className="block text-sm text-ink-muted truncate">
                        {r.tarifa ? `${r.tarifa.nombre} · ${r.contrato?.modalidad === 'FIJO' ? 'horario fijo' : 'turno libre'}` : 'Sin tarifa activa'}
                      </span>
                    </span>
                    <span className="hidden sm:flex gap-1.5 shrink-0">
                      {r.tarifa?.tipo === 'BONO' && r.contrato && <Chip tono="cocoa">{r.contrato.sesionesRestantes ?? 0}/{r.tarifa.bono?.sesiones}</Chip>}
                      {r.recuperaciones > 0 && <Chip tono="azul">{r.recuperaciones} recup.</Chip>}
                    </span>
                    <ChevronRight className="h-5 w-5 text-ink-muted shrink-0" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Tarjeta>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Formulario de datos personales (compartido por alta y edición)
// ---------------------------------------------------------------------------

export type DatosCliente = Pick<Cliente, 'nombre' | 'apellidos' | 'dni' | 'telefono' | 'email' | 'direccion' | 'codigoPostal' | 'poblacion' | 'notificacionesPush' | 'activo' | 'altaEl' | 'bajaEl' | 'fechaNacimiento'>;

export function FormularioCliente({ inicial, onGuardar, textoGuardar = 'Guardar', edicion, onCancelar }: { inicial: DatosCliente; onGuardar: (d: DatosCliente) => void; textoGuardar?: string; edicion?: boolean; onCancelar?: () => void }) {
  const { db } = useTrabajador();
  const [d, setD] = useState<DatosCliente>(inicial);
  const set = <K extends keyof DatosCliente>(k: K, v: DatosCliente[K]) => setD((x) => ({ ...x, [k]: v }));
  // 0055: poblaciones ya escritas (para sugerirlas) y la de cada código postal (para rellenarla sola).
  const conocidas = useMemo(() => poblacionesConocidas(db.clientes), [db.clientes]);
  const deCp = useMemo(() => poblacionesPorCodigoPostal(db.clientes), [db.clientes]);
  const cambiarCp = (cp: string) => setD((x) => {
    const sugerida = deCp.get(limpiarCodigoPostal(cp));
    // Se rellena si la población está vacía o es la que se puso sola con el código postal anterior.
    const automatica = !limpiarTexto(x.poblacion) || limpiarTexto(x.poblacion) === deCp.get(limpiarCodigoPostal(x.codigoPostal));
    return { ...x, codigoPostal: cp, ...(sugerida && automatica ? { poblacion: sugerida } : {}) };
  });
  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!d.nombre.trim() || !d.apellidos.trim()) return toast.error('Nombre y apellidos son obligatorios.');
    onGuardar({
      ...d, nombre: d.nombre.trim(), apellidos: d.apellidos.trim(), dni: d.dni.trim().toUpperCase(), telefono: d.telefono.trim(), email: d.email.trim(),
      // Sin tocar (y sin la migración 0055) se quedan sin definir y no se mandan.
      ...(d.codigoPostal !== undefined ? { codigoPostal: limpiarCodigoPostal(d.codigoPostal) } : {}),
      ...(d.poblacion !== undefined ? { poblacion: limpiarTexto(d.poblacion) } : {}),
    });
  };
  return (
    <form onSubmit={enviar} className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <Entrada etiqueta="Nombre" value={d.nombre} onChange={(e) => set('nombre', e.target.value)} required autoComplete="off" />
        <Entrada etiqueta="Apellidos" value={d.apellidos} onChange={(e) => set('apellidos', e.target.value)} required autoComplete="off" />
        <Entrada etiqueta="DNI / NIE" value={d.dni} onChange={(e) => set('dni', e.target.value)} autoComplete="off" />
        <Entrada etiqueta="Teléfono" type="tel" value={d.telefono} onChange={(e) => set('telefono', e.target.value)} autoComplete="off" />
        <Entrada etiqueta="Correo electrónico" type="email" value={d.email} onChange={(e) => set('email', e.target.value)} autoComplete="off" />
        <Entrada etiqueta="Dirección" value={d.direccion} onChange={(e) => set('direccion', e.target.value)} autoComplete="off" />
        <Entrada etiqueta="Código postal" inputMode="numeric" maxLength={MAX_CODIGO_POSTAL} value={d.codigoPostal ?? ''} onChange={(e) => cambiarCp(e.target.value)} autoComplete="off" />
        <Entrada etiqueta="Población" ayuda="Para saber de dónde vienen los alumnos (Estadísticas)." list="poblaciones-conocidas" maxLength={MAX_POBLACION} value={d.poblacion ?? ''} onChange={(e) => set('poblacion', e.target.value)} autoComplete="off" />
        <datalist id="poblaciones-conocidas">{conocidas.map((x) => <option key={x} value={x} />)}</datalist>
        <Entrada etiqueta="Fecha de nacimiento (opcional)" ayuda="Para felicitarle el día de su cumpleaños." type="date" value={d.fechaNacimiento ?? ''} onChange={(e) => set('fechaNacimiento', e.target.value || null)} />
        <Entrada etiqueta="Fecha de alta" type="date" value={d.altaEl} onChange={(e) => set('altaEl', e.target.value)} />
        {edicion && <Entrada etiqueta="Fecha de baja" type="date" value={d.bajaEl ?? ''} onChange={(e) => set('bajaEl', e.target.value || null)} />}
      </div>
      <div className="divide-y divide-ink/5 rounded-2xl border border-ink/10 px-4">
        <Interruptor activo={d.notificacionesPush} onCambio={(v) => set('notificacionesPush', v)} etiqueta="Notificaciones en el móvil" descripcion="Recibe avisos del centro en la app." />
        {edicion && <Interruptor activo={d.activo} onCambio={(v) => set('activo', v)} etiqueta="Cliente activo" descripcion={d.activo ? 'Un cliente de baja no aparece en la lista principal ni recibe avisos.' : 'Al guardar se finaliza su contrato, se le quitan las clases futuras (deja libres sus plazas) y sale de las listas de espera. Lo que deba sigue apuntado.'} />}
      </div>
      <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
        {onCancelar && <Boton type="button" variante="secundario" onClick={onCancelar}>Cancelar</Boton>}
        <Boton type="submit">{textoGuardar}</Boton>
      </div>
    </form>
  );
}

export function NuevoCliente() {
  const { db, ejecutar } = useTrabajador();
  const navigate = useNavigate();
  // Ya hay una ficha con ese nombre: se pregunta antes de crear otra (dos fichas de la misma persona descuadran
  // los cobros: el pago se apunta en una y la otra sigue debiendo).
  const [duplicado, setDuplicado] = useState<{ datos: DatosCliente; fichas: Cliente[] } | null>(null);
  const guardar = async (d: DatosCliente, confirmado = false) => {
    const mismas = confirmado ? [] : fichasConMismoNombre(db, d.nombre, d.apellidos);
    if (mismas.length > 0) { setDuplicado({ datos: d, fichas: mismas }); return; }
    setDuplicado(null);
    const r = await ejecutar('guardarCliente', { cliente: { ...d, clinica: { lesiones: '', patologias: '', observaciones: '', actualizadaEl: null }, userId: null, fotoUrl: null, consentimientoEl: null, consentimientoVersion: null } });
    if (r.ok) { toast.ok('Cliente creado.'); navigate(`/clientes/${r.valor.id}`, { replace: true }); } else toast.error(r.error);
  };
  return (
    <div className="max-w-3xl">
      <Encabezado atras="/clientes" titulo="Nuevo cliente" subtitulo="Después podrás asignarle una tarifa desde su ficha." />
      <Tarjeta className="p-4 sm:p-6">
        <FormularioCliente
          inicial={{ nombre: '', apellidos: '', dni: '', telefono: '', email: '', direccion: '', notificacionesPush: true, activo: true, altaEl: hoyISO(), bajaEl: null, fechaNacimiento: null }}
          onGuardar={(d) => guardar(d)} textoGuardar="Crear cliente" onCancelar={() => navigate('/clientes')}
        />
      </Tarjeta>
      <Confirmacion abierta={duplicado != null} onCerrar={() => setDuplicado(null)} titulo="Ya hay una ficha con ese nombre" textoConfirmar="Es otra persona: crear"
        onConfirmar={() => { if (duplicado) void guardar(duplicado.datos, true); }}>
        <p>Antes de crear otra, mira si es la misma persona. Si lo es, usa su ficha: con dos fichas, el pago se apunta en una y la otra sigue saliendo como pendiente.</p>
        <ul className="mt-2 space-y-1">
          {duplicado?.fichas.map((c) => (
            <li key={c.id}><Link to={`/clientes/${c.id}`} className="font-semibold underline">{nombreCompleto(c)}</Link>{!c.activo && <span className="text-rose"> · de baja</span>}{c.dni ? ` · DNI ${c.dni}` : ''}{c.telefono ? ` · ${c.telefono}` : ''}</li>
          ))}
        </ul>
      </Confirmacion>
    </div>
  );
}
