// Función serverless que analiza un mensaje sospechoso.
//
// FASE 1: devuelve una respuesta SIMULADA. Todavía no llama a la API de Anthropic.
// El objetivo de esta fase es fijar el contrato de datos que consumirá la interfaz.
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
//     "estaEnLista":    boolean,  // Si figura en data/entidades.json
//     "enlaceCoincide": boolean | null  // null cuando no hay enlace o no está en la lista
//   } | null,
//   "advertencias": string[] // Avisos sobre el análisis mismo (ej. un link ilegible en la captura).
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
//     "codigo":     string,  // Identificador estable, para que la interfaz decida qué hacer.
//     "mensaje":    string,  // Texto en español, listo para mostrarle a la persona.
//     "reintentable": boolean // Si tiene sentido ofrecer el botón de reintentar.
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
//   FALLO_MODELO          La API respondió con error o algo no interpretable.
//   TIEMPO_AGOTADO        La API demoró más de lo aceptable.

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

// Esta advertencia acompaña a todos los resultados, sin excepción (US-02).
const TEXTO_LIMITE =
  "Revisamos lo que dice el mensaje y si el enlace corresponde al canal oficial. " +
  "No podemos confirmar quién lo envió de verdad.";

export default async function handler(peticion, respuesta) {
  if (peticion.method !== "POST") {
    return responderError(respuesta, 405, {
      codigo: "METODO_NO_PERMITIDO",
      mensaje: "No pudimos procesar el pedido. Volvé a intentarlo desde la página.",
      reintentable: false,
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

  // FASE 1: respuesta simulada. En la fase 2 este bloque se reemplaza por la llamada real.
  return respuesta.status(200).json(construirResultadoSimulado(cuerpo));
}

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

// Ejemplo fijo con la forma exacta que tendrá el resultado real.
// Sirve para que la interfaz de la fase 3 se pueda construir contra un dato estable.
function construirResultadoSimulado(cuerpo) {
  return {
    nivel: "amarillo",
    etiqueta: "Sospechoso",
    resumen:
      "Este es un resultado de prueba. El análisis real todavía no está conectado.",
    senales: [
      {
        titulo: "Te apuran para que respondas",
        detalle:
          "El mensaje pone un plazo muy corto. Es una forma común de que no te dé tiempo a pensar.",
      },
    ],
    recomendacion:
      "No respondas ni toques el enlace. Si decís que es tu banco, llamá al número que figura atrás de tu tarjeta.",
    entidad: null,
    advertencias: [],
    limite: TEXTO_LIMITE,
    meta: {
      simulado: true,
      modelo: null,
      // Se devuelve para verificar en la fase 1 que la entrada llegó completa.
      recibido: {
        conTexto: typeof cuerpo?.texto === "string" && cuerpo.texto.trim().length > 0,
        conImagen: cuerpo?.imagen != null,
        canal: cuerpo?.canal ?? null,
        remitente: cuerpo?.remitente ? "presente" : null,
      },
    },
  };
}

function responderError(respuesta, estado, error) {
  return respuesta.status(estado).json({ error });
}
