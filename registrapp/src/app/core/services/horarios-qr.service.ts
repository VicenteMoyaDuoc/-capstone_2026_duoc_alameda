import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { AuthService } from './auth.service';
import { ErrorApp, aErrorApp } from '../errores/catalogo-errores';
import type { HorarioQr, PantallaQr } from '../models/models';

export interface DatosHorario {
  nombre: string;
  dias: number[];
  /** "HH:MM" */
  hora_inicio: string;
  duracion_min: number;
  tolerancia_min: number;
  sede_id: string | null;
  activo: boolean;
}

/** Respuesta de la función pantalla-qr. */
export type EstadoPantalla =
  | {
      activo: true;
      institucion: string;
      pantalla: string;
      servidor_ahora: number;
      horario: { nombre: string; inicio: string; fin: string; tolerancia_min: number };
      token: string;
      token_expira_en: number;
    }
  | {
      activo: false;
      institucion: string;
      pantalla: string;
      servidor_ahora: number;
      proximo: { nombre: string; inicio: string } | null;
    };

/** El enlace de la pantalla ya no sirve (pantalla desactivada, borrada o enlace mal copiado). */
export class PantallaInvalidaError extends Error {}

export const DIAS_SEMANA = [
  { valor: 1, corto: 'L', largo: 'lunes' },
  { valor: 2, corto: 'M', largo: 'martes' },
  { valor: 3, corto: 'X', largo: 'miércoles' },
  { valor: 4, corto: 'J', largo: 'jueves' },
  { valor: 5, corto: 'V', largo: 'viernes' },
  { valor: 6, corto: 'S', largo: 'sábado' },
  { valor: 7, corto: 'D', largo: 'domingo' }
];

/** Enlace que se abre en la pantalla de la entrada. La clave va en el fragmento (#), que no viaja al servidor. */
export function enlacePantalla(clave: string): string {
  return `${location.origin}/pantalla#k=${clave}`;
}

/** QR automático por horario (solo empresas): horarios, pantallas fijas y el estado que muestra cada pantalla. */
@Injectable({ providedIn: 'root' })
export class HorariosQrService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  // ───── Horarios ─────

  async listarHorarios(): Promise<HorarioQr[]> {
    const { data, error } = await this.supabase.from('horarios_qr').select('*').order('hora_inicio');
    if (error) throw aErrorApp(error);
    return (data ?? []) as HorarioQr[];
  }

  async crearHorario(datos: DatosHorario): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (!institucionId) throw new ErrorApp('AUTH_SESION_EXPIRADA');
    const { error } = await this.supabase.from('horarios_qr').insert({ ...this.limpiar(datos), institucion_id: institucionId });
    if (error) throw aErrorApp(error);
  }

  async actualizarHorario(id: string, datos: DatosHorario): Promise<void> {
    const { error } = await this.supabase.from('horarios_qr').update(this.limpiar(datos)).eq('id', id);
    if (error) throw aErrorApp(error);
  }

  async cambiarHorarioActivo(id: string, activo: boolean): Promise<void> {
    const { error } = await this.supabase.from('horarios_qr').update({ activo }).eq('id', id);
    if (error) throw aErrorApp(error);
  }

  async eliminarHorario(id: string): Promise<void> {
    const { error } = await this.supabase.from('horarios_qr').delete().eq('id', id);
    if (error) throw aErrorApp(error);
  }

  // ───── Pantallas ─────

  async listarPantallas(): Promise<PantallaQr[]> {
    const { data, error } = await this.supabase
      .from('pantallas_qr')
      .select('id, institucion_id, nombre, activa, creada_por, ultimo_uso, created_at')
      .order('created_at');
    if (error) throw aErrorApp(error);
    return (data ?? []) as PantallaQr[];
  }

  /** Crea la pantalla y devuelve su enlace. La clave se muestra una sola vez: en la base queda solo su hash. */
  async crearPantalla(nombre: string): Promise<string> {
    const { data, error } = await this.supabase.rpc('crear_pantalla_qr', { p_nombre: nombre.trim() });
    if (error) {
      if (/^RM\d{3}$/.test(error.code ?? '')) throw new Error(error.message);
      throw aErrorApp(error);
    }
    return enlacePantalla((data as { clave: string }).clave);
  }

  async cambiarPantallaActiva(id: string, activa: boolean): Promise<void> {
    const { error } = await this.supabase.from('pantallas_qr').update({ activa }).eq('id', id);
    if (error) throw aErrorApp(error);
  }

  async eliminarPantalla(id: string): Promise<void> {
    const { error } = await this.supabase.from('pantallas_qr').delete().eq('id', id);
    if (error) throw aErrorApp(error);
  }

  /** Lo que debe mostrar la pantalla ahora (la llama la propia pantalla, sin iniciar sesión). */
  async estadoPantalla(clave: string): Promise<EstadoPantalla> {
    const { data, error } = await this.supabase.functions.invoke<{ ok: boolean; code?: string; message?: string; data?: EstadoPantalla }>(
      'pantalla-qr',
      { body: { clave } }
    );
    if (error) {
      const cuerpo = await this.leerCuerpo(error);
      if (cuerpo?.code === 'pantalla_invalida' || cuerpo?.code === 'solo_empresas') throw new PantallaInvalidaError(cuerpo.message);
      throw new ErrorApp('SERVICIO_NO_DISPONIBLE');
    }
    if (!data?.ok || !data.data) {
      if (data?.code === 'pantalla_invalida' || data?.code === 'solo_empresas') throw new PantallaInvalidaError(data.message);
      throw new ErrorApp('SERVICIO_NO_DISPONIBLE');
    }
    return data.data;
  }

  private async leerCuerpo(error: unknown): Promise<{ code?: string; message?: string } | null> {
    if (error && typeof error === 'object' && 'context' in error) {
      try {
        return await (error as { context: Response }).context.json();
      } catch {
        return null;
      }
    }
    return null;
  }

  private limpiar(datos: DatosHorario): DatosHorario {
    return {
      ...datos,
      nombre: datos.nombre.trim(),
      dias: [...new Set(datos.dias)].sort((a, b) => a - b),
      hora_inicio: datos.hora_inicio.slice(0, 5)
    };
  }
}
