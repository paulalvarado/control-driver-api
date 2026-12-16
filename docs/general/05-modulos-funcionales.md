# 05 · Módulos funcionales

## Conceptos base

| Concepto | Definición |
|----------|-----------|
| **Ingreso bruto** | Suma de tarifas cobradas en viajes (más otros ingresos marcados como "de trabajo") |
| **Costo operativo** | Gasolina consumida + comisiones de inDriver + otros gastos del vehículo (lavado, aceite, parqueo, peajes) |
| **Ganancia neta de trabajo** | Ingreso bruto − costo operativo |
| **Gastos personales** | Alimentación, salud, etc. No son del trabajo, pero restan a lo que queda libre |
| **Disponible del día** | Ganancia neta − gastos personales − apartado para deudas |

**Decisión (D-015):** ganancias y metas cuentan **solo la ganancia neta** (lo que queda). Los gastos personales se muestran aparte y no la cambian. Cada categoría se marca como *del trabajo* o *personal* desde la app.

---

## 1. Metas (diaria, semanal, mensual)

### Configuración
- **Meta mensual** en dinero (p. ej. $900 de ganancia neta).
- **Días de trabajo** de la semana (p. ej. lunes a sábado) y días libres puntuales (feriados, días de descanso).
- **Semana** de lunes a domingo (configurable).
- Opcional: fijar a mano la meta semanal o la diaria; si no, se calculan.

### Cálculo automático (meta dinámica)
```
meta_diaria_base   = meta_mensual / días_de_trabajo_del_mes
meta_semanal       = meta_diaria_base × días_de_trabajo_de_la_semana

restante_del_mes   = meta_mensual − ganancia_acumulada_del_mes
días_restantes     = días de trabajo desde hoy hasta fin de mes (incluye hoy)
meta_de_hoy        = max(0, restante_del_mes / días_restantes)
```
- Si vas adelantado, la meta de hoy baja; si vas atrasado, sube. Se muestran las dos: **meta base** y **meta ajustada**.
- La meta de hoy se "congela" al iniciar el día (para que no cambie mientras trabajas) y se recalcula al cierre.

### Componentes sugeridos de la meta
Al configurar, la app propone una meta mensual sumando:
- Cuotas de deudas del mes (ver módulo 6).
- Promedio de gastos personales y fijos de los últimos 3 meses.
- Ahorro deseado.

### Progreso y motivación
- **Tres anillos** (día, semana, mes) en el inicio, al estilo de anillos de actividad.
- **Racha**: días de trabajo seguidos cumpliendo la meta.
- Al cumplir: celebración (confeti ligero + vibración) y push "¡Meta de hoy cumplida! +$4.20 extra".
- Avisos: a la hora configurada, "Te faltan $12.50 para la meta de hoy (≈ 2 viajes)", usando el promedio por viaje del día.
- Indicadores: **ganancia por hora** de jornada, **ganancia por km** y **viajes que faltan** estimados.

---

## 2. Jornadas y viajes

### Jornada (`shift`)
- Inicio y fin, km totales (GPS), horas trabajadas, viajes realizados.
- Al terminar: resumen animado (recorrido dibujado en el mapa, km, gasolina estimada, ganancia neta, comparación con la meta).

### Viaje (`trip`)
| Dato | Origen |
|------|--------|
| Inicio / fin | Botones **Iniciar viaje** / **Terminar viaje** |
| Distancia y duración | GPS entre inicio y fin |
| Zona de origen y destino | Geocodificación inversa opcional |
| Tarifa cobrada | Teclado numérico al terminar |
| Forma de pago | Efectivo (por defecto) o transferencia |
| Comisión de inDriver | Sugerida con el % configurado; editable |
| Plataforma | inDriver (por defecto) · particular · otra |
| Costo de gasolina | Calculado: distancia × costo por km vigente |
| Ganancia del viaje | Tarifa − comisión − gasolina |

- Si se olvida iniciar el viaje, se puede registrar **a mano** después (tarifa y, opcional, distancia estimada).
- Km en vacío de la jornada = km totales − km de viajes. Es un indicador clave: cuánto se gasta buscando pasaje.

---

## 3. Vehículo y gasolina

### Vehículo
- Nombre, tipo de combustible (regular, especial, diésel), capacidad del tanque, rendimiento inicial estimado (km/galón).
- Odómetro inicial (opcional).
- Un vehículo activo (la tabla admite más por si cambia de carro).

### Repostaje (`refuel`)
- Fecha, monto pagado, precio por galón (se recuerda el último), galones (se calculan si se dan monto y precio), **tanque lleno sí/no**, odómetro opcional, gasolinera opcional.
- Crea el gasto en la categoría **Gasolina** contra la cuenta con que se pagó.

### Rendimiento real (método tanque lleno a tanque lleno)
```
km_entre_llenados  = km GPS (u odómetro, si se registró) entre dos repostajes "tanque lleno"
galones_usados     = galones de todos los repostajes después del primer lleno, hasta el segundo inclusive
rendimiento_real   = km_entre_llenados / galones_usados        (km/galón)
```
- Se usa el promedio móvil de los últimos 3 ciclos; mientras no haya ciclos, el rendimiento estimado del vehículo.

