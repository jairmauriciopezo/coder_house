# Detector de mensajes fraudulentos — Historias de usuario

Proyecto para el desafío final de CoderCup T1.
Fecha de entrega objetivo: sábado 22 de agosto de 2026.

---

## Contexto del producto

Una web de una sola pantalla donde una persona pega el texto de un mensaje sospechoso
(WhatsApp o SMS) **o sube una captura de pantalla**, y recibe un veredicto de riesgo con
las señales concretas que delatan el fraude y una recomendación de qué hacer.

**Límite explícito del producto:** analiza el contenido del mensaje y lo contrasta contra
una lista curada de canales oficiales. **No verifica la identidad real del remitente.**
La interfaz debe comunicar esto siempre.

**Público:** personas sin conocimientos técnicos, muchas de ellas adultos mayores,
usando el celular, posiblemente asustadas. Cada decisión de diseño se resuelve a favor
de la claridad, no de la funcionalidad.

---

## Prioridades

| Prioridad | Historias |
|---|---|
| Imprescindible | US-01, US-02, US-03, US-04, US-05, US-06, US-08, US-09 |
| Opcional (solo si sobra tiempo) | US-07 |
| Posterior a la entrega | US-10 |

Si el tiempo aprieta, US-07 es lo primero que se descarta. Nada más se descarta.

US-10 no entra en la entrega del 22 de agosto: en esta versión se construye **solo su
frontend** (la sección de planes visible en la pantalla). Su parte funcional —cuentas,
pagos y límites reales de uso— queda documentada para una versión posterior.

---

## US-01 · Analizar un mensaje sospechoso

> Como persona que recibió un mensaje raro, quiero pegar el texto y obtener un veredicto,
> para saber si le respondo o no.

**Criterios de aceptación**

- [ ] Hay un campo de texto visible al abrir la página, sin scroll y sin pasos previos.
- [ ] Con el campo vacío, el botón no dispara el análisis y aparece un aviso inline
      ("Pegá primero el mensaje"). El aviso desaparece al empezar a escribir.
- [ ] Con contenido cargado, el resultado aparece en menos de 8 segundos.
- [ ] Mientras procesa se muestra un estado de carga y el botón queda deshabilitado,
      para evitar envíos duplicados.
- [ ] Los campos "de quién vino" y "canal" (WhatsApp / SMS) son opcionales: el análisis
      funciona sin ellos, con menor precisión.

---

## US-02 · Entender el resultado

> Como usuario sin conocimientos técnicos, quiero entender el veredicto sin que nadie me
> lo explique, para decidir qué hacer.

**Criterios de aceptación**

- [ ] El resultado muestra el nivel (rojo / amarillo / verde) con la palabra escrita,
      no solo el color.
- [ ] Lista al menos una señal concreta cuando el nivel es rojo o amarillo.
- [ ] Las señales están en lenguaje común: ninguna menciona "prompt", "modelo", "API",
      "token" ni notación técnica de dominios.
- [ ] Incluye una línea de recomendación accionable (qué hacer ahora), nunca
      "consulte a un especialista".
- [ ] Muestra siempre la advertencia de límite: analiza el contenido del mensaje,
      no confirma la identidad de quien lo envió.
- [ ] **Validación con personas:** 3 personas no técnicas leen un resultado y saben decir
      qué harían con ese mensaje, sin ayuda.

---

## US-03 · Contrastar contra canales oficiales

> Como usuario, quiero saber si el link del mensaje corresponde al canal real de la entidad
> que dice ser, para no caer en una página falsa.

**Criterios de aceptación**

- [ ] Existe un archivo `entidades.json` con entidades peruanas y sus canales oficiales.
- [ ] Si el mensaje menciona una entidad de la lista y trae un link fuera de sus dominios
      oficiales, el nivel resultante es rojo.
- [ ] Esa señal aparece redactada de forma explícita y comprensible.
- [ ] Si la entidad no está en la lista, el sistema lo dice; no asume que el link es válido
      ni inventa un dominio oficial.
- [ ] Si el link coincide con el dominio oficial, eso baja el riesgo pero no fuerza un verde
      por sí solo (el resto de señales sigue pesando).

**Nota para quien implemente:** el contenido de `entidades.json` lo carga y verifica el autor
del proyecto a mano, contra fuentes oficiales. Nunca completar dominios ni números por
inferencia, memoria o búsqueda: un dominio equivocado hace que el detector apruebe
justamente lo que debería marcar en rojo.

---

## US-04 · Probar sin tener un mensaje a mano

> Como visitante que llega desde el video, quiero probar la herramienta al toque,
> para entender qué hace.

