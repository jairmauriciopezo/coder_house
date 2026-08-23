// Servidor de desarrollo para probar el proyecto en la máquina.
//
//   node scripts/servidor.js
//
// Sirve index.html y atiende /api/analizar con la misma función que corre en
// Vercel. NO se usa en producción: allá Vercel publica la función por su cuenta.
//
// La clave se lee del .env, que carga la propia función.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

import handler from "../api/analizar.js";

const RAIZ = new URL("..", import.meta.url);
const PUERTO = Number(process.env.PORT) || 3000;

// Cuerpos grandes: una captura en base64 puede pesar varios megas.
const MAXIMO_CUERPO = 8 * 1024 * 1024;

const servidor = createServer(async (pedido, respuesta) => {
  const direccion = new URL(pedido.url, `http://localhost:${PUERTO}`);

  if (direccion.pathname === "/api/analizar") {
    return atenderApi(pedido, respuesta);
  }

  return servirPagina(respuesta);
});

async function atenderApi(pedido, respuesta) {
  let cuerpo;

  try {
    cuerpo = JSON.parse(await leerCuerpo(pedido));
  } catch {
    cuerpo = undefined;
  }

  // Imita lo poco que la función usa de la respuesta de Vercel.
  const salida = {
    status(codigo) {
      respuesta.statusCode = codigo;
      return this;
    },
    json(objeto) {
      respuesta.setHeader("Content-Type", "application/json; charset=utf-8");
      respuesta.end(JSON.stringify(objeto));
      return this;
    },
  };

  await handler({ method: pedido.method, body: cuerpo }, salida);
}

function leerCuerpo(pedido) {
  return new Promise((listo, fallar) => {
    const trozos = [];
    let tamano = 0;

    pedido.on("data", (trozo) => {
      tamano += trozo.length;
      if (tamano > MAXIMO_CUERPO) {
        fallar(new Error("cuerpo demasiado grande"));
        pedido.destroy();
        return;
      }
      trozos.push(trozo);
    });

    pedido.on("end", () => listo(Buffer.concat(trozos).toString() || "{}"));
    pedido.on("error", fallar);
  });
}

async function servirPagina(respuesta) {
  try {
    const html = await readFile(new URL("index.html", RAIZ));
    respuesta.setHeader("Content-Type", "text/html; charset=utf-8");
    respuesta.end(html);
  } catch {
    respuesta.statusCode = 404;
    respuesta.end("No encontrado");
  }
}

servidor.listen(PUERTO, () => {
  console.log(`Abrí http://localhost:${PUERTO}`);
});
