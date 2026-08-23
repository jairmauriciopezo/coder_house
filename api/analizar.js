// Función serverless que analiza un mensaje sospechoso.
//
// El prompt de sistema vive en _prompt-sistema.js. Los archivos de api/ que empiezan
// con guion bajo no se publican como ruta.
//
// ─────────────────────────────────────────────────────────────────────────────
// CONTRATO DE ENTRADA — POST /api/analizar, cuerpo JSON
// ─────────────────────────────────────────────────────────────────────────────
//
// {
//   "texto":     string   // Texto del mensaje. Opcional SOLO si viene "imagen".
//   "imagen": {           // Captura de pantalla. Opcional SOLO si viene "texto".
//     "tipo":    string   // "image/jpeg" o "image/png"
//     "datos":   string   // Contenido en base64, sin el prefijo "data:...;base64,"
//   },
//   "remitente": string   // Opcional. De quién dice venir (número o nombre).
//   "canal":     string   // Opcional. "whatsapp" | "sms" | null
// }
//
// Debe venir al menos uno de "texto" o "imagen". Si vienen los dos, se analizan juntos.
//
// ─────────────────────────────────────────────────────────────────────────────
// CONTRATO DE SALIDA — 200 OK, cuerpo JSON
// ─────────────────────────────────────────────────────────────────────────────
//
// {
//   "nivel":       string  // "rojo" | "amarillo" | "verde" | "indeterminado"
//   "etiqueta":    string  // El nivel escrito en palabras, para mostrar junto al color.
//   "resumen":     string  // Una frase que explica el veredicto en lenguaje común.
//   "senales": [           // Señales concretas encontradas. Vacío si el nivel es verde.
//     { "titulo": string, "detalle": string }
//   ],
//   "recomendacion": string // Qué hacer ahora. Siempre accionable.
//   "entidad": {            // Entidad mencionada en el mensaje. null si no se detecta ninguna.
//     "nombre":         string,
//     "estaEnLista":    boolean,        // Si figura en data/entidades.json
//     "enlaceCoincide": boolean | null  // null cuando no hay enlace o no está en la lista
//   } | null,
//   "advertencias": string[] // Avisos sobre el análisis mismo (ej. un enlace ilegible en la captura).
//   "limite":       string   // Advertencia fija: analiza el contenido, no la identidad del remitente.
//   "meta": { "simulado": boolean, "modelo": string | null }
// }
//
// ─────────────────────────────────────────────────────────────────────────────
// CONTRATO DE ERROR — 4xx o 5xx, cuerpo JSON
// ─────────────────────────────────────────────────────────────────────────────
//
// {
//   "error": {
//     "codigo":       string,  // Identificador estable, para que la interfaz decida qué hacer.
//     "mensaje":      string,  // Texto en español, listo para mostrarle a la persona.
//     "reintentable": boolean  // Si tiene sentido ofrecer el botón de reintentar.
//   }
// }
//
// Códigos de error previstos:
//   METODO_NO_PERMITIDO   La petición no fue POST.
//   CUERPO_INVALIDO       El cuerpo no es JSON válido.
//   ENTRADA_VACIA         No vino ni texto ni imagen.
//   TEXTO_INSUFICIENTE    Hay contenido, pero no alcanza para emitir un veredicto.
//   TEXTO_DEMASIADO_LARGO El texto supera el máximo aceptado.
//   IMAGEN_INVALIDA       El formato de imagen no está soportado.
//   IMAGEN_DEMASIADO_PESADA
//   SIN_CONFIGURAR        Falta la variable de entorno con la clave.
//   SERVICIO_SATURADO     La API está con demanda alta y los reintentos no alcanzaron.
//   FALLO_MODELO          La API respondió con error o algo no interpretable.
//   TIEMPO_AGOTADO        La API demoró más de lo aceptable.

import { readFileSync } from "node:fs";
import { construirPromptSistema } from "./_prompt-sistema.js";

