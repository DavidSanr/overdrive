# Torrents y ROMs

Dos pestañas nuevas sobre Overdrive. El debrid ya está en la app: las cuentas se configuran en
**Descargas → Servicios debrid** y la conversión automática de enlaces del catálogo sigue igual.

## Torrents

**Torrents** en la barra superior. Busca en el índice público de The Pirate Bay (categoría
PlayStation, solo releases marcadas PS4 o PS5) y ordena por semillas. Al elegir un resultado, el
magnet va a la cuenta debrid, que lo baja en sus servidores y devuelve un enlace directo; el
archivo más grande de la release es el que se encola. También se puede pegar un magnet a mano.

Fuentes: **Bitsearch** (la API que era de SolidTorrents; su marca de PS5 vale por sí sola) y **The Pirate Bay** como respaldo.

Overdrive no trae cliente de torrents: sin una cuenta configurada la pestaña lo dice y ofrece ir a
los servicios. Una release que la cuenta no pueda preparar se informa con el motivo del servicio,
y la cuenta se recorre en el orden en que la app ya confía: Real-Debrid, TorBox y Premiumize, cada
una solo si tiene clave guardada.

ext.to queda afuera por ahora: su página, su ruta de API y su dominio alterno responden "Just a moment" de Cloudflare (también a través de un proxy de lectura), que la consola no puede pasar.

## Captcha, cuando no queda otra

**Ajustes → Servicios → Servicio de captcha.** Vikingfile, Buzzheavier y Akirabox publican su enlace
con un Turnstile de Cloudflare que la consola no puede resolver, y TorBox los cubre; por eso el
captcha es el **último recurso**: sólo se pide cuando ningún servicio debrid puede con el enlace
(sin cuenta, host fuera de sus listas o archivo sobre el tope).

Se admiten 2Captcha y CapSolver con la clave del jugador (se guarda en `settings.json`, como las
debrid). Una resolución por descarga; el costo es del proveedor, no de la app. Sin clave, el host
sigue abriendo el navegador como siempre, y si el servicio tarda o rechaza se cae al navegador con
el motivo en `app.log`.

El flujo es el del propio sitio: se lee la página, se saca su `sitekey`, se compra el token y se
hace el mismo POST que hace su script, con `cf-turnstile-response`. El tamaño real se comprueba con
un HEAD del enlace publicado antes de encolarlo.

## ROMs

**ROMs** en la barra superior. Navega colecciones de Archive.org por consola (N64, PlayStation,
Super Nintendo, Game Boy, Game Boy Advance, Mega Drive) y guarda el juego en la carpeta que lee el
emulador:

| Plataforma | Carpeta |
| --- | --- |
| N64 | `/data/mupen64plus/roms` (o `/data/roms/n64`) |
| PlayStation | `/data/roms/ps1` |
| Super Nintendo | `/data/roms/snes` |
| Game Boy | `/data/roms/gb` |
| Game Boy Advance | `/data/roms/gba` |
| Mega Drive | `/data/roms/md` |

El zip de PS1 y el 7z de Mega Drive se descomprimen en el camino. Los metadatos de la colección se
cachean seis horas; la descarga en sí es un trabajo normal de la cola, con pausa, reanudación y
borrado. Un título recompilado (Conker, SM64, Banjo) quiere su propia ROM copiada dentro de su
carpeta: la pestaña guarda en la carpeta del emulador y el archivo se puede mover desde **Archivos**.

## Hosts fuera de la lista

**Ajustes → Descargas → Hosts fuera de la lista**, apagado por defecto. Con esto encendido, un
enlace se le ofrece igual a la cuenta aunque la lista del servicio no lo traiga, lo marque caído o
le ponga un tope de tamaño; si la cuenta lo rechaza, la descarga sigue su camino de siempre. Las
listas se actualizan a mano y van atrasadas respecto de los sitios, así que el intento suele ser
la diferencia entre convertir y abrir el navegador; apagado, esos hosts van derecho a su página.

Vikingfile, Buzzheavier y Akirabox se convierten siempre por TorBox (Real-Debrid no lista ninguno de los tres, as� que con cuenta de TorBox ni se intenta por ah�), con el ajuste encendido o
apagado, porque su página pide un captcha Turnstile que la consola no puede resolver. El tope por
archivo lo publica TorBox: 100 GB en Vikingfile, 200 GB en Buzzheavier y 20 GB en Akirabox
(diciembre de 2026). Sin cuenta de TorBox esos hosts siguen abriendo el navegador.

## DataNodes sin navegador

DataNodes publica el mismo formulario con cuenta atrás que FileKeeper (las dos corren el mismo
motor de descarga), así que el resolver nativo de FileKeeper lo atiende: cookie del selector,
espera de la cuenta atrás, POST del formulario y validación del archivo publicado del otro lado.
Cuando la página pone un captcha o un gateway responde 503, se sigue pidiendo el navegador como
antes.

## Archivos nuevos

- `app/state/torrent-search.js` y su test: la búsqueda en el índice y el filtro PlayStation.
- `app/state/torrent-download.js`: preparar el magnet con la cuenta y encolarlo.
- `app/state/roms.js` y su test: colecciones, filtro de extensiones, búsqueda sin acentos y carpeta
  destino.
- `app/state/try-unsupported.js`: el ajuste de hosts fuera de la lista.
- `app/torrents/TorrentsScreen.jsx` y `app/roms/RomsScreen.jsx`: las dos pestañas.

