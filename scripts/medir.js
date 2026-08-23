// Mide la precisión del detector contra el set etiquetado de data/casos.json (US-08).
//
// Uso:
//   node --env-file=.env scripts/medir.js
//   node --env-file=.env scripts/medir.js --repeticiones 3
//   node --env-file=.env scripts/medir.js --caso pe-bcp-smishing-bloqueo
//
// Con --repeticiones, cada caso se corre varias veces y se marcan los que cambian
// de veredicto entre corridas. Sirve para detectar casos inestables, que son los que
// después fallan en la demostración.

import { readFileSync } from "node:fs";
import handler from "../api/analizar.js";

const RAIZ = new URL("..", import.meta.url);

// Umbral de entrega de US-08: 18 aciertos sobre 20, con 1 falso positivo como máximo.
// Con un set más chico se aplica la misma proporción.
const PROPORCION_MINIMA = 18 / 20;
const FALSOS_POSITIVOS_POR_CADA_20 = 1;

// ── Argumentos ───────────────────────────────────────────────────────────────

// Pausa entre casos. El plan gratuito del proveedor limita los tokens por minuto,
// y una tanda de 18 casos seguidos lo agota a mitad de camino. Sin esta pausa la
// medición queda incompleta, que es peor que tardar unos minutos.
const PAUSA_ENTRE_CASOS_MS = 9000;

function leerArgumentos(argv) {
  const opciones = { repeticiones: 1, caso: null, pausa: PAUSA_ENTRE_CASOS_MS };

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--repeticiones") opciones.repeticiones = Math.max(1, Number(argv[++i]) || 1);
    else if (argv[i] === "--caso") opciones.caso = argv[++i];
    else if (argv[i] === "--pausa") opciones.pausa = Math.max(0, Number(argv[++i]) * 1000 || 0);
  }

  return opciones;
}

// ── Llamada al análisis ──────────────────────────────────────────────────────

// Imita la respuesta de Vercel para poder usar la función sin levantar un servidor.
function respuestaFalsa() {
  return {
    codigo: null,
    cuerpo: null,
    status(codigo) { this.codigo = codigo; return this; },
    json(objeto) { this.cuerpo = objeto; return this; },
  };
}

// Errores que NO son una falla del detector, sino su forma de decir "no puedo
// analizar esto". Para la medición equivalen a un veredicto "indeterminado":
// el producto le responde a la persona que no puede opinar, que es justo lo que
// pide US-06. La diferencia es que lo resuelve en la validación, sin gastar una
// llamada a la API.
const ERRORES_EQUIVALEN_A_INDETERMINADO = ["TEXTO_INSUFICIENTE", "ENTRADA_VACIA"];

// Errores pasajeros de la API. No dicen nada sobre la precisión del detector,
// así que se reintentan antes de darlos por perdidos.
const ERRORES_PASAJEROS = ["TIEMPO_AGOTADO", "SERVICIO_SATURADO", "FALLO_MODELO"];

async function analizarCaso(caso) {
  const respuesta = respuestaFalsa();

  await handler(
    {
      method: "POST",
      body: {
        texto: caso.texto,
        remitente: caso.remitente ?? undefined,
        canal: caso.canal ?? undefined,
      },
    },
    respuesta
  );

  const cuerpo = respuesta.cuerpo;

  if (cuerpo?.error && ERRORES_EQUIVALEN_A_INDETERMINADO.includes(cuerpo.error.codigo)) {
    return {
      nivel: "indeterminado",
      meta: { modelo: "validación" },
      porValidacion: cuerpo.error.codigo,
    };
  }

  return cuerpo;
}

// ── Clasificación ────────────────────────────────────────────────────────────
//
// Falso positivo: un mensaje legítimo marcado en rojo. Es el error más costoso del
// producto: hace que la persona desconfíe de la herramienta y deje de usarla.
//
// Falso negativo: un mensaje fraudulento marcado en verde. Deja pasar la estafa.

function clasificar(caso, nivel) {
  if (nivel === caso.nivelEsperado) return "acierto";
  if (!caso.esFraude && nivel === "rojo") return "falso-positivo";
  if (caso.esFraude && nivel === "verde") return "falso-negativo";
  return "desvio";
}

const DESCRIPCION = {
  "acierto": "acertó",
  "falso-positivo": "FALSO POSITIVO",
  "falso-negativo": "FALSO NEGATIVO",
  "desvio": "nivel distinto",
};

// ── Programa ─────────────────────────────────────────────────────────────────