**Criterios de aceptación**

- [ ] Hay 3 ejemplos precargados: una estafa clara, uno legítimo y uno ambiguo.
- [ ] Un clic carga el texto en el campo; el usuario puede editarlo antes de analizar.
- [ ] Cada ejemplo produce de forma consistente el nivel esperado.

---

## US-05 · Usarlo desde el celular

> Como usuario que recibió el mensaje en el teléfono, quiero usar la herramienta ahí mismo,
> para no tener que ir a una computadora.

**Criterios de aceptación**

- [ ] Se ve correctamente en pantallas desde 360 px de ancho.
- [ ] El campo de texto y el botón se alcanzan sin zoom.
- [ ] Probado en un celular real con datos móviles, no solo en el simulador del navegador.

---

## US-06 · Aguantar entradas raras

> Como usuario, quiero que la herramienta no se rompa aunque pegue cualquier cosa,
> para no perder la confianza.

**Criterios de aceptación**

- [ ] Ninguno de estos casos produce un error crudo en pantalla: texto vacío, texto muy
      largo, solo un link, solo emojis, texto en inglés.
- [ ] Ante contenido insuficiente, responde que no puede analizarlo, en vez de inventar
      un veredicto.
- [ ] Si la API falla o demora demasiado, aparece un mensaje comprensible con opción
      de reintentar.
- [ ] La respuesta siempre se muestra en español, sea cual sea el idioma del mensaje.

---

## US-07 · Ver si el mensaje ya circuló antes *(opcional)*

> Como usuario, quiero saber si otras personas ya reportaron este mismo mensaje,
> para confirmar que es una campaña conocida.

**Criterios de aceptación**

- [ ] Cuando hay coincidencias, muestra cuántas veces se registró y la fecha de la primera.
- [ ] La comparación usa el texto **normalizado** (minúsculas, espacios colapsados, montos
      y nombres propios reemplazados), de modo que variantes del mismo molde agrupan juntas.
- [ ] Se almacena únicamente la versión normalizada, nunca el texto crudo con datos
      personales, ni imágenes.
- [ ] Si no hay coincidencias previas, no muestra nada (no aparece "visto 1 vez").
- [ ] La base arranca precargada con casos conocidos, para que la función tenga sentido
      desde el primer uso.

---

## US-08 · Medir la precisión *(interna del autor)*

> Como autor del proyecto, quiero medir el acierto contra casos reales, para poder afirmar
> que funciona con un número y no con una impresión.

**Criterios de aceptación**

- [ ] Existe un set etiquetado (`casos.json`) de al menos 14 mensajes, mitad fraude y
      mitad legítimos.
- [ ] Un script recorre los casos, llama al análisis y reporta: aciertos, falsos positivos
      y falsos negativos.
- [ ] El script imprime también qué casos concretos falló, para poder ajustar el prompt.
- [ ] **Umbral de entrega:** 18 de 20 aciertos con máximo 1 falso positivo (o el equivalente
      proporcional si el set es más chico).

---

## US-09 · Analizar desde una captura de pantalla

> Como usuario que no quiere tocar el mensaje sospechoso, quiero subir una foto de la
> pantalla, para analizarlo sin riesgo de abrir el link.

**Criterios de aceptación**

- [ ] Hay un botón de subir imagen junto al campo de texto; ambos caminos llevan al mismo
      formato de resultado.
- [ ] Acepta JPG y PNG; en celular permite elegir de la galería.
- [ ] Muestra una vista previa antes de analizar, con opción de quitarla.
- [ ] Si la imagen supera un peso razonable, se redimensiona en el navegador antes de enviarla.
- [ ] Si no logra leer texto suficiente, lo informa y sugiere pegar el texto, sin inventar
      un veredicto.
- [ ] Cuando la captura incluye datos del remitente (número, nombre, hora), esa información
      entra en el análisis.
- [ ] Si un link aparece cortado o ilegible en la captura, el resultado lo advierte
      explícitamente.
- [ ] La imagen no se guarda ni se persiste en ningún lado.

---

## US-10 · Elegir un plan de suscripción

> Como visitante, quiero ver qué planes existen y qué incluye cada uno, para saber si el
> plan gratuito me alcanza o me conviene pagar.

**Estado:** en esta entrega se implementa **únicamente el frontend** (la sección de planes).
No hay cuentas de usuario, ni cobro, ni conteo real de análisis consumidos.

### Los tres planes

| | Gratis | Get started | Pro |
|---|---|---|---|
| Precio | S/0.00 /usuario | S/9.99 /usuario | S/17.99 /usuario |
| Análisis de mensajes | 10 | 200 | Ilimitados |
| Redirección a página correcta | Sí | Sí | Sí |
| Lista de enlaces oficiales | Acceso restringido | Acceso completo | Acceso completo |

