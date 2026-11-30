import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { AuthService } from './auth.service';
import { ErrorApp, aErrorApp } from '../errores/catalogo-errores';
import type { Sede } from '../models/models';

export interface DatosSede {
  nombre: string;
  direccion: string | null;
  lat: number;
  lng: number;
  radio_m: number;
}

export interface ResultadoBusqueda {
  lat: number;
  lng: number;
  /** Dirección completa tal como la entrega el buscador. */
  descripcion: string;
}

/** Duoc UC, sede Alameda: atajo para colegios del proyecto. */
export const SEDE_DUOC_ALAMEDA: DatosSede = {
  nombre: 'Duoc UC · Sede Alameda',
  direccion: 'Av. España 8, Santiago',
  lat: -33.4489437,
  lng: -70.6700844,
  radio_m: 300
};

/** Sedes de la institución del administrador: varias por institución, con nombre, dirección y radio. */
@Injectable({ providedIn: 'root' })
export class SedesService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  async listar(): Promise<Sede[]> {
    const { data, error } = await this.supabase.from('sedes').select('*').order('created_at');
    if (error) throw aErrorApp(error);
    return (data ?? []) as Sede[];
  }

  async crear(datos: DatosSede): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (!institucionId) throw new ErrorApp('AUTH_SESION_EXPIRADA');
    const { error } = await this.supabase.from('sedes').insert({ ...this.limpiar(datos), institucion_id: institucionId });
    if (error) throw aErrorApp(error);
  }

  async actualizar(id: string, datos: DatosSede): Promise<void> {
    const { error } = await this.supabase.from('sedes').update(this.limpiar(datos)).eq('id', id);
    if (error) throw aErrorApp(error);
  }

  async cambiarActiva(id: string, activa: boolean): Promise<void> {
    const { error } = await this.supabase.from('sedes').update({ activa }).eq('id', id);
    if (error) throw aErrorApp(error);
  }

  async eliminar(id: string): Promise<void> {
    const { error } = await this.supabase.from('sedes').delete().eq('id', id);
    if (error) throw aErrorApp(error);
  }

  /**
   * Busca una dirección con el buscador de OpenStreetMap (Nominatim): primero en Chile y, si no hay
   * resultados, en todo el mundo. Devuelve hasta 5 coincidencias.
   */
  async buscarDireccion(texto: string): Promise<ResultadoBusqueda[]> {
    const consulta = texto.trim();
    if (consulta.length < 4) return [];
    const enChile = await this.consultarNominatim(consulta, 'cl');
    return enChile.length > 0 ? enChile : this.consultarNominatim(consulta, null);
  }

  private async consultarNominatim(texto: string, pais: string | null): Promise<ResultadoBusqueda[]> {
    const parametros = new URLSearchParams({ format: 'jsonv2', limit: '5', 'accept-language': 'es', q: texto });
    if (pais) parametros.set('countrycodes', pais);
    let respuesta: Response;
    try {
      respuesta = await fetch(`https://nominatim.openstreetmap.org/search?${parametros.toString()}`);
    } catch {
      throw new ErrorApp('RED_SIN_CONEXION');
    }
    if (!respuesta.ok) throw new ErrorApp('SERVICIO_NO_DISPONIBLE');
    const filas = (await respuesta.json()) as { lat: string; lon: string; display_name: string }[];
    return filas.map((f) => ({ lat: Number(Number(f.lat).toFixed(7)), lng: Number(Number(f.lon).toFixed(7)), descripcion: f.display_name }));
  }

  private limpiar(datos: DatosSede): DatosSede {
    return {
      nombre: datos.nombre.trim(),
      direccion: datos.direccion?.trim() || null,
      lat: Number(datos.lat.toFixed(7)),
      lng: Number(datos.lng.toFixed(7)),
      radio_m: Math.round(datos.radio_m)
    };
  }
}