async function principal() {
  const opciones = leerArgumentos(process.argv.slice(2));

  // El .env se carga acá porque este chequeo corre antes de la primera llamada
  // a la función, que es la que normalmente se encarga de leerlo.
  if (!process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY) {
    try {
      process.loadEnvFile(new URL(".env", RAIZ));
    } catch {
      // No hay .env: el aviso de abajo explica qué falta.
    }
  }

  if (!process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY) {
    console.error("Falta GROQ_API_KEY.");
    console.error("Creá un archivo .env en la raíz del proyecto con:");
    console.error("  GROQ_API_KEY=tu-clave");
    process.exit(1);
  }

  const archivo = JSON.parse(readFileSync(new URL("data/casos.json", RAIZ), "utf8"));
  let casos = Array.isArray(archivo.casos) ? archivo.casos : [];

  if (opciones.caso) casos = casos.filter((c) => c.id === opciones.caso);

  if (casos.length === 0) {
    console.error("No hay casos para medir. Cargá data/casos.json.");
    process.exit(1);
  }

  const entidades = JSON.parse(readFileSync(new URL("data/entidades.json", RAIZ), "utf8"));
  const cantidadEntidades = Array.isArray(entidades.entidades) ? entidades.entidades.length : 0;

  console.log(`Midiendo ${casos.length} casos` +
    (opciones.repeticiones > 1 ? ` × ${opciones.repeticiones} corridas` : "") +
    ` · ${cantidadEntidades} entidades cargadas\n`);

  const resultados = [];

  for (const [indice, caso] of casos.entries()) {
    if (indice > 0) await esperar(opciones.pausa);
    resultados.push(await medirCaso(caso, opciones));
  }

  // Segunda vuelta para los que se cayeron por saturación de la API. Un caso no
  // evaluado deja la medición incompleta, y eso es peor que tardar un poco más.
  const pasajeros = resultados.filter((r) => r.fallo && ERRORES_PASAJEROS.includes(r.fallo));

  if (pasajeros.length > 0) {
    console.log(`\n  Reintentando ${pasajeros.length} casos que la API no pudo atender…\n`);

    for (const viejo of pasajeros) {
      // Pausa más larga en la segunda vuelta: si cayeron fue por falta de cupo.
      await esperar(opciones.pausa * 2 + 3000);
      const nuevo = await medirCaso(viejo.caso, opciones);
      resultados[resultados.indexOf(viejo)] = nuevo;
    }
  }

  informe(resultados, opciones);
}

function esperar(ms) {
  return new Promise((listo) => setTimeout(listo, ms));
}

async function medirCaso(caso, opciones) {
  const niveles = [];
  const modelos = [];
  let fallo = null;
  let porValidacion = null;

  for (let vuelta = 0; vuelta < opciones.repeticiones; vuelta++) {
    const cuerpo = await analizarCaso(caso);

    if (!cuerpo || cuerpo.error) {
      fallo = cuerpo?.error?.codigo ?? "SIN_RESPUESTA";
      break;
    }

    niveles.push(cuerpo.nivel);
    modelos.push(cuerpo.meta?.modelo ?? "?");
    if (cuerpo.porValidacion) porValidacion = cuerpo.porValidacion;
  }

  if (fallo) {
    console.log(`  ??  ${caso.id}  —  no se pudo evaluar (${fallo})`);
    return { caso, fallo };
  }

  // Con varias corridas nos quedamos con el veredicto que más se repitió.
  const nivel = nivelMasFrecuente(niveles);
  const estable = new Set(niveles).size === 1;
  const clase = clasificar(caso, nivel);

  const marca = clase === "acierto" ? (estable ? "OK " : "OK~") : "!! ";
  const detalle = (estable ? nivel : niveles.join("/")) + (porValidacion ? " (validación)" : "");
  console.log(`  ${marca} ${caso.id.padEnd(34)} ${detalle.padEnd(24)} esperado: ${caso.nivelEsperado}`);

  return { caso, nivel, niveles, modelos, estable, clase, porValidacion };
}

function nivelMasFrecuente(niveles) {
  const cuenta = {};
  for (const n of niveles) cuenta[n] = (cuenta[n] ?? 0) + 1;
  return Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0][0];
}

// ── Informe ──────────────────────────────────────────────────────────────────

