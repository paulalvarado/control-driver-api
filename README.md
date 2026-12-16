# Control Driver — API

API de **Control Driver**, una app para conductores de plataformas como inDriver. Responde cada día si conducir está dejando dinero de verdad: ganancia neta por viaje (descontando gasolina por kilómetro, comisiones y gastos), metas diarias, semanales y mensuales, deudas por pagar y rastreo de la jornada en tiempo real.

La app web y Android está en [control-driver-app](https://github.com/paulalvarado/control-driver-app).

## Qué hace

- **Jornadas y viajes:** tarifa, forma de pago, comisión, km con pasajero y km en vacío.
- **Metas:** diaria, semanal y mensual, con una meta diaria que se ajusta al avance del mes.
- **Gasolina:** repostajes, rendimiento real (km/galón), nivel estimado del tanque y costo por kilómetro.
- **Rastreo en tiempo real:** recibe lotes de puntos GPS del teléfono y los publica en un mapa en vivo.
- **Deudas:** cuotas recurrentes hasta saldarlas y cuánto apartar cada día para pagarlas.
- **Avisos push** (Firebase Cloud Messaging): meta del día, cuota por vencer, saldo bajo en la billetera de inDriver y tanque bajo.
- **Reportes:** ganancia por hora, por km y por día de la semana, y exportación CSV.
- **Multiusuario por invitación:** un administrador invita conductores con códigos de un solo uso; cada conductor ve solo sus datos.

## Detalles técnicos

- **Lotes de ubicación idempotentes:** cada punto lleva un `client_id`, así que reenviar un lote tras perder señal no duplica nada.
- **Recorridos:** filtro de ruido GPS, simplificación de la ruta y codificación como polyline para guardar y dibujar cada viaje.
- **Mapa en vivo por SSE** con latido cada 25 s, para que el proxy de Cloudflare no corte la conexión.
- **Unidades enteras** en toda la base (centavos, metros, mililitros, coordenadas × 10⁷): sin errores de redondeo con dinero ni distancias.
- **Saldos calculados desde los movimientos**, nunca guardados.
- **Seguridad:** contraseñas con Argon2id, sesión en cookie `HttpOnly`, verificación de `Origin` y límite de intentos en el login.
- **Jobs programados** (Croner, con zona horaria y sin ejecuciones superpuestas): avisos diarios y frecuentes, purga de puntos GPS antiguos y respaldo diario con `VACUUM INTO`.

## Stack

Node.js 24 · TypeScript · Hono · Zod · Drizzle ORM · SQLite (better-sqlite3, WAL) · Croner · Firebase Admin (FCM) · Vitest · Biome · Docker

## Correr en local

Todo corre dentro de Docker. Crea un `.env` en la raíz con las variables descritas en [docs/README.md](docs/README.md) y luego:

```bash
docker compose up --build --watch                            # API en http://localhost:3000
docker compose run --rm api npm test                         # pruebas
docker compose run --rm api sh -c "npm run typecheck && npm run lint"
```

Las migraciones y los datos iniciales se aplican solos al arrancar.

## Documentación

- [Documentación general](docs/general/README.md): visión, arquitectura, rastreo en tiempo real, modelo de datos, seguridad, despliegue, roadmap y bitácora de decisiones.
- [Documentación de la API](docs/README.md): estructura, comandos y convenciones.

## Despliegue

Dokploy en un VPS propio: imagen Docker multi-etapa, volumen persistente para SQLite y despliegue automático en cada push a `main`.
