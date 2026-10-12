/**
 * Answer the device when it asks for the phone's location
 * (`core_service.get_location_request`), using the browser's geolocation.
 *
 * Positions use Garmin "semicircles": 2^31 semicircles = 180 degrees.
 */
import { toGarminTime } from '../protocol/gfdi/currentTime';
import type { SmartMessage } from '../protocol/smartProto';
import type { GfdiSession } from '../session/gfdiSession';

export function degreesToSemicircles(degrees: number): number {
  return Math.round((degrees * 2 ** 31) / 180);
}

export function semicirclesToDegrees(semicircles: number): number {
  return (semicircles * 180) / 2 ** 31;
}

export interface Position {
  latitude: number;
  longitude: number;
  altitude?: number | null;
  accuracy?: number;
  speed?: number | null;
  heading?: number | null;
  timestamp: number;
}

export function buildLocationResponse(position: Position | null): SmartMessage {
  if (!position) {
    return { core_service: { get_location_response: { status: 'NO_VALID_LOCATION' } } };
  }
  const locationData: Record<string, unknown> = {
    position: { lat: degreesToSemicircles(position.latitude), lon: degreesToSemicircles(position.longitude) },
    timestamp: toGarminTime(new Date(position.timestamp)),
    datatype: 'GENERAL_LOCATION',
  };
  if (position.altitude != null) locationData.altitude = position.altitude;
  if (position.accuracy != null) locationData.horizontal_accuracy = position.accuracy;
  if (position.speed != null) locationData.speed = position.speed;
  if (position.heading != null) locationData.course = position.heading;
  return { core_service: { get_location_response: { status: 'OK', location_data: locationData } } };
}

/** Read the browser's position, or null if it's unavailable or refused. */
export function browserPosition(timeoutMs = 10_000): Promise<Position | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) =>
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
          altitude: coords.altitude,
          accuracy: coords.accuracy,
          speed: coords.speed,
          heading: coords.heading,
          timestamp,
        }),
      () => resolve(null),
      { timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}

/** Wire the responder into a session. Returns a function that removes it. */
export function answerLocationRequests(
  session: GfdiSession,
  getPosition: () => Promise<Position | null> = browserPosition,
): () => void {
  return session.on('protobufRequest', (request) => {
    if (!request.message.core_service?.get_location_request) return;
    getPosition()
      .then((position) => request.respond(buildLocationResponse(position)))
      .catch((error: Error) => session.emit('error', error));
  });
}