// Modelos a usar, en orden: el primero manda y el resto son respaldo.
//
// Medidos el 22/08/2026 contra Groq: gpt-oss-120b responde en ~2 s y qwen3.6 en
// ~0,5 s con el razonamiento apagado. Los dos cumplen de sobra los 8 segundos de US-01.
//
// OJO con las capturas: de todos los modelos que ofrece Groq, el ÚNICO que lee
// imágenes es qwen3.6-27b. Por eso el análisis de texto y el de imagen usan
// cadenas distintas. Si algún día se saca ese modelo, US-09 deja de funcionar.
//
// Cada modelo trae su propio ajuste de razonamiento: no aceptan los mismos valores.
// gpt-oss admite low, medium o high; qwen admite none o default. Pedimos el mínimo
// en los dos casos, porque acá razonar de más solo agrega espera.
const QWEN = { id: "qwen/qwen3.6-27b", razonamiento: "none" };

const MODELOS_TEXTO = [{ id: "openai/gpt-oss-120b", razonamiento: "low" }, QWEN];
const MODELOS_IMAGEN = [QWEN];

const URL_API = "https://api.groq.com/openai/v1/chat/completions";

// Tope de tokens de la respuesta. Ojo: el proveedor descuenta este número por
// adelantado del límite por minuto, aunque después la respuesta salga más corta.
// Medidas, las respuestas rondan los 400 tokens, así que 1200 deja margen de
// sobra sin desperdiciar cupo.
const MAXIMO_TOKENS_RESPUESTA = 1200;

// Cuánto esperamos a la API en cada intento. Medido, el modelo responde entre 2 y 5
// segundos; a los 10 damos el intento por perdido y probamos con el siguiente modelo.
const TIEMPO_LIMITE_MS = 10000;

// Techo para toda la operación, reintentos incluidos. US-01 pide el resultado en menos
// de 8 segundos: con la API sana se cumple en el primer intento. Este presupuesto existe
// para que, cuando la API está caída, la página avise en un tiempo razonable en vez de
// quedarse colgada.
const PRESUPUESTO_TOTAL_MS = 25000;

// Si queda menos que esto del presupuesto, no vale la pena empezar otro intento.
const MINIMO_PARA_INTENTAR_MS = 3000;

// Errores transitorios de la API: vale la pena reintentar.
// 429 = demasiadas peticiones, 500/502/503/504 = problemas del lado del proveedor.
const ESTADOS_TRANSITORIOS = [429, 500, 502, 503, 504];

// Máximo de caracteres del mensaje. Por encima de esto es casi seguro que no es
// un mensaje de WhatsApp o SMS, y solo encarece la llamada.
const MAXIMO_CARACTERES = 5000;

// Mínimo de caracteres para intentar un veredicto. Con menos, preferimos decir que no
// se puede analizar antes que inventar un resultado.
const MINIMO_CARACTERES = 12;

// Máximo de la imagen ya codificada en base64, en bytes (~4 MB).
const MAXIMO_BYTES_IMAGEN = 4 * 1024 * 1024;

const CANALES_VALIDOS = ["whatsapp", "sms"];
const TIPOS_IMAGEN_VALIDOS = ["image/jpeg", "image/png"];
const NIVELES_VALIDOS = ["rojo", "amarillo", "verde", "indeterminado"];

// Esta advertencia acompaña a todos los resultados, sin excepción (US-02).
const TEXTO_LIMITE =
  "Revisamos lo que dice el mensaje y si el enlace corresponde al canal oficial. " +
  "No podemos confirmar quién lo envió de verdad.";

// Etiquetas por nivel. Si el modelo devuelve otra cosa, usamos estas.
const ETIQUETAS = {
  rojo: "Muy probablemente es una estafa",
  amarillo: "Hay señales sospechosas",
  verde: "No encontramos señales de estafa",
  indeterminado: "No pudimos analizarlo",
};

// Forma exacta que tiene que tener la respuesta del modelo.
// La API la usa para garantizar JSON válido con estos campos.
// En modo estricto hay que declarar todos los campos en "required" y cerrar el
// objeto con additionalProperties en false.
const ESQUEMA_RESPUESTA = {
  name: "veredicto",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      nivel: { type: "string", enum: NIVELES_VALIDOS },
      etiqueta: { type: "string" },
      resumen: { type: "string" },
      senales: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            titulo: { type: "string" },
            detalle: { type: "string" },
          },
          required: ["titulo", "detalle"],
        },
      },
      recomendacion: { type: "string" },
      entidad: {
        type: ["object", "null"],
        additionalProperties: false,
        properties: {
          nombre: { type: "string" },
          estaEnLista: { type: "boolean" },
          enlaceCoincide: { type: ["boolean", "null"] },
        },
        required: ["nombre", "estaEnLista", "enlaceCoincide"],
      },
      advertencias: { type: "array", items: { type: "string" } },
    },
    required: [
      "nivel", "etiqueta", "resumen", "senales",
      "recomendacion", "entidad", "advertencias",
    ],
  },
};

