// pantalla-qr — QR automático por horario (solo empresas).
//
// La usa la «Pantalla QR» fija de la entrada (tablet o TV), sin iniciar sesión: se identifica con la
// clave secreta de su enlace (en la base solo está su hash). En cada llamada:
//   · si hay un horario en curso, se asegura de que exista la jornada de cada departamento activo
//     (una sola vez por día) y entrega un QR de horario (v2) que dura qr_ttl_seg segundos;
//   · si no, informa cuándo empieza el próximo horario.
// Como no lleva el JWT de un usuario, se publica con verify_jwt = false (ver supabase/config.toml).

import { z } from 'npm:zod@3';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { manejarPreflight } from '../_shared/cors.ts';
import { jsonRespuesta, errorRespuesta } from '../_shared/respuesta.ts';
import { clienteAdmin, registrarAuditoria } from '../_shared/supabase-admin.ts';
import { firmarToken, generarJti, type PayloadHorario } from '../_shared/qr.ts';
import { geoParaHorario, type ConfigGeoInstitucion, type SedeConfig } from '../_shared/geo.ts';
import { horarioActivo, proximoInicio, ZONA_HORARIA, type HorarioQr, type VentanaActiva } from '../_shared/horario.ts';

const esquemaEntrada = z.object({ clave: z.string().regex(/^[0-9a-f]{48}$/) });

