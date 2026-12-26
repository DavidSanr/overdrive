# Torrents y ROMs

Dos pestañas nuevas sobre Overdrive. El debrid ya está en la app: las cuentas se configuran en
**Descargas → Servicios debrid** y la conversión automática de enlaces del catálogo sigue igual.

## Torrents

**Torrents** en la barra superior. Busca en el índice público de The Pirate Bay (categoría
PlayStation, solo releases marcadas PS4 o PS5) y ordena por semillas. Al elegir un resultado, el
magnet va a la cuenta debrid, que lo baja en sus servidores y devuelve un enlace directo; el
archivo más grande de la release es el que se encola. También se puede pegar un magnet a mano.

Overdrive no trae cliente de torrents: sin una cuenta configurada la pestaña lo dice y ofrece ir a
los servicios. Una release que la cuenta no pueda preparar se informa con el motivo del servicio,
y la cuenta se recorre en el orden en que la app ya confía: Real-Debrid, TorBox y Premiumize, cada
una solo si tiene clave guardada.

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

## Archivos nuevos

- `app/state/torrent-search.js` y su test: la búsqueda en el índice y el filtro PlayStation.
- `app/state/torrent-download.js`: preparar el magnet con la cuenta y encolarlo.
- `app/state/roms.js` y su test: colecciones, filtro de extensiones, búsqueda sin acentos y carpeta
  destino.
- `app/torrents/TorrentsScreen.jsx` y `app/roms/RomsScreen.jsx`: las dos pestañas.