export default async function handler(peticion, respuesta) {
  if (peticion.method !== "POST") {
    return responderError(respuesta, 405, {
      codigo: "METODO_NO_PERMITIDO",
      mensaje: "No pudimos procesar el pedido. Volvé a intentarlo desde la página.",
      reintentable: false,
    });
  }

  const clave = leerClave();
  if (!clave) {
    // Falla de configuración del servidor, no culpa de quien usa la página.
    console.error("Falta la variable de entorno GROQ_API_KEY.");
    return responderError(respuesta, 500, {
      codigo: "SIN_CONFIGURAR",
      mensaje: "El servicio no está disponible en este momento. Probá más tarde.",
      reintentable: true,
    });
  }

  let cuerpo;
  try {
    cuerpo = typeof peticion.body === "string" ? JSON.parse(peticion.body) : peticion.body;
  } catch {
    return responderError(respuesta, 400, {
      codigo: "CUERPO_INVALIDO",
      mensaje: "No pudimos leer el mensaje. Volvé a intentarlo.",
      reintentable: true,
    });
  }

  const problema = validarEntrada(cuerpo ?? {});
  if (problema) {
    return responderError(respuesta, problema.estado, problema.error);
  }

  try {
    const resultado = await analizar(cuerpo, clave);
    return respuesta.status(200).json(resultado);
  } catch (fallo) {
    if (fallo.name === "AbortError") {
      return responderError(respuesta, 504, {
        codigo: "TIEMPO_AGOTADO",
        mensaje: "Está tardando más de lo normal. Probá de nuevo.",
        reintentable: true,
      });
    }

    // El detalle queda en los registros del servidor; a la persona le mostramos
    // algo que pueda entender y una salida.
    console.error("Fallo al analizar:", fallo);

    if (fallo.transitorio) {
      // Se agotaron los reintentos y el servicio sigue saturado.
      return responderError(respuesta, 503, {
        codigo: "SERVICIO_SATURADO",
        mensaje: "El servicio está con mucha demanda. Esperá un momento y probá de nuevo.",
        reintentable: true,
      });
    }

    return responderError(respuesta, 502, {
      codigo: "FALLO_MODELO",
      mensaje: "No pudimos revisar el mensaje ahora. Probá de nuevo en un momento.",
      reintentable: true,
    });
  }
}

// La clave vive en GROQ_API_KEY. Se acepta GEMINI_API_KEY por compatibilidad con
// los entornos que quedaron del proveedor anterior; conviene renombrarla.
function leerClave() {
  const desdeEntorno = process.env.GROQ_API_KEY ?? process.env.GEMINI_API_KEY;
  if (desdeEntorno) return avisarSiEsNombreViejo(desdeEntorno);

  // En Vercel la clave llega como variable de entorno del proyecto y no hace falta
  // nada más. En una máquina de desarrollo es fácil arrancar el servidor sin
  // --env-file y quedarse sin clave, así que probamos leer el .env nosotros.
  cargarArchivoEnv();

  const despues = process.env.GROQ_API_KEY ?? process.env.GEMINI_API_KEY;
  return despues ? avisarSiEsNombreViejo(despues) : null;
}

function avisarSiEsNombreViejo(clave) {
  if (!process.env.GROQ_API_KEY && process.env.GEMINI_API_KEY) {
    console.warn("Usando GEMINI_API_KEY. Renombrala a GROQ_API_KEY: el proveedor ahora es Groq.");
  }
  return clave;
}

// Se intenta una sola vez: si no hay archivo, no insistimos en cada pedido.
let envIntentado = false;

function cargarArchivoEnv() {
  if (envIntentado) return;
  envIntentado = true;

  try {
    process.loadEnvFile(new URL("../.env", import.meta.url));
  } catch {
    // No hay .env, que es lo normal en producción. La clave tiene que venir
    // de las variables de entorno del proyecto.
  }
}

