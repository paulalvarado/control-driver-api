# 01 · Visión y alcance

## Objetivo

Saber, **cada día**, si trabajar como conductor está dejando dinero de verdad. La app responde cuatro preguntas:

1. **¿Cuánto me falta para la meta de hoy?** (y de la semana y del mes)
2. **¿Cuánto gané de verdad?** Ingresos de viajes menos gasolina, recargas o comisiones de inDriver y gastos del día.
3. **¿Cuánta gasolina tengo y cuánto me cuesta cada kilómetro?**
4. **¿Qué deudas vienen y cuánto tengo que apartar cada día para pagarlas?**

## Usuario

- **Varios conductores** (desde D-033). Cada uno ve solo sus propios datos: cuentas, viajes, gasolina, metas, deudas, ubicación y avisos.
- **Administrador** (usuario 1, el conductor original): además de conducir, invita conductores con códigos de un solo uso, los activa o desactiva y les restablece la contraseña. No ve los datos de los conductores (D-034).
- Registro solo con **código de invitación**; no hay registro abierto ni recuperación de contraseña por correo.
- Uso principal: **teléfono Android dentro del vehículo**, con la pantalla bloqueada buena parte del tiempo.

## Principios del producto

1. **Una mano, un toque.** Iniciar o terminar un viaje y registrar un gasto debe tomar un toque o dos. Botones grandes, nada de formularios largos mientras se conduce.
2. **La meta manda.** La pantalla de inicio gira alrededor del progreso de la meta del día (anillos animados), no de una lista de movimientos.
3. **Números reales.** La ganancia se calcula descontando el costo de la gasolina por kilómetro y lo que se va en inDriver. Nada de ingresos brutos que engañan.
4. **El rastreo no estorba.** Corre en segundo plano con una notificación fija de Android; si se pierde la señal, guarda los puntos y los envía después.
5. **Amigable y vivo.** Mismo sistema de animaciones de financial-control (Motion): transiciones, hojas inferiores, montos que cuentan y celebraciones al cumplir metas.
6. **Ligero y veloz.** Tanto en desarrollo como en producción, y cuidando la batería del teléfono.

## Alcance

| Módulo | Descripción | Fase |
|--------|-------------|------|
| Autenticación | Login del administrador con credenciales del `.env` | 1 |
| Cuentas | Efectivo, banco, billetera de inDriver | 1 |
| Movimientos | Ingresos, gastos y transferencias; gastos personales del día (alimentación, etc.) | 2 |
| Metas | Meta diaria, semanal y mensual; meta diaria dinámica que se ajusta según el avance del mes | 2 |
| Vehículo y gasolina | Repostajes, rendimiento real (km/galón), nivel estimado del tanque, costo por km | 3 |
| Jornadas y viajes | Iniciar/terminar jornada y viaje; tarifa, forma de pago, comisión, km recorridos y km en vacío | 3 |
| Rastreo en tiempo real | Ubicación en segundo plano (Android nativo), mapa en vivo, recorrido de cada viaje | 3 |
| inDriver | Recargas de saldo, comisiones consumidas, saldo estimado y alerta de saldo bajo | 3 |
| Deudas | Deudas con fecha de pago recurrente hasta saldarlas; apartado diario sugerido | 4 |
| Notificaciones push | Meta del día, cuota por vencer, saldo de inDriver bajo, tanque bajo | 4 |
| Reportes | Ganancia por hora, por km y por día de la semana; consumo de gasolina; exportación CSV | 5 |

## Fuera de alcance

- Integración automática con inDriver: inDriver **no ofrece una API pública** para conductores. Los viajes, tarifas y recargas se registran desde la app (rápido, con valores por defecto), no se leen de inDriver.
- Múltiples usuarios, flotas o compartir la ubicación con terceros.
- iOS en la primera versión (ver [11 · Bitácora](11-bitacora-y-decisiones.md), preguntas abiertas).
- Publicación en Google Play: la app se instala como APK propio (uso personal). Ver [09 · Entorno y despliegue](09-entorno-y-despliegue.md).
- Navegación paso a paso: para eso se sigue usando la app de inDriver, Waze o Google Maps.
