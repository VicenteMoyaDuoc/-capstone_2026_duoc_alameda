// Fase 3.1 — Token del QR: v1.<payload_base64url>.<firma_base64url>
// Firmado con HMAC-SHA256 (Web Crypto) y verificado con crypto.subtle.verify
// (comparación de tiempo constante), nunca con ===.

/** QR de una clase concreta (lo muestra el profesor o jefe de área). */
export interface PayloadToken {
  v: 1;
  sid: string;
  iat: number;
  exp: number;
  jti: string;
}

/**
 * QR de un horario automático (pantalla fija de una empresa): no apunta a una clase sino al horario
 * y al día; el servidor busca la jornada del departamento de quien escanea.
 */
export interface PayloadHorario {
  v: 2;
  hid: string;
  /** Día de la jornada, AAAA-MM-DD (hora de Chile). */
  occ: string;
  iat: number;
  exp: number;
  jti: string;
}

export type PayloadQr = PayloadToken | PayloadHorario;

export type ResultadoVerificacion =
  | { ok: true; payload: PayloadToken }
  | { ok: false; code: 'QR_INVALIDO' | 'QR_EXPIRADO' };

export type ResultadoVerificacionQr =
  | { ok: true; payload: PayloadQr }
  | { ok: false; code: 'QR_INVALIDO' | 'QR_EXPIRADO' };

const GRACIA_SEG = 5;

function base64UrlCodificar(bytes: Uint8Array): string {
  let binario = '';
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecodificar(texto: string): Uint8Array {
  const normalizado = texto.replace(/-/g, '+').replace(/_/g, '/');
  const relleno = normalizado.padEnd(normalizado.length + ((4 - (normalizado.length % 4)) % 4), '=');
  const binario = atob(relleno);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

function comoBufferSource(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer as ArrayBuffer;
}

function textoABytes(texto: string): ArrayBuffer {
  return new TextEncoder().encode(texto).buffer as ArrayBuffer;
}

async function importarClave(secreto: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', textoABytes(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify'
  ]);
}

export function generarJti(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return base64UrlCodificar(bytes);
}

export async function firmarToken(payload: PayloadQr, secreto: string): Promise<string> {
  const payloadB64 = base64UrlCodificar(new Uint8Array(textoABytes(JSON.stringify(payload))));
  const clave = await importarClave(secreto);
  const firma = await crypto.subtle.sign('HMAC', clave, textoABytes(payloadB64));
  const firmaB64 = base64UrlCodificar(new Uint8Array(firma));
  return `v${payload.v}.${payloadB64}.${firmaB64}`;
}

const esTexto = (x: unknown): x is string => typeof x === 'string';
const esNumero = (x: unknown): x is number => typeof x === 'number';

function payloadValido(version: string, p: Record<string, unknown>): boolean {
  const comunes = esNumero(p['iat']) && esNumero(p['exp']) && esTexto(p['jti']);
  if (version === 'v1') return p['v'] === 1 && esTexto(p['sid']) && comunes;
  if (version === 'v2') return p['v'] === 2 && esTexto(p['hid']) && esTexto(p['occ']) && /^\d{4}-\d{2}-\d{2}$/.test(p['occ'] as string) && comunes;
  return false;
}

/** Verifica cualquier QR (de clase v1 o de horario v2). */
export async function verificarTokenQr(token: string, secreto: string): Promise<ResultadoVerificacionQr> {
  const partes = token.split('.');
  if (partes.length !== 3 || (partes[0] !== 'v1' && partes[0] !== 'v2')) {
    return { ok: false, code: 'QR_INVALIDO' };
  }

  const [version, payloadB64, firmaB64] = partes;

  let payload: Record<string, unknown>;
  try {
    const json = new TextDecoder().decode(base64UrlDecodificar(payloadB64));
    payload = JSON.parse(json);
  } catch {
    return { ok: false, code: 'QR_INVALIDO' };
  }

  if (!payload || typeof payload !== 'object' || !payloadValido(version, payload)) {
    return { ok: false, code: 'QR_INVALIDO' };
  }

  let firmaValida: boolean;
  try {
    const clave = await importarClave(secreto);
    firmaValida = await crypto.subtle.verify(
      'HMAC',
      clave,
      comoBufferSource(base64UrlDecodificar(firmaB64)),
      textoABytes(payloadB64)
    );
  } catch {
    return { ok: false, code: 'QR_INVALIDO' };
  }

  if (!firmaValida) {
    return { ok: false, code: 'QR_INVALIDO' };
  }

  const ahoraSeg = Date.now() / 1000;
  if (ahoraSeg > (payload['exp'] as number) + GRACIA_SEG) {
    return { ok: false, code: 'QR_EXPIRADO' };
  }

  return { ok: true, payload: payload as unknown as PayloadQr };
}

/** Verifica solo QR de clase (v1). */
export async function verificarToken(token: string, secreto: string): Promise<ResultadoVerificacion> {
  if (!token.startsWith('v1.')) return { ok: false, code: 'QR_INVALIDO' };
  const resultado = await verificarTokenQr(token, secreto);
  if (!resultado.ok) return resultado;
  return { ok: true, payload: resultado.payload as PayloadToken };
}