// ─── Análisis ────────────────────────────────────────────────────────────────

async function analizar(cuerpo, clave) {
  const entidades = cargarEntidades();
  const promptSistema = construirPromptSistema(entidades);

  const texto = construirMensajeUsuario(cuerpo);

  // Sin imagen alcanza con una cadena de texto. Con imagen hay que armar el
  // contenido por partes, y solo sirven los modelos que ven.
  const contenido = cuerpo.imagen
    ? [
        { type: "text", text: texto },
        {
          type: "image_url",
          image_url: { url: `data:${cuerpo.imagen.tipo};base64,${cuerpo.imagen.datos}` },
        },
      ]
    : texto;

  const modelos = cuerpo.imagen ? MODELOS_IMAGEN : MODELOS_TEXTO;

  const comienzo = Date.now();
  let ultimoFallo;

  for (const modelo of modelos) {
    if (ultimoFallo) {
      // Si la API dijo cuánto esperar, se respeta, siempre que entre en el
      // presupuesto. Si no, una pausa corta alcanza para un pico breve.
      const sugerida = ultimoFallo.esperarMs ?? 400;
      const disponible = PRESUPUESTO_TOTAL_MS - (Date.now() - comienzo) - MINIMO_PARA_INTENTAR_MS;
      await esperar(Math.max(0, Math.min(sugerida, disponible)));
    }

    const restante = PRESUPUESTO_TOTAL_MS - (Date.now() - comienzo);
    if (restante < MINIMO_PARA_INTENTAR_MS) break;

    try {
      const crudo = await llamarModelo({
        clave,
        promptSistema,
        contenido,
        modelo,
        limiteMs: Math.min(TIEMPO_LIMITE_MS, restante),
      });
      return normalizarResultado(crudo, modelo.id);
    } catch (fallo) {
      // Reintentar solo tiene sentido con fallos pasajeros: saturación de la API o
      // un intento que tardó demasiado. Si la clave es inválida o el modelo no
      // existe, insistir no cambia nada.
      const vale = fallo.transitorio || fallo.name === "AbortError";
      if (!vale) throw fallo;

      console.warn(`Intento con ${modelo.id} falló, se prueba el siguiente:`, fallo.message);
      ultimoFallo = fallo;
    }
  }

  throw ultimoFallo;
}

function esperar(milisegundos) {
  return new Promise((listo) => setTimeout(listo, milisegundos));
}

// Arma el texto que ve el modelo con los datos que cargó la persona.
function construirMensajeUsuario(cuerpo) {
  const lineas = ["Analizá este mensaje.", ""];

  if (cuerpo.remitente) {
    lineas.push(`Dice venir de: ${cuerpo.remitente}`);
  }
  if (cuerpo.canal) {
    lineas.push(`Llegó por: ${cuerpo.canal === "sms" ? "SMS" : "WhatsApp"}`);
  }
  if (cuerpo.remitente || cuerpo.canal) {
    lineas.push("");
  }

  if (cuerpo.texto?.trim()) {
    lineas.push("Texto del mensaje:", cuerpo.texto.trim());
  }

  if (cuerpo.imagen) {
    lineas.push(
      "",
      "Se adjunta una captura de pantalla del mensaje. Leé todo lo que se vea en ella, " +
        "incluidos el número o nombre de quien lo envió y la hora. Si un enlace aparece " +
        "cortado o no se llega a leer, avisalo en las advertencias."
    );
  }

  return lineas.join("\n");
}

