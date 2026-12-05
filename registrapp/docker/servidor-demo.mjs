// Servidor de la demostración: comparte los datos ficticios entre todos los dispositivos de la red
// (el computador que muestra el QR y los celulares que lo escanean). No tiene base de datos: guarda en
// memoria la lista de cambios, y al reiniciar el contenedor la demostración vuelve a empezar.
import { createServer } from 'node:http';

const PUERTO = 3000;
const LAN_IP = (process.env.LAN_IP ?? '').trim();
const URL_LAN = /^\d{1,3}(\.\d{1,3}){3}$/.test(LAN_IP) ? `https://${LAN_IP}:${process.env.PUERTO_HTTPS ?? '8443'}` : null;
const TIPOS = ['educativa', 'corporativa'];
const MAXIMO_CUERPO = 5 * 1024 * 1024;
const MAXIMO_ENTRADAS = 20_000;

let arranque = Date.now().toString(36);
let registros = { educativa: [], corporativa: [] };

function responder(res, estado, cuerpo) {
  res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(cuerpo));
}

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    let datos = '';
    req.setEncoding('utf8');
    req.on('data', (parte) => {
      datos += parte;
      if (datos.length > MAXIMO_CUERPO) {
        rechazar(new Error('demasiado grande'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolver(JSON.parse(datos || '{}'));
      } catch (error) {
        rechazar(error);
      }
    });
    req.on('error', rechazar);
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');

  if (req.method === 'GET' && url.pathname === '/demo-api/info') {
    return responder(res, 200, { ok: true, arranque, lan: URL_LAN });
  }

  if (req.method === 'GET' && url.pathname === '/demo-api/cambios') {
    const tipo = url.searchParams.get('tipo');
    const desde = Number(url.searchParams.get('desde') ?? 0);
    if (!TIPOS.includes(tipo) || !Number.isInteger(desde) || desde < 0) return responder(res, 400, { ok: false });
    return responder(res, 200, { ok: true, arranque, hasta: registros[tipo].length, entradas: registros[tipo].slice(desde) });
  }

  if (req.method === 'POST' && url.pathname === '/demo-api/cambios') {
    try {
      const { tipo, origen, cambios } = await leerCuerpo(req);
      if (!TIPOS.includes(tipo) || typeof origen !== 'string' || !Array.isArray(cambios) || registros[tipo].length >= MAXIMO_ENTRADAS) {
        return responder(res, 400, { ok: false });
      }
      registros[tipo].push({ origen, cambios });
      return responder(res, 200, { ok: true, arranque, hasta: registros[tipo].length });
    } catch {
      return responder(res, 400, { ok: false });
    }
  }

  if (req.method === 'POST' && url.pathname === '/demo-api/reiniciar') {
    arranque = Date.now().toString(36);
    registros = { educativa: [], corporativa: [] };
    return responder(res, 200, { ok: true, arranque });
  }

  return responder(res, 404, { ok: false });
}).listen(PUERTO, () => console.log(`Servidor de la demostración en el puerto ${PUERTO}${URL_LAN ? ` · celulares: ${URL_LAN}` : ''}`));
