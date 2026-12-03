/**
 * Canal en memoria para el tiempo real (SSE). La API corre en un solo proceso, así que basta un
 * EventEmitter: los módulos publican y cada conexión SSE abierta se suscribe.
 *
 * Cada usuario tiene su propio canal (`u:<id>`): la posición de un conductor solo llega a las
 * pantallas abiertas con su misma sesión.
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
// Cada pestaña abierta con el mapa es un suscriptor; el límite es por canal (por usuario).
emisor.setMaxListeners(50);

/** Nombre del canal de un usuario. */
const canal = (uid: number) => `u:${uid}`;

/** Publica un evento para las conexiones en vivo del usuario. */
export function publicar(uid: number, evento: EventoEnVivo) {
  emisor.emit(canal(uid), evento);
}

/**
 * Se suscribe a los eventos en vivo de un usuario.
 *
 * @returns Función para cancelar la suscripción (al cerrarse la conexión).
 */
export function suscribir(uid: number, alRecibir: (evento: EventoEnVivo) => void) {
  emisor.on(canal(uid), alRecibir);
  return () => {
    emisor.off(canal(uid), alRecibir);
  };
}