async function llamarModelo({ clave, promptSistema, contenido, modelo, limiteMs }) {
  const cortador = new AbortController();
  const temporizador = setTimeout(() => cortador.abort(), limiteMs);

  try {
    const respuestaApi = await fetch(URL_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // La clave va en la cabecera, nunca en la dirección de la petición.
        Authorization: `Bearer ${clave}`,
      },
      body: JSON.stringify({
        model: modelo.id,
        // Sin creatividad: ante el mismo mensaje queremos el mismo veredicto (US-04).
        temperature: 0,
        max_completion_tokens: MAXIMO_TOKENS_RESPUESTA,
        // Apagamos el razonamiento largo: acá no aporta y multiplica la espera.
        reasoning_effort: modelo.razonamiento,
        messages: [
          { role: "system", content: promptSistema },
          { role: "user", content: contenido },
        ],
        response_format: { type: "json_schema", json_schema: ESQUEMA_RESPUESTA },
      }),
      signal: cortador.signal,
    });

    if (!respuestaApi.ok) {
      const detalle = await respuestaApi.text().catch(() => "");
      const fallo = new Error(
        `La API respondió ${respuestaApi.status}: ${detalle.slice(0, 500)}`
      );
      fallo.transitorio = ESTADOS_TRANSITORIOS.includes(respuestaApi.status);

      // Cuando se pasa el cupo por minuto, la API dice cuánto hay que esperar.
      // Conviene hacerle caso en vez de insistir a ciegas.
      if (respuestaApi.status === 429) {
        fallo.esperarMs = leerEsperaSugerida(respuestaApi, detalle);
      }

      throw fallo;
    }

    const datos = await respuestaApi.json();
    const texto = datos?.choices?.[0]?.message?.content;

    if (typeof texto !== "string" || texto.trim() === "") {
      throw new Error("La API no devolvió contenido.");
    }

    return interpretarJson(texto);
  } finally {
    clearTimeout(temporizador);
  }
}

// Cuánto pide esperar la API tras un 429. Primero la cabecera estándar; si no está,
// se rescata del texto del error ("Please try again in 4.455s").
function leerEsperaSugerida(respuestaApi, detalle) {
  const cabecera = Number(respuestaApi.headers.get("retry-after"));
  if (Number.isFinite(cabecera) && cabecera > 0) return Math.ceil(cabecera * 1000);

  const enTexto = detalle.match(/try again in ([\d.]+)s/i);
  if (enTexto) return Math.ceil(Number(enTexto[1]) * 1000);

  return null;
}

// Parseo defensivo: aunque pedimos JSON estricto, no confiamos en que siempre llegue limpio.
function interpretarJson(texto) {
  try {
    return JSON.parse(texto);
  } catch {
    // Último intento: rescatar el objeto si vino envuelto en texto o en un bloque de código.
    const desde = texto.indexOf("{");
    const hasta = texto.lastIndexOf("}");

    if (desde !== -1 && hasta > desde) {
      try {
        return JSON.parse(texto.slice(desde, hasta + 1));
      } catch {
        // Cae al error de abajo.
      }
    }

    throw new Error("La respuesta del modelo no es JSON válido.");
  }
}

// Deja el resultado con la forma exacta del contrato, venga como venga del modelo.
// La interfaz tiene que poder confiar en que todos los campos existen.
function normalizarResultado(crudo, modelo) {
  const nivel = NIVELES_VALIDOS.includes(crudo?.nivel) ? crudo.nivel : "indeterminado";

  const senales = Array.isArray(crudo?.senales)
    ? crudo.senales
        .filter((s) => s && typeof s.titulo === "string" && s.titulo.trim() !== "")
        .map((s) => ({
          titulo: s.titulo.trim(),
          detalle: typeof s.detalle === "string" ? s.detalle.trim() : "",
        }))
    : [];

  return {
    nivel,
    etiqueta: textoNoVacio(crudo?.etiqueta) ?? ETIQUETAS[nivel],
    resumen: textoNoVacio(crudo?.resumen) ?? "",
    // En verde no mostramos señales, aunque el modelo haya devuelto alguna.
    senales: nivel === "verde" ? [] : senales,
    recomendacion: textoNoVacio(crudo?.recomendacion) ?? "",
    entidad: normalizarEntidad(crudo?.entidad),
    advertencias: Array.isArray(crudo?.advertencias)
      ? crudo.advertencias.filter((a) => typeof a === "string" && a.trim() !== "")
      : [],
    limite: TEXTO_LIMITE,
    meta: { simulado: false, modelo },
  };
}

function normalizarEntidad(entidad) {
  const nombre = textoNoVacio(entidad?.nombre);
  if (!nombre) return null;

  return {
    nombre,
    estaEnLista: entidad.estaEnLista === true,
    // Solo puede haber coincidencia si la entidad figura en la lista.
    enlaceCoincide:
      entidad.estaEnLista === true && typeof entidad.enlaceCoincide === "boolean"
        ? entidad.enlaceCoincide
        : null,
  };
}

