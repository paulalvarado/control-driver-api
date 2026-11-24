/**
 * Canal en memoria para el tiempo real (SSE). La API corre en un solo proceso, así que basta un
 * EventEmitter: los módulos publican y cada conexión SSE abierta se suscribe.
 */
import { EventEmitter } from 'node:events';

/** Eventos que se envían al mapa en vivo. */
export type EventoEnVivo =
  | {
      tipo: 'position';
      datos: {
        latE7: number;
        lngE7: number;
        recordedAt: string;
        speedCms: number | null;
        bearingDeg: number | null;
        accuracyM: number;
      };
    }
  | { tipo: 'shift'; datos: { clientId: string; estado: 'started' | 'ended'; distanceM: number } }
  | { tipo: 'trip'; datos: { clientId: string; estado: 'started' | 'completed' | 'cancelled' } };

const emisor = new EventEmitter();
// Cada pestaña abierta con el mapa es un suscriptor; un solo usuario no abrirá cientos.
emisor.setMaxListeners(50);

/** Publica un evento para todas las conexiones en vivo. */
export function publicar(evento: EventoEnVivo) {
  emisor.emit('evento', evento);
}

/**
 * Se suscribe a los eventos en vivo.
 *
 * @returns Función para cancelar la suscripción (al cerrarse la conexión).
 */
export function suscribir(alRecibir: (evento: EventoEnVivo) => void) {
  emisor.on('evento', alRecibir);
  return () => {
    emisor.off('evento', alRecibir);
  };
}
