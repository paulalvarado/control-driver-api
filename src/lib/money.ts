/**
 * Formato de montos para textos generados por la API (notificaciones). Los montos se guardan y
 * viajan siempre en centavos enteros; esto solo los convierte a texto legible.
 */

const formato = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/**
 * Centavos → texto: `formatearDinero(18500)` → `"$185.00"`.
 */
export function formatearDinero(centavos: number): string {
  return formato.format(centavos / 100);
}
