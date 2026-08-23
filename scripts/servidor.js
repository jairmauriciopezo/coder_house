// Servidor de desarrollo para probar el proyecto en la máquina.
//
//   node scripts/servidor.js
//
// Sirve el landing, el detector y sus imágenes, y atiende /api/analizar con la
// misma función que corre en Vercel. NO se usa en producción: allá Vercel publica
// los archivos y la función por su cuenta.
//
// La clave se lee del .env, que carga la propia función.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

import handler from "../api/analizar.js";

const RAIZ = new URL("..", import.meta.url);
const PUERTO = Number(process.env.PORT) || 3000;

// Cuerpos grandes: una captura en base64 puede pesar varios megas.
const MAXIMO_CUERPO = 8 * 1024 * 1024;

// Tipos que sirve el sitio. Cualquier otra extensión se rechaza.
const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

const servidor = createServer(async (pedido, respuesta) => {
  const direccion = new URL(pedido.url, `http://localhost:${PUERTO}`);

  if (direccion.pathname === "/api/analizar") {
    return atenderApi(pedido, respuesta);
  }

  return servirArchivo(direccion.pathname, respuesta);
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

async function servirArchivo(ruta, respuesta) {
  // La raíz es el landing. Vercel además resuelve /detector como detector.html,
  // así que acá hacemos lo mismo para que las direcciones se comporten igual.
  let relativa = ruta === "/" ? "index.html" : ruta.replace(/^\/+/, "");
  if (!relativa.includes(".")) relativa += ".html";

  const destino = new URL(relativa, RAIZ);

  // Nadie puede salirse de la carpeta del proyecto con "..".
  if (!destino.href.startsWith(RAIZ.href)) {
    respuesta.statusCode = 403;
    respuesta.end("Prohibido");
    return;
  }

  const punto = relativa.lastIndexOf(".");
  const tipo = TIPOS[relativa.slice(punto).toLowerCase()];

  if (!tipo) {
    respuesta.statusCode = 404;
    respuesta.end("No encontrado");
    return;
  }

  try {
    const contenido = await readFile(destino);
    respuesta.setHeader("Content-Type", tipo);
    respuesta.end(contenido);
  } catch {
    respuesta.statusCode = 404;
    respuesta.end("No encontrado");
  }
}

servidor.listen(PUERTO, () => {
  console.log(`Abrí http://localhost:${PUERTO}`);
});