async function sha256Hex(texto: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

interface Pantalla {
  id: string;
  institucion_id: string;
  nombre: string;
  activa: boolean;
  creada_por: string;
}

interface SedeFila extends SedeConfig {
  id: string;
}

/** Crea (una vez por día) la jornada de cada departamento activo para el horario en curso. */
async function asegurarJornadas(
  admin: SupabaseClient,
  pantalla: Pantalla,
  institucion: Record<string, unknown>,
  ventana: VentanaActiva
): Promise<{ creadas: number; omitidas: number }> {
  const [{ data: grupos }, { data: existentes }, { data: sedes }] = await Promise.all([
    admin.from('grupos').select('id').eq('institucion_id', pantalla.institucion_id).eq('activo', true),
    admin.from('sesiones_asistencia').select('grupo_id').eq('horario_id', ventana.horario.id).eq('ocurrencia', ventana.ocurrencia),
    admin.from('sedes').select('id, nombre, lat, lng, radio_m').eq('institucion_id', pantalla.institucion_id).eq('activa', true).order('created_at')
  ]);

  const yaAbiertas = new Set((existentes ?? []).map((s) => s['grupo_id'] as string));
  const faltantes = (grupos ?? []).map((g) => g['id'] as string).filter((id) => !yaAbiertas.has(id));
  if (faltantes.length === 0) return { creadas: 0, omitidas: 0 };

  const ahoraIso = new Date().toISOString();
  // Libera las jornadas vencidas que quedaron sin cerrar (solo puede haber una abierta por departamento).
  await admin
    .from('sesiones_asistencia')
    .update({ cerrada_en: ahoraIso })
    .in('grupo_id', faltantes)
    .is('asignatura_id', null)
    .is('cerrada_en', null)
    .lt('expira_en', ahoraIso);

  const listaSedes = (sedes ?? []) as SedeFila[];
  const config: ConfigGeoInstitucion = {
    geo_modo: (institucion['geo_modo'] as ConfigGeoInstitucion['geo_modo']) ?? 'off',
    radio_exacto_m: (institucion['radio_exacto_m'] as number) ?? 40,
    sedes: listaSedes
  };
  const sedeDelHorario = listaSedes.find((s) => s.id === ventana.horario.sede_id) ?? null;
  const geo = geoParaHorario(config, sedeDelHorario);

  let creadas = 0;
  let omitidas = 0;
  for (const grupoId of faltantes) {
    const { error } = await admin.from('sesiones_asistencia').insert({
      institucion_id: pantalla.institucion_id,
      grupo_id: grupoId,
      asignatura_id: null,
      creada_por: pantalla.creada_por,
      inicio: ventana.inicio.toISOString(),
      expira_en: ventana.fin.toISOString(),
      tolerancia_min: ventana.horario.tolerancia_min,
      qr_ttl_seg: institucion['qr_ttl_seg'],
      horario_id: ventana.horario.id,
      ocurrencia: ventana.ocurrencia,
      ...geo
    });
    // Error típico: otra pantalla la creó al mismo tiempo, o el departamento ya tiene una clase abierta por su jefe.
    if (error) omitidas++;
    else creadas++;
  }

  if (creadas > 0) {
    await registrarAuditoria(admin, 'jornada_horario_abierta', pantalla.institucion_id, pantalla.creada_por, {
      pantalla_id: pantalla.id,
      horario_id: ventana.horario.id,
      ocurrencia: ventana.ocurrencia,
      creadas,
      omitidas
    });
  }
  return { creadas, omitidas };
}

Deno.serve(async (req) => {
  const preflight = manejarPreflight(req);
  if (preflight) return preflight;

  const origin = req.headers.get('origin');

  if (req.method !== 'POST') {
    return errorRespuesta(405, 'metodo_no_permitido', 'Método no permitido.', origin);
  }

  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    cuerpo = null;
  }
  const parseo = esquemaEntrada.safeParse(cuerpo);
  if (!parseo.success) {
    return errorRespuesta(400, 'pantalla_invalida', 'Este enlace de pantalla no es válido.', origin);
  }

  const admin = clienteAdmin();
  const { data: pantalla } = await admin
    .from('pantallas_qr')
    .select('id, institucion_id, nombre, activa, creada_por')
    .eq('clave_hash', await sha256Hex(parseo.data.clave))
    .maybeSingle();

  if (!pantalla || !pantalla['activa']) {
    return errorRespuesta(404, 'pantalla_invalida', 'Esta pantalla no está activa. Pide al administrador un enlace nuevo.', origin);
  }

  const { data: institucion } = await admin
    .from('instituciones')
    .select('nombre, tipo, qr_ttl_seg, geo_modo, radio_exacto_m')
    .eq('id', pantalla['institucion_id'])
    .single();

  if (!institucion || institucion['tipo'] !== 'corporativa') {
    return errorRespuesta(403, 'solo_empresas', 'El QR automático por horario es solo para empresas.', origin);
  }

  await admin.from('pantallas_qr').update({ ultimo_uso: new Date().toISOString() }).eq('id', pantalla['id']);

  const { data: horarios } = await admin
    .from('horarios_qr')
    .select('id, nombre, dias, hora_inicio, duracion_min, tolerancia_min, sede_id, activo')
    .eq('institucion_id', pantalla['institucion_id'])
    .eq('activo', true);

  const lista = (horarios ?? []) as HorarioQr[];
  const ahora = new Date();
  const ventana = horarioActivo(lista, ahora, ZONA_HORARIA);
  const base = { institucion: institucion['nombre'], pantalla: pantalla['nombre'], servidor_ahora: Date.now() };

  if (!ventana) {
    const proximo = proximoInicio(lista, ahora, ZONA_HORARIA);
    return jsonRespuesta(
      200,
      {
        ok: true,
        data: {
          ...base,
          activo: false,
          proximo: proximo ? { nombre: proximo.horario.nombre, inicio: proximo.inicio.toISOString() } : null
        }
      },
      origin
    );
  }

  await asegurarJornadas(admin, pantalla as Pantalla, institucion, ventana);

  const ttl = (institucion['qr_ttl_seg'] as number) ?? 60;
  const iat = Math.floor(Date.now() / 1000);
  // El QR nunca dura más allá del fin de la jornada.
  const exp = Math.min(iat + ttl, Math.floor(ventana.fin.getTime() / 1000));
  const payload: PayloadHorario = { v: 2, hid: ventana.horario.id, occ: ventana.ocurrencia, iat, exp, jti: generarJti() };
  const token = await firmarToken(payload, Deno.env.get('QR_SIGNING_SECRET')!);

  return jsonRespuesta(
    200,
    {
      ok: true,
      data: {
        ...base,
        activo: true,
        horario: {
          nombre: ventana.horario.nombre,
          inicio: ventana.inicio.toISOString(),
          fin: ventana.fin.toISOString(),
          tolerancia_min: ventana.horario.tolerancia_min
        },
        token,
        token_expira_en: exp * 1000
      }
    },
    origin
  );
});
