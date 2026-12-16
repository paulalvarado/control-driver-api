# 07 · UI/UX y animaciones

Se hereda **todo el sistema de animaciones de financial-control** (`financial-control-app/src/components/motion/variants.ts` y [su documento](https://github.com/paulalvarado/financial-control-app/blob/main/docs/ui-ux-y-animaciones.md)). Aquí se resume lo que se copia tal cual y lo que se agrega para el contexto de conducción.

## Principios

1. **Seguro al volante**: acciones de jornada y viaje con un toque, objetivos táctiles ≥ 56 px (más que los 44 px de financial-control), textos grandes, nada que requiera leer mucho.
2. **Animación con propósito**: orienta o confirma; nunca bloquea.
3. **Rápido antes que vistoso**: solo `transform` y `opacity`; máximo 400 ms en transiciones.
4. **Accesible**: contraste AA, `aria-label` en iconos, `prefers-reduced-motion` respetado.
5. **Oscuro por defecto**: se maneja de noche; el modo oscuro reduce el deslumbramiento.

## Lo que se reutiliza de financial-control

| Pieza | Archivo en financial-control | Uso en Control Driver |
|-------|------------------------------|-----------------------|
| Tokens de movimiento (`duracion`, `curva`, `resorte`) | `components/motion/variants.ts` | Igual |
| Transición direccional entre pestañas | `components/layout/AnimatedOutlet.tsx` | Igual |
| `LazyMotion` + `m.*` + `domMax` diferido, `MotionConfig reducedMotion="user"` | `app/providers.tsx`, `lib/motion-features.ts` | Igual |
| Montos que cuentan con `useSpring` | `components/motion/AnimatedMoney.tsx` | Ganancia, meta restante, saldo inDriver |
| Hoja inferior arrastrable | `components/ui/Sheet.tsx` | Terminar viaje, repostaje, alta rápida |
| Barra de progreso con `scaleX` | `components/ui/ProgressBar.tsx` | Deudas, tanque |
| Segmentados con `layoutId` | `components/ui/SegmentedControl.tsx` | Día / semana / mes |
| Barra inferior flotante con FAB | `components/layout/BottomNav.tsx` | Con otras pestañas (abajo) |
| Teclado numérico propio | `transactions/components/TransactionSheet.tsx` | Tarifa, monto de gasolina |
| Skeletons con shimmer CSS, toasts con "Deshacer", estados vacíos | `components/ui/*`, `components/shared/*` | Igual |
| Sacudida ante error, celebración con confeti al saldar deuda | `variants.ts` (`sacudida`), módulo de deudas | Igual + metas cumplidas |

## Animaciones nuevas

| Elemento | Animación |
|----------|-----------|
| **Anillos de meta** (día/semana/mes) | Tres arcos SVG concéntricos; el trazo crece con `pathLength` 0→progreso con spring. Al pasar 100 % el anillo da una vuelta extra con brillo y suena la vibración háptica |
| **Meta cumplida** | Confeti ligero cargado bajo demanda + check animado + monto extra contando hacia arriba |
| **Racha** | Llama/ícono que hace "pop" (`scale` con curva rebote) al sumar un día |
| **Botón Iniciar/Terminar jornada** | Botón grande que se transforma (`layout`) en la tarjeta de jornada activa; punto rojo con pulso CSS mientras se rastrea |
| **Iniciar/Terminar viaje** | El botón se expande en una barra superior fija con cronómetro y km (`layoutId` compartido); al terminar se convierte en la hoja de tarifa |
| **Cifras en vivo (km, cronómetro)** | Dígitos tipo odómetro: cada dígito se desliza verticalmente (`y` + `AnimatePresence` por dígito) con `tabular-nums` |
| **Marcador en el mapa** | Interpolación entre la posición anterior y la nueva durante el intervalo entre puntos (`animate()` de Motion sobre un valor que actualiza el marcador de MapLibre); rotación según el rumbo |
| **Resumen de viaje/jornada** | El recorrido se dibuja sobre el mapa (`line-gradient` animado de MapLibre o SVG con `pathLength`); luego las cifras aparecen escalonadas |
| **Tanque de gasolina** | Barra vertical que se llena con `scaleY`; al repostar, "sube" con spring y onda ligera |
| **Saldo inDriver bajo** | Tarjeta con borde en color `alerta` y una sacudida suave una sola vez |
| **Apartado para deudas** | Monto que "cae" en una alcancía con `y` + `opacity` al registrar el pago del día |

## Navegación propuesta

```
┌───────────────────────────────┐
│ ● Jornada 2:14 · 48.2 km   🔔 │  ← barra de jornada/viaje activo (solo si hay)
│                               │
│          contenido            │
│                               │
├───────────────────────────────┤
│  🏠     🚗     (＋)    💳    ⋯  │  ← barra inferior flotante + FAB
│ Inicio Jornada Nuevo Deudas Más│
└───────────────────────────────┘
```

- **Nuevo (+)** abre una hoja con accesos grandes: Gasto · Gasolina · Recarga inDriver · Viaje manual · Ingreso.
- **Más**: Mapa en vivo, Movimientos, Reportes, Vehículo, Metas, Cuentas, Ajustes.
- En escritorio (≥ 1024 px) la barra inferior pasa a lateral y el **mapa en vivo** ocupa la vista principal.
- URLs en español (`/jornada`, `/viajes/12`, `/gasolina`, `/deudas`, `/metas`), código y API en inglés (regla D-016 de financial-control).

## Diseño visual

- Base: **B · Noche** de financial-control (fondo `#0B0D12`, superficies `#151923`/`#1D2230`, Inter + Space Grotesk, utilidad `cifras` con `tabular-nums`).
- **Acento propio** para distinguir la app (pregunta abierta P-04): se propone elegir entre 2–3 propuestas antes de la fase 1, igual que se hizo en financial-control.
- Colores semánticos: ingreso/ganancia, gasto/costo, `alerta` (tanque o saldo bajo), `peligro`.
- Gráficas con las series validadas para daltonismo de financial-control (`serie-ingreso`, `serie-gasto`, `serie-neutra`).
- Estilo de mapa oscuro coherente con los tokens (estilo "dark" de OpenFreeMap ajustado).

## Reglas de rendimiento (Capacitor)

- Lo mismo que financial-control, y además:
- El mapa MapLibre se monta solo en las pantallas que lo usan y se desmonta al salir.
- Con la app en segundo plano (`App.addListener('appStateChange')`) se pausan las animaciones y el redibujado del mapa; el rastreo sigue en el servicio nativo.
- Vibración con `@capacitor/haptics` (en lugar de `navigator.vibrate`) al iniciar/terminar viaje, cumplir meta y guardar.