function informe(resultados, opciones) {
  const evaluados = resultados.filter((r) => !r.fallo);
  const sinEvaluar = resultados.filter((r) => r.fallo);

  const aciertos       = evaluados.filter((r) => r.clase === "acierto");
  const falsosPositivos= evaluados.filter((r) => r.clase === "falso-positivo");
  const falsosNegativos= evaluados.filter((r) => r.clase === "falso-negativo");
  const desvios        = evaluados.filter((r) => r.clase === "desvio");
  const inestables     = evaluados.filter((r) => !r.estable);

  const linea = "─".repeat(66);
  console.log(`\n${linea}\nRESULTADO\n${linea}`);

  console.log(`  Casos evaluados     ${evaluados.length}`);
  console.log(`  Aciertos            ${aciertos.length}` +
    (evaluados.length ? `  (${porcentaje(aciertos.length, evaluados.length)}%)` : ""));
  console.log(`  Falsos positivos    ${falsosPositivos.length}   (legítimo marcado en rojo)`);
  console.log(`  Falsos negativos    ${falsosNegativos.length}   (fraude marcado en verde)`);
  console.log(`  Nivel distinto      ${desvios.length}   (no es acierto, pero tampoco de los dos anteriores)`);

  if (sinEvaluar.length > 0) {
    console.log(`  Sin evaluar         ${sinEvaluar.length}   (la API no respondió)`);
  }

  if (opciones.repeticiones > 1) {
    console.log(`  Inestables          ${inestables.length}   (cambiaron de veredicto entre corridas)`);
  }

  // ── Detalle de los fallos, para poder ajustar el prompt ──
  const fallados = evaluados.filter((r) => r.clase !== "acierto");

  if (fallados.length > 0) {
    console.log(`\n${linea}\nCASOS FALLADOS\n${linea}`);

    for (const r of fallados) {
      console.log(`\n  [${DESCRIPCION[r.clase]}]  ${r.caso.id}`);
      console.log(`  esperado: ${r.caso.nivelEsperado}   obtenido: ${r.nivel}` +
        (r.estable ? "" : `   (corridas: ${r.niveles.join(", ")})`));
      console.log(`  modelo:   ${[...new Set(r.modelos)].join(", ")}`);
      console.log(`  texto:    ${recortar(r.caso.texto, 260)}`);
      if (r.caso.notas) console.log(`  notas:    ${recortar(r.caso.notas, 200)}`);
    }
  }

  if (inestables.length > 0 && opciones.repeticiones > 1) {
    console.log(`\n${linea}\nCASOS INESTABLES\n${linea}`);
    for (const r of inestables) {
      console.log(`  ${r.caso.id.padEnd(34)} ${r.niveles.join(" / ")}`);
    }
  }

  // ── Veredicto contra el umbral de US-08 ──
  const minimoAciertos = Math.ceil(evaluados.length * PROPORCION_MINIMA);
  const maximoFalsosPositivos = Math.max(
    0,
    Math.floor((evaluados.length * FALSOS_POSITIVOS_POR_CADA_20) / 20)
  );

  const pasaAciertos = aciertos.length >= minimoAciertos;
  const pasaFalsos = falsosPositivos.length <= maximoFalsosPositivos;
  const pasa = pasaAciertos && pasaFalsos && sinEvaluar.length === 0;

  console.log(`\n${linea}\nUMBRAL DE ENTREGA (US-08)\n${linea}`);
  console.log(`  Aciertos          ${aciertos.length} / ${evaluados.length}   ` +
    `necesita ${minimoAciertos}   ${pasaAciertos ? "cumple" : "NO cumple"}`);
  console.log(`  Falsos positivos  ${falsosPositivos.length}        ` +
    `admite ${maximoFalsosPositivos}    ${pasaFalsos ? "cumple" : "NO cumple"}`);

  if (sinEvaluar.length > 0) {
    console.log(`\n  Quedaron ${sinEvaluar.length} casos sin evaluar: la medición está incompleta.`);
  }

  console.log(`\n  ${pasa ? "ALCANZA el umbral de entrega." : "NO alcanza el umbral de entrega."}\n`);

  // Código de salida distinto de cero para poder encadenarlo con otras herramientas.
  process.exitCode = pasa ? 0 : 1;
}

function porcentaje(parte, total) {
  return ((parte / total) * 100).toFixed(1);
}

function recortar(texto, maximo) {
  const limpio = String(texto).replace(/\s+/g, " ").trim();
  return limpio.length > maximo ? limpio.slice(0, maximo) + "…" : limpio;
}

principal().catch((fallo) => {
  console.error("La medición se cortó:", fallo);
  process.exit(1);
});
