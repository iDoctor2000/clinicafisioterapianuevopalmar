/**
 * Seguimiento (0056): alumnos con tarifa activa que llevan semanas sin venir o faltan sin avisar, para
 * llamarles antes de que se den de baja. El equipo apunta lo que ha hablado y hasta cuándo no avisar.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { HeartHandshake, MessageCircle, NotebookPen, Phone, Sparkles } from 'lucide-react';
import type { Db } from '@/data/db';
import type { Id, ISODate } from '@/domain/types';
import { fechaCorta, fechaLarga, hoyISO, sumarDias } from '@/domain/fechas';
import {
  DIAS_PAUSA_POR_DEFECTO, DIAS_SIN_VENIR, FALTAS_PARA_AVISAR, MAX_DIAS_PAUSA, MAX_LETRAS_NOTA_SEGUIMIENTO,
  alumnosEnRiesgo, errorDeSeguimiento, tiempoSinVenir, type AlumnoEnRiesgo, type Seguimiento as NotaSeguimiento,
} from '@/domain/seguimiento';
import { nombreCompleto } from '@/data/selectores';
import { AreaTexto, Boton, Chip, Entrada, Hoja, Seleccion, Tarjeta, Vacio, toast } from '@/ui';
import { useTrabajador } from './useTrabajador';
import { AvatarCliente, Encabezado, Plegable, Seccion } from './comunes';

/** Alumnos de los que conviene ocuparse ahora (sin los que están en pausa). Para el aviso de "El día de hoy". */
export function useAlumnosEnRiesgo(db: Db, ahora: Date, activo: boolean) {
  return useMemo(() => (activo ? alumnosEnRiesgo(db, ahora) : { enRiesgo: [], enPausa: [] }), [db, ahora, activo]);
}

/** Número para wa.me: solo cifras, con el 34 delante si es un móvil español de 9 cifras. */
export function numeroWhatsApp(telefono: string): string | null {
  const cifras = telefono.replace(/\D/g, '').replace(/^00/, '');
  if (cifras.length === 9 && /^[67]/.test(cifras)) return `34${cifras}`;
  if (cifras.length >= 11) return cifras;
  return null;
}

/** "Más de 3 meses sin venir", "3 semanas sin venir", "No ha venido desde que empezó su tarifa (hace 3 semanas)". */
export function textoSinVenir(a: AlumnoEnRiesgo): string {
  if (a.masDeLoQueSeVe) return 'Más de 3 meses sin venir';
  if (a.sinEstrenar) return `No ha venido desde que empezó su tarifa (hace ${tiempoSinVenir(a.dias)})`;
  return `${tiempoSinVenir(a.dias)} sin venir`;
}

