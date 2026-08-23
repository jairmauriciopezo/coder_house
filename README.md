# φVIEWER — Detector de mensajes fraudulentos

Pegá el texto de un mensaje sospechoso (WhatsApp o SMS) o subí una captura de pantalla,
y obtené un veredicto de riesgo con las señales concretas que delatan el fraude y una
recomendación de qué hacer.

**Límite del producto:** analiza el contenido del mensaje y lo contrasta contra una lista
curada de canales oficiales. **No verifica la identidad real de quien lo envió.**

Proyecto del desafío final de CoderCup T1.

## Páginas

| Dirección | Qué es |
|---|---|
| `/` | Landing: qué hace el producto y por qué |
| `/detector.html` | La herramienta: pegás el mensaje y te da el veredicto |

Las dos comparten sistema visual: Cal Sans en los títulos, Inter en el resto, esquinas
redondeadas y los colores de marca.

## Estructura

```
/
├─ index.html              landing de φVIEWER
├─ detector.html           la herramienta (markup + estilos + lógica de UI)
├─ assets/                 imágenes del landing
├─ api/
│  ├─ analizar.js          función serverless: recibe texto o imagen, llama a la API
│  └─ _prompt-sistema.js   prompt de sistema del detector (no es una ruta)
├─ data/
│  ├─ entidades.json       canales oficiales — lo carga el autor a mano
│  └─ casos.json           set etiquetado de prueba — lo carga el autor a mano
├─ scripts/
│  ├─ medir.js             corre casos.json y reporta la precisión (US-08)
│  └─ servidor.js          servidor local de desarrollo (no se usa en producción)
├─ HISTORIAS_DE_USUARIO.md especificación y criterios de aceptación
└─ INSTRUCCIONES_CLAUDE_CODE.md brief de trabajo
```

## Stack

HTML, CSS y JavaScript puro, sin build step ni dependencias de UI. Una única función
serverless en `/api/analizar` (Vercel Functions, Node.js). Modelos: API de Groq,
llamada por REST con `fetch`, sin SDK. Hosting: Vercel.

| Uso | Modelo | Medido |
|---|---|---|
| Texto | `openai/gpt-oss-120b`, con `qwen/qwen3.6-27b` de respaldo | ~1,2 s |
| Capturas | `qwen/qwen3.6-27b` | ~1,4 s |

**Cuidado al cambiar de modelo:** de todo el catálogo de Groq, `qwen/qwen3.6-27b` es el
único que lee imágenes. Si se lo saca de `MODELOS_IMAGEN`, US-09 deja de funcionar.

El proyecto no tiene ninguna dependencia instalada.

## Configuración

La clave de la API vive únicamente en una variable de entorno, leída del lado del
servidor. Nunca en un archivo versionado.

```bash
GROQ_API_KEY=...
```

Se saca de la [consola de Groq](https://console.groq.com/keys). En local, copiá
`.env.example` a `.env` y completá el valor. En Vercel, cargala como variable de entorno
del proyecto.

`.env` está en `.gitignore` y nunca se sube. `.env.example` sí se versiona: va vacío,
solo con el nombre de la variable.

**Límite del plan gratuito:** 8000 tokens por minuto y por modelo. Alcanza de sobra para
usar la página, pero una tanda de consultas seguidas lo agota; por eso `scripts/medir.js`
hace una pausa entre casos.

## Desarrollo local

```bash
node scripts/servidor.js
```

Abre el sitio en `http://localhost:3000`, sirviendo `index.html` y atendiendo
`/api/analizar` con la misma función que corre en Vercel. No hace falta cuenta ni
vincular el proyecto.

La clave se lee sola del `.env`, así que no hay que pasar ningún parámetro. Si el
servidor no la encuentra, la página muestra *"El servicio no está disponible en este
momento"*: revisá que exista `.env` con `GROQ_API_KEY`.

También sirve `npx vercel dev`, que además reproduce el enrutado de Vercel, pero pide
iniciar sesión y vincular el proyecto.

## Medir la precisión

```bash
node scripts/medir.js
```

Recorre `data/casos.json`, llama al análisis y reporta aciertos, falsos positivos y falsos
negativos, más el detalle de los casos que falló.

Opciones:

- `--repeticiones 3` corre cada caso varias veces y marca los que cambian de veredicto
  entre corridas. Sirve para encontrar casos inestables antes de una demostración.
- `--caso <id>` mide un solo caso.
- `--pausa <segundos>` cambia la espera entre casos. Por defecto son 9, para no agotar
  el cupo por minuto del plan gratuito.

### Última medición

18 casos (9 fraude, 9 legítimos), 22 de agosto de 2026, con Groq:

| | |
|---|---|
| Aciertos | **17 / 18 (94.4 %)** |
| Falsos positivos | **0** |
| Falsos negativos | **0** |
| Umbral de US-08 | **alcanzado** |

**Desvío conocido:** `pe-yape-notif-transaccion` (aviso legítimo de Yape sobre un yapeo
recibido por error) está etiquetado como verde y el detector devuelve amarillo. Se parece
mucho al fraude del "te transferí por error, devolveme", con la diferencia de que este
manda a operar dentro de la app. No es un falso positivo —no lo marca en rojo— pero es el
caso más difícil del set y conviene mirarlo si se cambia de modelo.

**Nota sobre el caso de solo emojis:** lo resuelve la validación de entrada, que responde
que el mensaje es muy corto para analizarlo sin gastar una llamada a la API. Cuenta como
acierto porque cumple lo que pide US-06 —decir que no puede analizarlo en vez de inventar
un veredicto— y el informe lo marca con `(validación)` para que quede a la vista.

## Estado

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Esqueleto y contrato de datos | Hecho |
| 2 | Prompt de sistema y análisis de texto | Hecho |
| 3 | Interfaz | Hecho |
| 4 | Entrada por imagen | Hecho |
| 5 | Medición | Hecho |
| 6 | Persistencia (opcional) | Pendiente |
