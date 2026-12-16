# Control Driver — Documentación general

Base de conocimientos de **Control Driver**: una app para conductores (multiusuario por invitación: un administrador y varios conductores, cada uno con sus propios datos; D-033) para llevar el control del trabajo como conductor particular en **inDriver**: ingresos por viaje, gasolina repostada y consumida, recargas de la billetera de inDriver, gastos personales del día y deudas, todo guiado por **metas diarias, semanales y mensuales**, con **rastreo de ubicación en tiempo real**.

Toma como base técnica y visual la app [financial-control](https://github.com/paulalvarado/financial-control-api/blob/main/docs/general/README.md): mismo stack, mismo sistema de animaciones, mismo esquema de despliegue en Dokploy y de dominios en Cloudflare. Lo nuevo es el **shell nativo de Android** (Capacitor), que hace falta para el rastreo en segundo plano (ver [04 · Rastreo en tiempo real](04-rastreo-en-tiempo-real.md)).

## Repositorios

| Repositorio | Contenido |
|-------------|-----------|
| [control-driver-api](https://github.com/paulalvarado/control-driver-api) | API REST (Node 24 + Hono + Drizzle + SQLite), en Docker. Aquí vive esta documentación general. |
| [control-driver-app](https://github.com/paulalvarado/control-driver-app) | App PWA (React + Vite + Tailwind + Motion) y shell nativo de Android con Capacitor. |

## Índice

| # | Documento | Contenido |
|---|-----------|-----------|
| 01 | [Visión y alcance](01-vision-y-alcance.md) | Qué hace la app, para quién y qué queda fuera |
| 02 | [Stack tecnológico](02-stack-tecnologico.md) | Tecnologías heredadas de financial-control y las nuevas |
| 03 | [Arquitectura](03-arquitectura.md) | Componentes, flujos y comunicación |
| 04 | [Rastreo en tiempo real](04-rastreo-en-tiempo-real.md) | Por qué nativo, opciones evaluadas y recomendación |
| 05 | [Módulos funcionales](05-modulos-funcionales.md) | Metas, jornadas y viajes, gasolina, inDriver, gastos, deudas |
| 06 | [Modelo de datos](06-modelo-de-datos.md) | Entidades, campos y reglas de unidades |
| 07 | [UI/UX y animaciones](07-ui-ux-y-animaciones.md) | Sistema de animaciones (Motion) y pantallas |
| 08 | [Seguridad y autenticación](08-seguridad-y-autenticacion.md) | Login, sesión, privacidad de la ubicación |
| 09 | [Entorno y despliegue](09-entorno-y-despliegue.md) | `.env`, Docker, Dokploy, dominios, APK |
| 10 | [Roadmap](10-roadmap.md) | Fases y checklist |
| 11 | [Bitácora y decisiones](11-bitacora-y-decisiones.md) | Decisiones iniciales y preguntas abiertas |

## Cómo mantener esta documentación

- Lo **transversal** (negocio, modelo de datos, rastreo, despliegue) vive aquí, en `docs/general/` de la API.
- Lo **específico de implementación** (carpetas, comandos, convenciones) vive en el `docs/` de cada repo.
- Cada avance o decisión se anota en la [bitácora](11-bitacora-y-decisiones.md) y se marca en el [roadmap](10-roadmap.md).
