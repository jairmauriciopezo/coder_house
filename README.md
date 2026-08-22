# Detector de mensajes fraudulentos

Pegá el texto de un mensaje sospechoso (WhatsApp o SMS) o subí una captura de pantalla,
y obtené un veredicto de riesgo con las señales concretas que delatan el fraude y una
recomendación de qué hacer.

**Límite del producto:** analiza el contenido del mensaje y lo contrasta contra una lista
curada de canales oficiales. **No verifica la identidad real de quien lo envió.**

Proyecto del desafío final de CoderCup T1.

## Estructura

```
/
├─ index.html              pantalla única (markup + estilos + lógica de UI)
├─ api/
│  ├─ analizar.js          función serverless: recibe texto o imagen, llama a la API
│  └─ _prompt-sistema.js   prompt de sistema del detector (no es una ruta)
├─ data/
│  ├─ entidades.json       canales oficiales — lo carga el autor a mano
│  └─ casos.json           set etiquetado de prueba — lo carga el autor a mano
├─ scripts/
│  └─ medir.js             corre casos.json y reporta la precisión (US-08)
├─ HISTORIAS_DE_USUARIO.md especificación y criterios de aceptación
└─ INSTRUCCIONES_CLAUDE_CODE.md brief de trabajo
```

## Stack

HTML, CSS y JavaScript puro, sin build step ni dependencias de UI. Una única función
serverless en `/api/analizar` (Vercel Functions, Node.js). Modelo: API de Gemini,
llamada por REST con `fetch`, sin SDK. Hosting: Vercel.

El proyecto no tiene ninguna dependencia instalada.

## Configuración

La clave de la API vive únicamente en una variable de entorno, leída del lado del
servidor. Nunca en un archivo versionado.

```bash
GEMINI_API_KEY=...
```

Se saca de [Google AI Studio](https://aistudio.google.com/apikey). En local, copiá
`.env.example` a `.env` y completá el valor. En Vercel, cargala como variable de entorno
del proyecto.

## Desarrollo local

```bash
npx vercel dev
```

## Medir la precisión

```bash
node --env-file=.env scripts/medir.js
```

Recorre `data/casos.json`, llama al análisis y reporta aciertos, falsos positivos y falsos
negativos, más el detalle de los casos que falló.

Opciones:

- `--repeticiones 3` corre cada caso varias veces y marca los que cambian de veredicto
  entre corridas. Sirve para encontrar casos inestables antes de una demostración.
- `--caso <id>` mide un solo caso.

### Última medición

18 casos (9 fraude, 9 legítimos), 22 de agosto de 2026:

| | |
|---|---|
| Aciertos | **17 / 18 (94.4 %)** |
| Falsos positivos | **0** |
| Falsos negativos | **0** |
| Umbral de US-08 | **alcanzado** |

**Desvío conocido:** `edge-us06-solo-enlace-sospechoso` (un enlace acortado sin nada de
texto) está etiquetado como amarillo y el detector devuelve rojo. Es un mensaje
fraudulento, así que el detector erra hacia la cautela: no es un falso positivo. Se dejó
así a propósito.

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
