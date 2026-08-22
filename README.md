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
node scripts/medir.js
```

Recorre `data/casos.json`, llama al análisis y reporta aciertos, falsos positivos y falsos
negativos.

## Estado

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Esqueleto y contrato de datos | Hecho |
| 2 | Prompt de sistema y análisis de texto | Hecho |
| 3 | Interfaz | Pendiente |
| 4 | Entrada por imagen | Pendiente |
| 5 | Medición | Pendiente |
| 6 | Persistencia (opcional) | Pendiente |
