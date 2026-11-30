import { Linking } from 'react-native';
import { ErrorApi } from './api';
import { avisar } from './aviso';
import * as Location from 'expo-location';

export const llamar911 = () => Linking.openURL('tel:911');

/** Ubicación actual de alta precisión, o null si la persona no dio permiso (ya se le avisó). */
export async function ubicacionActual(): Promise<{ lat: number; lng: number; precisionMetros?: number } | null> {
  const permiso = await Location.requestForegroundPermissionsAsync();
  if (!permiso.granted) {
    avisar('Ubicación necesaria', 'Sin tu ubicación no podemos enviar una unidad. Puedes llamar al 911.', [
      { text: 'Llamar al 911', onPress: llamar911 },
      { text: 'Cerrar' },
    ]);
    return null;
  }
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { lat: pos.coords.latitude, lng: pos.coords.longitude, precisionMetros: pos.coords.accuracy ?? undefined };
}

/** Aviso de reporte no enviado: muestra el mensaje del API en español (p. ej. el límite por hora) si lo trae. */
export function avisarFallo(err?: unknown) {
  const mensaje = err instanceof ErrorApi && err.message !== err.codigo ? err.message : 'Intenta de nuevo o llama al 911.';
  avisar('No se envió el reporte', mensaje, [
    { text: 'Llamar al 911', onPress: llamar911 },
    { text: 'Cerrar' },
  ]);
}
