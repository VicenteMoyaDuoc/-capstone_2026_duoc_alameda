import * as XLSX from 'xlsx';

/** Máximo de filas que se aceptan de un archivo (un horario grande son unos cientos). */
export const MAX_FILAS_ARCHIVO = 5000;

/**
 * Lee la primera hoja de un archivo .xlsx, .xls o .csv como filas con el encabezado como clave.
 * Los CSV se leen como UTF-8 y, si no lo son (el "CSV" de Excel en español suele venir en Windows-1252),
 * como Windows-1252, para que las tildes y la ñ no se rompan. Acepta coma o punto y coma.
 */
export async function leerFilasDeArchivo(archivo: File): Promise<Record<string, unknown>[]> {
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const esTexto = /\.(csv|txt)$/i.test(archivo.name);

  let libro: XLSX.WorkBook;
  if (esTexto) {
    let texto: string;
    try {
      texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      texto = new TextDecoder('windows-1252').decode(bytes);
    }
    libro = XLSX.read(texto.replace(/^\uFEFF/, ''), { type: 'string' });
  } else {
    libro = XLSX.read(bytes, { type: 'array' });
  }

  const hoja = libro.Sheets[libro.SheetNames[0]];
  if (!hoja) return [];
  const filas = XLSX.utils.sheet_to_json<Record<string, unknown>>(hoja, { defval: '' });
  if (filas.length > MAX_FILAS_ARCHIVO) throw new Error(`El archivo tiene más de ${MAX_FILAS_ARCHIVO} filas.`);
  return filas;
}
