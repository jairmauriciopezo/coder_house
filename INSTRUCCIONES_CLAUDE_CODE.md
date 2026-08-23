# Instrucciones para Claude Code

Este archivo es el brief de trabajo. Va en la raíz del repo junto a
`HISTORIAS_DE_USUARIO.md`.

---

## Antes de empezar (esto lo hace el autor, no Claude Code)

1. Crear el repo vacío en GitHub y clonarlo localmente.
2. Copiar `HISTORIAS_DE_USUARIO.md` y este archivo a la raíz del repo.
3. Tener a mano la API key de Groq (nunca se escribe en un archivo del repo,
   ni siquiera en `.env.example`, ni se pega en un chat).
4. Autenticar git localmente (`gh auth login` o llave SSH). Claude Code no puede
   configurar credenciales por vos.

---

## Prompt inicial para Claude Code

> Leé `HISTORIAS_DE_USUARIO.md` completo antes de escribir código. Es la especificación
> del proyecto y sus criterios de aceptación son la definición de terminado.
>
> Construí el proyecto siguiendo `INSTRUCCIONES_CLAUDE_CODE.md`. Trabajá por fases en el
> orden indicado y pará al final de cada fase para que yo revise antes de seguir.
> Empezá por la fase 1.

---

## Stack obligatorio

- **Frontend:** HTML + CSS + JavaScript puro. Sin React, sin build step, sin bundler,
  sin Tailwind, sin dependencias de UI.
- **Backend:** una única función serverless en `/api/analizar` (formato Vercel Functions,
  Node.js).
- **Modelos:** API de Groq, llamada por REST con `fetch`, sin SDK ni dependencias.
  Texto: `openai/gpt-oss-120b`. Capturas: `qwen/qwen3.6-27b`, que es el único modelo del
  catálogo que lee imágenes. Los nombres van en dos constantes al principio de
  `api/analizar.js`, fáciles de cambiar.
- **Hosting:** Vercel, plan gratuito.
- **Persistencia (solo si se llega a US-07):** Vercel KV. No agregar una base relacional.

**No agregues dependencias que no estén en esta lista.** Si creés que algo hace falta,
proponelo y esperá respuesta; no lo instales por tu cuenta.

---

## Estructura de archivos esperada

```
/
├─ index.html              pantalla única (markup + estilos + lógica de UI)
├─ api/
│  └─ analizar.js          función serverless: recibe texto o imagen, llama a la API
├─ data/
│  ├─ entidades.json       canales oficiales — LO CARGA EL AUTOR A MANO
│  └─ casos.json           set etiquetado de prueba — LO CARGA EL AUTOR A MANO
├─ scripts/
│  └─ medir.js             corre casos.json y reporta la precisión (US-08)
├─ HISTORIAS_DE_USUARIO.md
├─ INSTRUCCIONES_CLAUDE_CODE.md
└─ README.md
```

---

## Fases de trabajo

Al terminar cada fase: commit, push, y un resumen de qué quedó hecho y qué falta.
No arranques la fase siguiente sin confirmación.

### Fase 1 — Esqueleto y contrato de datos
- Estructura de archivos, `.gitignore`, `README.md` breve.
- `api/analizar.js` funcionando con una respuesta simulada (sin llamar todavía a la API):
  define y documenta el contrato JSON de entrada y salida.
- Plantillas vacías y comentadas de `entidades.json` y `casos.json`, con un ejemplo de
  la estructura esperada en cada una.

### Fase 2 — Prompt de sistema y análisis de texto
- Prompt de sistema en un archivo aparte, no incrustado entre la lógica.
- Debe cubrir las 8 señales de la especificación, la regla de calibración, el contraste
  contra `entidades.json` (US-03) y la salida en JSON estricto.
- Conexión real con la API. Parseo defensivo: si la respuesta no es JSON válido,
  se maneja el error sin romper.
- Cubre US-01 y US-03.

### Fase 3 — Interfaz
- Pantalla única: campo de texto, campos opcionales de remitente y canal, botón,
  tarjeta de resultado con semáforo, señales, recomendación y advertencia de límite.
- Ejemplos precargados (US-04), responsive desde 360 px (US-05), manejo de casos borde
  y errores (US-06).
- Cubre US-02, US-04, US-05 y US-06.

### Fase 4 — Entrada por imagen
- Botón de subida, vista previa, redimensionado en el navegador antes de enviar.
- La imagen se manda a la API como `image_url` con un `data:` en base64.
  **No uses librerías de OCR.**
- La imagen no se persiste en ningún lado.
- Cubre US-09.

### Fase 5 — Medición
- `scripts/medir.js`: recorre `casos.json`, llama al análisis, e imprime aciertos,
  falsos positivos, falsos negativos y la lista de casos fallados con su texto.
- Cubre US-08.

### Fase 6 — Persistencia *(solo si se confirma explícitamente)*
- Normalización del texto, hash, conteo de apariciones y fecha del primer registro.
- Cubre US-07.

---

## Reglas que no se negocian

**Seguridad de la API key.** La key vive únicamente en una variable de entorno
(`GROQ_API_KEY`), leída del lado del servidor. Nunca en `index.html`, nunca en un
archivo versionado, nunca en un ejemplo del README, nunca pegada en un chat.
`.env` va en `.gitignore` desde el primer commit. Si una clave se expone alguna vez,
se revoca y se genera otra: no alcanza con borrarla de donde quedó.

**Datos que no se guardan.** No se persisten imágenes, ni texto crudo de mensajes, ni
nada que identifique a una persona. Si se implementa US-07, solo la versión normalizada.

**No inventes contenido de `entidades.json`.** Los dominios y números oficiales los carga
el autor verificándolos contra fuentes oficiales. Si el archivo está vacío, el sistema
debe funcionar igual y responder que no tiene registrado el canal oficial de esa entidad.
Un dominio inventado hace que el detector apruebe justo lo que debería marcar en rojo.

**Nada fuera de alcance.** Si se te ocurre una funcionalidad que no está en las historias,
anotala en el resumen de la fase. No la implementes.

**Idioma.** Todo el texto visible para el usuario, en español neutro. Comentarios de código
y nombres de variables, también en español.

**Tono de la interfaz.** El usuario puede ser una persona mayor y asustada. Frases cortas,
sin jerga técnica, sin alarmismo. El resultado orienta, no sentencia.

---

## Git

- Rama de trabajo `main`, salvo indicación contraria.
- Un commit por fase, con mensaje descriptivo en español
  (ej. `Fase 3: interfaz completa con ejemplos y responsive`).
- Push al final de cada fase, después del resumen.
- No hagas force push, no reescribas historia, no borres ramas.
- Antes del primer commit, verificá que `.gitignore` cubra `.env`, `node_modules` y
  cualquier archivo con credenciales.

---

## Definición de terminado

El proyecto está listo cuando:

1. Todos los criterios de US-01 a US-06, US-08 y US-09 están tildados y verificados a mano.
2. `scripts/medir.js` corre y alcanza el umbral de US-08.
3. El sitio está desplegado en Vercel y funciona desde un celular real con datos móviles.
4. El repo no contiene ninguna credencial.