export function Seguimiento() {
  const { db, puede, limitado } = useTrabajador();
  const ahora = useMemo(() => new Date(), []);
  const { enRiesgo, enPausa } = useAlumnosEnRiesgo(db, ahora, !limitado);
  const [apuntar, setApuntar] = useState<AlumnoEnRiesgo | null>(null);
  const editar = puede('CLIENTES_EDITAR');

  if (limitado) {
    return (
      <div className="max-w-3xl">
        <Encabezado titulo="Seguimiento" />
        <Vacio icono={HeartHandshake} titulo="Solo para quien ve a todos los alumnos" texto="El seguimiento de quién deja de venir lo lleva quien ve a todos los alumnos del centro." />
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <Encabezado titulo="Seguimiento" subtitulo="Alumnos con tarifa activa que llevan tiempo sin venir o faltan sin avisar. Una llamada a tiempo evita muchas bajas." />

      {enRiesgo.length === 0 ? (
        <Tarjeta className="p-5 flex items-center gap-3 text-ink-soft mb-6">
          <Sparkles className="h-6 w-6 text-beige-600 shrink-0" />
          <span><strong className="text-ink">Todo en orden.</strong> Nadie con tarifa activa lleva más de {DIAS_SIN_VENIR / 7} semanas sin venir{enPausa.length > 0 ? ' (sin contar los que tienes en pausa)' : ''}.</span>
        </Tarjeta>
      ) : (
        <ul className="space-y-3 mb-6">
          {enRiesgo.map((a) => <li key={a.cliente.id}><FilaRiesgo a={a} db={db} hoy={hoyISO(ahora)} onApuntar={editar ? () => setApuntar(a) : undefined} /></li>)}
        </ul>
      )}

      {enPausa.length > 0 && (
        <div className="mb-6">
          <Plegable titulo={`En pausa (${enPausa.length})`}>
            <p className="text-sm text-ink-muted mb-3">Ya te has ocupado de ellos: no se avisa hasta la fecha que pusiste.</p>
            <ul className="space-y-3">
              {enPausa.map((a) => <li key={a.cliente.id}><FilaRiesgo a={a} db={db} hoy={hoyISO(ahora)} onApuntar={editar ? () => setApuntar(a) : undefined} enPausa /></li>)}
            </ul>
          </Plegable>
        </div>
      )}

      <Seccion titulo="Cómo se calcula">
        <Tarjeta className="p-4 text-sm text-ink-soft space-y-2">
          <p>Sale aquí quien tiene la tarifa activa y lleva <strong>{DIAS_SIN_VENIR / 7} semanas o más sin venir a ninguna clase</strong> (con bono, 4 semanas), o ha <strong>faltado sin avisar {FALTAS_PARA_AVISAR} veces o más</strong> en las últimas 4 semanas. Los días que el centro cierra no cuentan.</p>
          <p>En cuanto vuelve a una clase, sale de la lista solo. Si has hablado con él o ella, apúntalo y elige hasta cuándo no avisar (por ejemplo, si está de viaje o de baja unas semanas).</p>
          <p>Depende de pasar lista: una clase sin "No asiste" cuenta como que vino.</p>
        </Tarjeta>
      </Seccion>

      {apuntar && <HojaApuntar alumno={apuntar} hoy={hoyISO(ahora)} onCerrar={() => setApuntar(null)} />}
    </div>
  );
}

function FilaRiesgo({ a, db, hoy, onApuntar, enPausa }: { a: AlumnoEnRiesgo; db: Db; hoy: ISODate; onApuntar?: () => void; enPausa?: boolean }) {
  const { ejecutar } = useTrabajador();
  const [quitando, setQuitando] = useState(false);
  const tarifa = db.tarifas.find((t) => t.id === a.contrato.tarifaId);
  const wa = numeroWhatsApp(a.cliente.telefono);
  const tel = a.cliente.telefono.replace(/\s/g, '');
  const sinVenir = a.motivos.includes('SIN_VENIR');
  const quitarPausa = async () => {
    if (quitando) return;
    setQuitando(true);
    const r = await ejecutar('quitarPausaSeguimiento', { clienteId: a.cliente.id });
    setQuitando(false);
    if (r.ok) toast.ok('Hecho: vuelve a salir en la lista si sigue sin venir.');
    else toast.error(r.error);
  };
  return (
    <Tarjeta className="p-4">
      <div className="flex items-start gap-3">
        <AvatarCliente cliente={a.cliente} tamano="md" />
        <div className="flex-1 min-w-0">
          <Link to={`/clientes/${a.cliente.id}`} className="font-semibold text-[17px] hover:underline underline-offset-4">{nombreCompleto(a.cliente)}</Link>
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {sinVenir && <Chip tono={a.dias >= DIAS_SIN_VENIR * 2 || a.sinEstrenar ? 'rojo' : 'ambar'}>{textoSinVenir(a)}</Chip>}
            {a.motivos.includes('FALTAS') && <Chip tono="ambar">{a.faltas} faltas sin avisar en 4 semanas</Chip>}
            {a.nuevo && <Chip tono="azul">Alumno nuevo</Chip>}
            {a.bono && <Chip tono="gris">Bono</Chip>}
            {enPausa && a.pausaHasta && <Chip tono="gris">Sin avisar hasta el {fechaCorta(a.pausaHasta)}</Chip>}
          </div>
          <p className="text-sm text-ink-muted mt-2">
            {tarifa?.nombre ?? 'Tarifa'}{a.contrato.modalidad === 'FIJO' && tarifa?.tipo === 'RECURRENTE' ? ' · horario fijo' : ''}
            {a.ultimaClase ? ` · Última clase: ${fechaCorta(a.ultimaClase)}` : ''}
            {a.proximaClase ? ` · Tiene reservada: ${a.proximaClase === hoy ? 'hoy' : fechaCorta(a.proximaClase)}` : ' · Sin clases reservadas'}
          </p>
          <NotasSeguimiento notas={a.notas} db={db} max={2} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2 mt-3">
        {tel && <a href={`tel:${tel}`} className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-ink/10 bg-white font-semibold text-sm tap hover:border-beige-300"><Phone className="h-4 w-4" /> Llamar</a>}
        {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-ink/10 bg-white font-semibold text-sm tap hover:border-beige-300"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
        {onApuntar && <Boton tamano="sm" variante="suave" className="h-11" onClick={onApuntar}><NotebookPen className="h-4 w-4" /> {enPausa ? 'Apuntar otra nota' : 'Apuntar que he hablado'}</Boton>}
        {onApuntar && enPausa && <Boton tamano="sm" variante="fantasma" className="h-11" cargando={quitando} onClick={() => void quitarPausa()}>Volver a avisar</Boton>}
      </div>
    </Tarjeta>
  );
}

/** Notas del equipo sobre un alumno, de la más reciente a la más antigua. */
export function NotasSeguimiento({ notas, db, max }: { notas: NotaSeguimiento[]; db: Pick<Db, 'trabajadores'>; max?: number }) {
  const [todas, setTodas] = useState(false);
  const conTexto = notas.filter((n) => n.nota);
  if (conTexto.length === 0) return null;
  const visibles = todas || !max ? conTexto : conTexto.slice(0, max);
  const autor = (id: Id | null) => db.trabajadores.find((t) => t.id === id)?.nombre ?? 'El equipo';
  return (
    <ul className="mt-2 space-y-1.5">
      {visibles.map((n) => (
        <li key={n.id} className="text-sm rounded-xl bg-sand px-3 py-2">
          <span className="whitespace-pre-line break-words">{n.nota}</span>
          <span className="block text-xs text-ink-muted mt-0.5">{autor(n.creadoPor)} · {fechaCorta(n.creadoEl.slice(0, 10))}</span>
        </li>
      ))}
      {max && conTexto.length > max && !todas && (
        <li><button type="button" className="text-sm font-semibold text-beige-600 underline underline-offset-4 tap" onClick={() => setTodas(true)}>Ver las {conTexto.length} notas</button></li>
      )}
    </ul>
  );
}

type Pausa = '0' | '14' | '30' | '90' | 'FECHA';

function HojaApuntar({ alumno, hoy, onCerrar }: { alumno: AlumnoEnRiesgo; hoy: ISODate; onCerrar: () => void }) {
  const { ejecutar } = useTrabajador();
  const [nota, setNota] = useState('');
  const [pausa, setPausa] = useState<Pausa>(String(DIAS_PAUSA_POR_DEFECTO) as Pausa);
  const [fecha, setFecha] = useState<ISODate>(sumarDias(hoy, DIAS_PAUSA_POR_DEFECTO));
  const [enviando, setEnviando] = useState(false);
  const pausaHasta: ISODate | null = pausa === '0' ? null : pausa === 'FECHA' ? fecha || null : sumarDias(hoy, Number(pausa));
  const error = errorDeSeguimiento(nota, pausaHasta, hoy);
  const quedan = MAX_LETRAS_NOTA_SEGUIMIENTO - nota.length;
  const guardar = async () => {
    if (enviando || error) return;
    setEnviando(true);
    const r = await ejecutar('anotarSeguimiento', { clienteId: alumno.cliente.id, nota: nota.trim(), pausaHasta });
    setEnviando(false);
    if (r.ok) { toast.ok(pausaHasta ? `Apuntado. No se avisa de ${alumno.cliente.nombre} hasta el ${fechaLarga(pausaHasta)}.` : 'Apuntado.'); onCerrar(); }
    else toast.error(r.error);
  };
  return (
    <Hoja abierta onCerrar={onCerrar} titulo={`Seguimiento de ${alumno.cliente.nombre}`}>
      <div className="space-y-4">
        <AreaTexto
          etiqueta="¿Qué te ha dicho?" rows={3} value={nota} onChange={(e) => setNota(e.target.value)} autoFocus
          placeholder="Por ejemplo: está de viaje, vuelve en enero."
          ayuda={quedan < 100 ? (quedan < 0 ? `Sobran ${-quedan} letras.` : `Te quedan ${quedan} letras.`) : 'Solo lo ve el equipo. Las lesiones y lo de salud van en su ficha (Información clínica), no aquí.'}
        />
        <Seleccion etiqueta="No volver a avisar de este alumno hasta" value={pausa} onChange={(e) => setPausa(e.target.value as Pausa)}>
          <option value="14">Dentro de 2 semanas</option>
          <option value="30">Dentro de 1 mes</option>
          <option value="90">Dentro de 3 meses</option>
          <option value="FECHA">Otra fecha…</option>
          <option value="0">Seguir avisando (solo apuntar la nota)</option>
        </Seleccion>
        {pausa === 'FECHA' && <Entrada etiqueta="Fecha" type="date" min={hoy} max={sumarDias(hoy, MAX_DIAS_PAUSA)} value={fecha} onChange={(e) => setFecha(e.target.value)} />}
        <p className="text-sm text-ink-muted">Si vuelve a clase antes, sale de la lista solo. Pasada la fecha, si sigue sin venir, vuelve a aparecer.</p>
        <div className="flex flex-col-reverse sm:flex-row gap-2">
          <Boton variante="secundario" className="sm:flex-1" onClick={onCerrar}>Volver</Boton>
          <Boton className="sm:flex-1" disabled={!!error} cargando={enviando} onClick={() => void guardar()}>Guardar</Boton>
        </div>
      </div>
    </Hoja>
  );
}
