# Para Daniela 💌

Página web interactiva (una sola pantalla, sin recargas) que lleva a Daniela desde una
apertura con agitado del teléfono hasta la gran pregunta, con dos botones: **Sí** y **No**.
La respuesta se envía a un backend que avisa por **Discord** a un canal privado.

La animación original de agitar y formar el círculo (`js/color-layers.js` y `js/shake.js`)
se conserva intacta.

---

## Estructura del repositorio

```
.
├─ docs/                     ← el sitio (esto es lo que publica GitHub Pages)
│  ├─ index.html
│  ├─ css/styles.css
│  └─ js/  (color-layers, shake, effects, ambient, main)
├─ backend/                  ← Cloudflare Worker (no se publica en Pages)
│  ├─ src/index.js
│  ├─ wrangler.toml
│  ├─ package.json
│  └─ .dev.vars.example
├─ .gitignore
└─ README.md
```

El webhook de Discord **nunca** está en el frontend: vive solo como secreto del Worker.

---

## 1. Publicar el frontend en GitHub Pages

1. Sube este repositorio a GitHub.
2. En el repo: **Settings → Pages**.
3. En *Source* elige **Deploy from a branch**, rama `main` y carpeta **/docs**.
4. Guarda. En unos minutos tu página estará en
   `https://TU-USUARIO.github.io/TU-REPO/`.

Todo el sitio es HTML/CSS/JS estático; no necesita compilación.

---

## 2. Crear el webhook de Discord (canal privado)

1. En Discord, abre el canal privado donde quieres recibir el aviso.
2. **Editar canal → Integraciones → Webhooks → Nuevo webhook**.
3. Cópialo (**Copiar URL del webhook**). Es un secreto: no lo compartas ni lo pongas
   en el HTML/CSS/JS.

---

## 3. Desplegar el backend (Cloudflare Workers, gratis)

```bash
cd backend
npm install

# Guarda el webhook como secreto (te lo pedirá por consola).
npx wrangler secret put DISCORD_WEBHOOK_URL

# Opcional pero recomendado: restringe el origen (CORS) a tu página.
# Edita wrangler.toml -> [vars] ALLOWED_ORIGIN = "https://TU-USUARIO.github.io"
# (puedes poner varios separados por coma)

npm run deploy
```

Al terminar, `wrangler` te dará la URL del Worker, del estilo
`https://parami-answers.TU-SUBDOMINIO.workers.dev`.

### Probar en local (opcional)

```bash
cd backend
copy .dev.vars.example .dev.vars   # y pega tu webhook real dentro
npm run dev                        # http://localhost:8787
```

---

## 4. Conectar el frontend con el backend

Abre `docs/js/main.js` y pon la URL del Worker:

```js
var CONFIG = {
  answerEndpoint: 'https://parami-answers.TU-SUBDOMINIO.workers.dev',
  ...
};
```

Si lo dejas vacío, la experiencia funciona igual: simplemente no se envía el aviso.

---

## Cómo funciona la respuesta

- Al pulsar **Sí** o **No** se detecta cuál se eligió.
- Se bloquean ambos botones de inmediato (**anti-doble-pulsación**): una sola respuesta
  por sesión, evita registros duplicados.
- Se envía por `POST` un JSON mínimo:

  ```json
  { "answer": "si", "eventId": "abc123", "answeredAt": "2026-12-11T18:30:00.000Z" }
  ```

- **Confirmación visual:** con «Sí» se dispara la celebración; con «No» aparece un
  mensaje de agradecimiento en la propia pregunta.
- El Worker **valida en el servidor** que `answer` sea exactamente `si` o `no`, añade la
  **fecha y hora** (la suya, y la del cliente si es válida) y publica un mensaje en el
  canal de Discord vía webhook.

---

## Seguridad

- El webhook se guarda como **variable de entorno (secreto)** del Worker; nunca se
  incluye en HTML, CSS ni JavaScript público.
- El servidor **valida** la respuesta y no acepta otros valores.
- CORS restringido a tu dominio de GitHub Pages (`ALLOWED_ORIGIN`).
- Solo se envían datos mínimos (respuesta, identificador del evento y marca de tiempo).
  **No se recopila información personal.**

> Nota: la protección anti-duplicados es del lado del cliente (botones bloqueados). Si
> quisieras una idempotencia estricta en el servidor, se puede añadir un almacenamiento
> KV de Cloudflare con el `eventId` como clave.