function textoNoVacio(valor) {
  return typeof valor === "string" && valor.trim() !== "" ? valor.trim() : null;
}

// ─── Canales oficiales ───────────────────────────────────────────────────────

// La lista se lee una vez y queda en memoria mientras la función siga viva.
let entidadesEnMemoria = null;

function cargarEntidades() {
  if (entidadesEnMemoria) return entidadesEnMemoria;

  try {
    const contenido = readFileSync(new URL("../data/entidades.json", import.meta.url), "utf8");
    const datos = JSON.parse(contenido);
    entidadesEnMemoria = Array.isArray(datos?.entidades) ? datos.entidades : [];
  } catch (fallo) {
    // Sin lista, el sistema funciona igual: responde que no tiene registrado el canal
    // oficial de la entidad. Nunca inventa un dominio.
    console.error("No se pudo leer data/entidades.json:", fallo);
    entidadesEnMemoria = [];
  }

  return entidadesEnMemoria;
}

// ─── Validación de entrada ───────────────────────────────────────────────────

// Revisa la entrada y devuelve el primer problema encontrado, o null si está bien.
function validarEntrada(cuerpo) {
  const { texto, imagen, canal } = cuerpo;

  const tieneTexto = typeof texto === "string" && texto.trim().length > 0;
  const tieneImagen = imagen !== null && typeof imagen === "object";

  if (!tieneTexto && !tieneImagen) {
    return {
      estado: 400,
      error: {
        codigo: "ENTRADA_VACIA",
        mensaje: "Pegá primero el mensaje o subí una captura.",
        reintentable: false,
      },
    };
  }

  if (tieneTexto && texto.length > MAXIMO_CARACTERES) {
    return {
      estado: 400,
      error: {
        codigo: "TEXTO_DEMASIADO_LARGO",
        mensaje: "El texto es muy largo. Pegá solo el mensaje que te llegó.",
        reintentable: false,
      },
    };
  }

  // Si el único contenido es un texto muy corto, no alcanza para un veredicto.
  if (tieneTexto && !tieneImagen && texto.trim().length < MINIMO_CARACTERES) {
    return {
      estado: 422,
      error: {
        codigo: "TEXTO_INSUFICIENTE",
        mensaje: "El mensaje es muy corto para analizarlo. Pegá el texto completo.",
        reintentable: false,
      },
    };
  }

  if (tieneImagen) {
    if (!TIPOS_IMAGEN_VALIDOS.includes(imagen.tipo)) {
      return {
        estado: 400,
        error: {
          codigo: "IMAGEN_INVALIDA",
          mensaje: "Esa imagen no la podemos leer. Probá con una foto en JPG o PNG.",
          reintentable: false,
        },
      };
    }

    if (typeof imagen.datos !== "string" || imagen.datos.length === 0) {
      return {
        estado: 400,
        error: {
          codigo: "IMAGEN_INVALIDA",
          mensaje: "No pudimos leer la captura. Probá subirla de nuevo.",
          reintentable: true,
        },
      };
    }

    if (pesoAproximadoEnBytes(imagen.datos) > MAXIMO_BYTES_IMAGEN) {
      return {
        estado: 413,
        error: {
          codigo: "IMAGEN_DEMASIADO_PESADA",
          mensaje: "La captura pesa demasiado. Probá con una imagen más chica.",
          reintentable: false,
        },
      };
    }
  }

  // El canal es opcional, pero si viene tiene que ser uno de los conocidos.
  if (canal != null && !CANALES_VALIDOS.includes(canal)) {
    return {
      estado: 400,
      error: {
        codigo: "CUERPO_INVALIDO",
        mensaje: "No pudimos procesar el pedido. Volvé a intentarlo desde la página.",
        reintentable: false,
      },
    };
  }

  return null;
}

// Una cadena base64 representa 3 bytes por cada 4 caracteres.
function pesoAproximadoEnBytes(base64) {
  return Math.floor((base64.length * 3) / 4);
}

function responderError(respuesta, estado, error) {
  return respuesta.status(estado).json({ error });
}
