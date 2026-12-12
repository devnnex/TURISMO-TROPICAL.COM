# Acceso público conectado

Entrada estable del repositorio: https://devnnex.github.io/TURISMO-TROPICAL.COM/

Actualmente esa entrada abre https://pulled-kiss-kick-particle.trycloudflare.com, donde frontend y gateway comparten origen HTTPS y sus cookies de sesión. El chat llega al workflow publicado de n8n y después a Apps Script. La interfaz publicada anteriormente en GitHub Pages no tenía ese gateway y mostraba la demostración; eso queda corregido con la redirección y el estado de conexión explícito.

## Límite de este acceso

El túnel es **temporal para pruebas conectadas**. Depende de este equipo, de Node, de n8n y del proceso cloudflared. Su dirección cambia si se crea otro túnel. Para atención permanente, configura un dominio/túnel administrado o un servidor con almacenamiento persistente; no se debe presentar este puente temporal como alojamiento de producción.

La URL pública está en `integration-config.js`. El origen autorizado está en `TT_PUBLIC_ORIGIN` del archivo privado `.env`. Al sustituir el túnel, actualiza ambos y publica el cambio en GitHub. Nunca subas `.env` o `.runtime`.

Cloudflare Quick Tunnels no soporta SSE. El cliente consulta cambios cada segundo mientras espera respuesta, sin solicitudes solapadas; luego reduce la frecuencia. Las reservas y avisos se distribuyen también por esta vía. La animación de escritura se realiza sobre la respuesta guardada y validada; no depende de SSE.

La app instalada y sus permisos pertenecen al origen HTTPS donde se instalan. Un dominio de producción estable evita tener que reinstalarla al reemplazar un túnel temporal.

Referencias: [límites de Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