### Consumo y costo
```
costo_por_galón    = promedio ponderado del precio de lo que hay en el tanque
costo_por_km       = costo_por_galón / rendimiento_real
gasolina_de_viaje  = distancia_viaje / rendimiento_real           (galones)
costo_de_viaje     = distancia_viaje × costo_por_km
```

### Nivel estimado del tanque
```
nivel = galones del último lleno + repostajes posteriores − km recorridos desde entonces / rendimiento_real
```
- Barra de combustible animada en el inicio; aviso cuando baje de ¼ (configurable).
- Botón "Ajustar nivel" (el usuario dice "medio tanque") para corregir la estimación.

---

## 4. inDriver: recargas y comisiones

inDriver descuenta su comisión del **saldo** que el conductor recarga. Se modela con una cuenta tipo **billetera de plataforma**:

| Acción | Cómo se registra |
|--------|-----------------|
| **Recargar saldo** | Transferencia desde efectivo o banco → billetera inDriver (+ comisión de la recarga, si la hay, como gasto) |
| **Comisión de un viaje** | Gasto en la categoría **Comisión inDriver** desde la billetera |
| **Arqueo de saldo** | El usuario escribe el saldo que muestra inDriver; la diferencia con lo calculado se registra como "Comisión inDriver (ajuste)" |

- Con el arqueo no es obligatorio poner la comisión de cada viaje: basta con actualizar el saldo de vez en cuando y la app reparte la diferencia.
- Reportes: **recargas del periodo** (dinero que salió del bolsillo) y **comisiones consumidas** (costo real del trabajo), por día, semana y mes.
- Aviso de **saldo bajo** (umbral configurable) y estimación de "te alcanza para ≈ N viajes".
- Se deja preparado para otras plataformas (otra billetera por plataforma) sin cambiar el modelo.

---

## 5. Gastos personales y movimientos

- Igual que financial-control: ingresos, gastos y transferencias entre cuentas (efectivo, banco, billetera inDriver).
- **Alta rápida** desde el FAB: monto → categoría → guardar. Categorías sembradas: Alimentación, Bebidas/snacks, Salud, Hogar, Teléfono/datos, Entretenimiento, Otros.
- Categorías del vehículo (cuentan como costo operativo): Gasolina, Comisión inDriver, Mantenimiento, Lavado, Parqueo, Peajes, Repuestos.
- Cada categoría tiene la marca `scope`: `work` (operativo) o `personal`. Los reportes y las metas los separan.
- Lista agrupada por día con total del día (patrón heredado).

---

## 6. Deudas con pago recurrente

Reutiliza el módulo de deudas de financial-control (`debts`, `debt_payments`, cálculo de cuotas y proyección con amortización francesa) y agrega su relación con las metas.

### Alta
- Nombre, acreedor, monto total (o saldo actual si ya se venía pagando), cuota, **frecuencia** (semanal, cada 2 semanas, quincenal 15 y fin de mes, mensual), **día de pago**, tasa opcional, fecha de inicio.
- La "meta" de la deuda es **saldo $0**: la app proyecta cuántas cuotas faltan y la fecha estimada en que termina.

### Seguimiento
- Próximo pago con cuenta regresiva y barra de avance del total pagado.
- **Registrar pago** (cuota o abono extra) → gasto + abono a capital.
- Simulación "¿y si pago $X más por cuota?" (heredada).
- Al saldarla: celebración y la deuda pasa a "Pagada".

### Apartado diario para deudas
```
apartado_diario = cuota_próxima / días_de_trabajo_hasta_la_fecha_de_pago
```
- Se suma de todas las deudas activas y se muestra en el inicio como "Apartar hoy para deudas: $6.50".
- Se incluye como componente de la meta sugerida (módulo 1).
- Push: cuota a 3 días y el mismo día (heredado de financial-control).

---

## 7. Dashboard (inicio)

De arriba hacia abajo:
1. **Anillos de meta** (día / semana / mes) con el monto que falta hoy.
2. **Tarjeta de jornada**: botón grande Iniciar/Terminar jornada; si está activa, cronómetro, km y botón **Iniciar viaje**.
3. **Hoy**: ingreso bruto, costo operativo, gastos personales, ganancia neta (montos animados).
4. **Tanque** (nivel estimado) y **saldo inDriver**.
5. **Próximos pagos** de deudas y apartado del día.
6. Últimos movimientos.

## 8. Reportes (fase 5)

- Ganancia neta por día, semana y mes contra la meta.
- Ganancia por hora y por km; mejor día de la semana y mejor franja horaria.
- Consumo de gasolina y costo por km a lo largo del tiempo.
- Recargas vs comisiones de inDriver.
- Mapa de calor de zonas donde inician los viajes.
- Exportación CSV.
