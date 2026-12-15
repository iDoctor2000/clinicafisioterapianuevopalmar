import { Navigate, Route } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { Permiso } from '@/domain/types';
import { Calendario } from './Calendario';
import { DetalleClase } from './DetalleClase';
import { Clientes, NuevoCliente } from './Clientes';
import { FichaCliente } from './FichaCliente';
import { Horarios } from './Horarios';
import { Avisos } from './Avisos';
import { Tarifas } from './Tarifas';
import { Estadisticas } from './Estadisticas';
import { Trofeos } from './Trofeos';
import { ResumenCobros } from './ResumenCobros';
import { Equipo } from './Equipo';
import { Ajustes } from './Ajustes';
import { Mas } from './Mas';
import { Hoy } from './Hoy';
import { Seguimiento } from './Seguimiento';
import { Buzon } from './Buzon';
import { useTrabajador } from './useTrabajador';

/** Redirige al calendario si el trabajador no tiene el permiso necesario. */
function Requiere({ permiso, admin, finanzas, buzon, children }: { permiso?: Permiso; admin?: boolean; finanzas?: boolean; buzon?: boolean; children: ReactNode }) {
  const { puede, esAdmin, veFinanzas, atiendeBuzon } = useTrabajador();
  if (buzon && !atiendeBuzon) return <Navigate to="/" replace />;
  if (admin && !esAdmin) return <Navigate to="/" replace />;
  if (finanzas && !veFinanzas) return <Navigate to="/" replace />;
  if (permiso && !puede(permiso)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export const rutasTrabajador = (
  <>
    <Route index element={<Calendario />} />
    <Route path="hoy" element={<Hoy />} />
    <Route path="clase/:id" element={<DetalleClase />} />
    <Route path="clientes" element={<Requiere permiso="CLIENTES_VER"><Clientes /></Requiere>} />
    <Route path="clientes/nuevo" element={<Requiere permiso="CLIENTES_EDITAR"><NuevoCliente /></Requiere>} />
    <Route path="clientes/:id" element={<Requiere permiso="CLIENTES_VER"><FichaCliente /></Requiere>} />
    <Route path="horarios" element={<Horarios />} />
    <Route path="avisos" element={<Requiere permiso="AVISOS_ENVIAR"><Avisos /></Requiere>} />
    <Route path="tarifas" element={<Requiere permiso="TARIFAS_GESTIONAR"><Tarifas /></Requiere>} />
    <Route path="estadisticas" element={<Requiere permiso="ESTADISTICAS_VER"><Estadisticas /></Requiere>} />
    <Route path="trofeos" element={<Requiere permiso="ESTADISTICAS_VER"><Trofeos /></Requiere>} />
    <Route path="seguimiento" element={<Requiere permiso="CLIENTES_VER"><Seguimiento /></Requiere>} />
    <Route path="buzon" element={<Requiere buzon><Buzon /></Requiere>} />
    <Route path="cobros" element={<Requiere finanzas><ResumenCobros /></Requiere>} />
    <Route path="equipo" element={<Requiere admin><Equipo /></Requiere>} />
    <Route path="ajustes" element={<Requiere admin><Ajustes /></Requiere>} />
    <Route path="mas" element={<Mas />} />
  </>
);
