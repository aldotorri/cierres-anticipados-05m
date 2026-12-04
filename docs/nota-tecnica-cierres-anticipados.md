# Nota Tecnica: Cierres Anticipados de Ciclos de Evaluacion

**Autor:** Aldo Torrijos  
**Servicio:** Rankmi Cycle Service (microservicio de ciclos en Node.js)  
**Referencias:** Issue #42, Issue #45 y el reporte de incidente de Mexico y Chile  

## Causa raiz

El vencimiento de cada ciclo se guarda como hora local sin zona horaria, por ejemplo `2026-03-03T23:59:00`. Antes de compararlo contra el reloj del servidor, el servicio le agregaba una `Z` al final, y con eso una hora local quedaba leida como si fuera UTC. La zona horaria del cliente ya existia en los datos, pero ningun calculo la usaba.

Por eso el adelanto de cada cierre es igual al desfase del pais contra UTC.

| Cliente | Zona | Debia cerrar | Cerro | Diferencia |
|---|---|---|---|---|
| Grupo Textil Bajio | America/Mexico_City (UTC-6) | 23:59 | 17:59 | 6 horas antes |
| Minera Andina Sur | America/Santiago (UTC-3) | 23:59 | 20:59 | 3 horas antes |
| 18 organizaciones britanicas | Europe/London (UTC+0) | 23:59 | 23:59 | Ninguna |

La misma linea estaba copiada en tres archivos, y cada copia produjo un sintoma distinto.

| Archivo | Que hace | Sintoma |
|---|---|---|
| `src/lib/scheduler/cycleEvaluator.ts` | Cierra los ciclos vencidos | El ciclo pasa a CLOSED antes de la hora fijada |
| `src/lib/submissions/submissionGuard.ts` | Valida cada envio | HTTP 409 CYCLE_EXPIRED con el panel en OPEN (Issue #42) |
| `src/lib/dashboard/cycleSummary.ts` | Calcula las horas restantes | El contador llega a 0 antes de tiempo (Issue #45) |

En el Issue #42 el panel seguia en OPEN porque el envio revisa la hora en cada intento, mientras que el estado guardado solo cambia cuando corre el barrido.

## Cuando y por que comenzo

El 24 de febrero el servicio de ciclos se migro de Ruby a un microservicio en Node.js, y el error llego con esa migracion. Durante la primera semana solo vencieron ciclos de Londres, donde en febrero la hora local y UTC coinciden, asi que el resultado salia bien por coincidencia. El error se hizo visible el 3 y 4 de marzo, con los primeros vencimientos de clientes fuera de UTC.

Las cuentas britanicas tampoco estaban a salvo. Con el horario de verano del Reino Unido, un ciclo de abril habria cerrado una hora tarde.

## Que cambia el parche

- Se agrega `src/lib/cycles/cycleDeadline.ts` con la funcion `getCycleDeadlineUtc`, que convierte el vencimiento local al instante real en UTC usando la zona del cliente.
- Los tres archivos de arriba reemplazan su linea copiada por esa funcion, asi que el cierre, el envio y el contador ya no pueden diferir.
- La zona se toma por nombre (por ejemplo `America/Santiago`) y no como una resta fija de horas, para que el calculo siga el horario de verano de cada pais.
- El dato guardado no cambia. El monolito en Ruby sigue guardando la hora local sin zona.
- No se agregan librerias. La conversion usa `Intl`, que ya viene con Node.js.

Pasan las 18 pruebas, las 7 que ya existian y 11 nuevas. Las nuevas cubren Mexico, Chile, Reino Unido, Colombia, Peru, Argentina y Espana, el cambio de horario de verano y la zona explicita de una subcuenta.

## Definiciones de producto y operacion

### Regla de zona horaria por tipo de cliente

| Tipo de cliente | Zona que se usa | Estado |
|---|---|---|
| Cuenta con sedes o subcuentas que tienen zona explicita | La zona de la subcuenta (`customTimezone`) | Acordado con Ignacio Fuenzalida |
| Cuenta sin zona explicita | La zona por defecto de su pais (`countryConfig.ts`) | Acordado con Ignacio Fuenzalida |
| Cuenta en un pais con varias zonas, como Mexico | La zona principal del pais, salvo que la subcuenta tenga zona explicita | Operaciones debe configurar la zona de esas subcuentas |
| Cuenta sin zona y con un pais fuera del mapa | UTC | Riesgo abierto, hay que revisar la lista de clientes |
| Colaborador en una zona distinta a la de su organizacion | La de la organizacion | Acordado, la zona individual del usuario no se considera |

### Evaluaciones afectadas

No habia una definicion previa, asi que esta es mi propuesta.

1. Primero se despliega el parche. Si un ciclo se reabre antes, vuelve a cerrar mal.
2. Operaciones reabre el mismo ciclo de Grupo Textil Bajio y de Minera Andina Sur con una nueva fecha acordada con cada cliente.
3. Lo ya enviado no se toca. Cada envio es un registro aparte y reabrir solo cambia el estado y la fecha del ciclo.
4. Los envios que fueron rechazados no se guardaron, asi que esas personas tienen que volver a enviar.

Prefiero reabrir el mismo ciclo y no crear uno nuevo para los pendientes, porque un ciclo nuevo parte los resultados en dos y le da mas trabajo a recursos humanos.

### Cierres de esta noche

Luciana Quiroga reporta 23 procesos que vencen esta noche en Bogota, Lima, Buenos Aires y Madrid, con cerca de 19.400 colaboradores.

| Ciudad | Sin el parche | Con el parche |
|---|---|---|
| Bogota y Lima | Cierra a las 18:59, 5 horas antes | Cierra a las 23:59 |
| Buenos Aires | Cierra a las 20:59, 3 horas antes | Cierra a las 23:59 |
| Madrid | Cierra a las 00:59, 1 hora tarde | Cierra a las 23:59 |

El parche tiene que estar desplegado antes de las 18:59 de Bogota. Si no llega a tiempo, propongo que Operaciones mueva un dia el vencimiento de esos 23 procesos y lo regrese cuando el parche este arriba, aceptando que durante unas horas entren envios tarde.

### Prevencion

- Las pruebas por zona horaria quedan en el repositorio y fallan si alguien vuelve a romper el calculo.
- Operaciones puede revisar cada dia los cierres de las proximas 24 horas con `GET /api/cycles/summary`, que con el parche ya entrega horas restantes confiables.
- Un HTTP 409 CYCLE_EXPIRED en un ciclo que sigue en OPEN es la senal temprana de este tipo de error y conviene alertarlo.

## Riesgos abiertos

- Un cliente sin zona y con un pais fuera del mapa se sigue calculando en UTC.
- El codigo no impide que una persona envie dos veces. Al reabrir un ciclo no se altera el primer envio, pero puede quedar duplicado.
- La frecuencia del barrido no esta en este repositorio. Solo existe el punto de entrada `POST /api/cycles/sweep`.
- El contador redondea hacia abajo, asi que durante la ultima hora muestra 0 con el ciclo todavia abierto.