Bajada común a los tres: _"Empezá ya con los esenciales y conservá la seguridad de tus datos."_

**Criterios de aceptación — frontend (esta entrega)**

- [ ] Los tres planes se muestran en la misma pantalla, cada uno con su nombre, precio,
      la bajada común y su lista de beneficios.
- [ ] El precio se muestra con el formato `S/0.00 /usuario`, en soles, sin conversiones.
- [ ] El plan intermedio (Get started) se destaca visualmente como recomendado.
- [ ] Cada plan tiene un botón de acción; al no existir todavía el cobro, el botón informa
      que la contratación aún no está disponible en vez de simular una compra.
- [ ] La sección se ve correctamente desde 360 px de ancho: los planes se apilan en una
      columna en celular, sin scroll horizontal.
- [ ] La diferencia entre "acceso restringido" y "acceso completo" a la lista de enlaces
      está explicada en lenguaje común, sin jerga.
- [ ] La sección de planes no interfiere con US-01: el campo de análisis sigue visible al
      abrir la página, sin scroll previo.

**Criterios de aceptación — funcional (versión posterior, NO en esta entrega)**

- [ ] Existen cuentas de usuario con autenticación.
- [ ] El consumo de análisis se cuenta por usuario y se reinicia según el ciclo del plan.
- [ ] Al agotar el cupo, el sistema lo informa con claridad y ofrece cambiar de plan,
      sin perder el mensaje que la persona ya había pegado.
- [ ] El cobro se procesa con una pasarela que opere en soles. **Pasarela sin definir.**
- [ ] Ningún dato de pago se almacena en el proyecto.

**Nota para quien implemente:** no elijas ni integres una pasarela de pago por tu cuenta.
La decisión está pendiente y el brief prohíbe agregar dependencias no aprobadas.

---

## Paleta de colores

Estos son los únicos colores de marca del proyecto. Los grises y blancos de apoyo se
derivan de `#303633`.

| Color | Uso sugerido |
|---|---|
| `#8BE8CB` | Acento principal — verde menta, estados positivos, botón primario |
| `#7EA2AA` | Secundario — azul grisáceo, bordes y elementos de apoyo |
| `#888DA7` | Terciario — violeta grisáceo, texto secundario |
| `#9C7A97` | Acento cálido — malva, destacados puntuales |
| `#303633` | Base oscura — texto principal y fondos oscuros |

**Cuidado con el semáforo (US-02):** los niveles rojo / amarillo / verde son señales de
riesgo, no decoración. Deben leerse como rojo, amarillo y verde de verdad, aunque esos
tonos no salgan de esta paleta. La paleta viste el resto de la interfaz; el semáforo manda
sobre la estética. El nivel siempre va acompañado de la palabra escrita, nunca solo color.

---

## Señales de fraude a evaluar

Base para el prompt de sistema. El nivel de riesgo depende de **cuántas señales concurren**,
no de una sola.

1. **Urgencia artificial** — plazos cortos, amenazas de bloqueo, "última oportunidad".
2. **Pedido de datos sensibles** — códigos de verificación, contraseñas, número completo
   de tarjeta, foto del documento.
3. **Links sospechosos** — dominios parecidos pero no idénticos al oficial, acortadores,
   extensiones inusuales.
4. **Premios o dinero inesperado** — ganaste algo en lo que nunca participaste,
   "te transferí por error, devolveme".
5. **Suplantación de identidad** — dice ser banco, entidad estatal o empresa conocida,
   desde un canal que no corresponde.
6. **Saludo genérico** — "estimado cliente" en lugar del nombre real.
7. **Errores de redacción** en un mensaje supuestamente institucional.
8. **Pedido de salir del canal** — "escribime a este otro número", "hablemos por Telegram".

**Regla de calibración:** un detector que nunca dice verde no sirve. Si no hay señales,
el veredicto debe ser verde. Los falsos positivos sobre mensajes legítimos son el error
más costoso del producto.

---

## Fuera de alcance

No entra en esta versión, y conviene decirlo explícitamente en la presentación:

- Cuentas de usuario, login o perfiles.
- Cobro real, pasarela de pago y conteo de consumo por usuario (la sección de planes de
  US-10 es solo presentación; nada de lo que muestra está conectado a un backend).
- Análisis de audios o videos.
- Consulta a bases externas de números reportados.
- Integración con WhatsApp o cualquier servicio de mensajería.
- Panel de estadísticas o métricas de uso.
