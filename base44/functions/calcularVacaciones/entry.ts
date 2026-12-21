import { createClientFromRequest } from 'npm:@base44/sdk@0.8.20';

/**
 * Cálculo automático de saldo de vacaciones según Código de Trabajo CR
 *
 * Parámetros: { empleado_id, empresa_id }
 *
 * Reglas (Art. 153-162 CT):
 * - Mínimo: 2 semanas (14 días) por cada 50 semanas trabajadas
 * - Para efectos prácticos: 15 días hábiles por año laborado
 * - Los días se acumulan proporcionalmente
 * - Vacaciones no son acumulables más allá de lo que la ley permite
 * - El pago es con el salario ordinario vigente
 */

export default async function(req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(e => e.status === 401 ? null : Promise.reject(e));
    if (!user) return Response.json({ error: 'No autorizado' }, { status: 401 });

    const { empleado_id, empresa_id } = (await req.json().catch(() => ({}))) ?? {};
    if (typeof empleado_id !== 'string' || !empleado_id.trim()) {
      return Response.json({ error: 'Selecciona un empleado para calcular el saldo.' }, { status: 400 });
    }

    const emp = await base44.entities.Empleado.get(empleado_id).catch(e => e.status === 404 ? null : Promise.reject(e));
    if (!emp) return Response.json({ error: 'Empleado no encontrado' }, { status: 404 });
    if (empresa_id && empresa_id !== emp.empresa_id) return Response.json({ error: 'El empleado no pertenece a la empresa seleccionada.' }, { status: 400 });
    if (!emp.fecha_ingreso || !Number.isFinite(new Date(emp.fecha_ingreso).getTime())) {
      return Response.json({ error: 'El empleado no tiene una fecha de ingreso válida.' }, { status: 400 });
    }

    const fechaIngreso = new Date(emp.fecha_ingreso);
    const hoy = new Date();
    // Convertir salario a CRC si está en USD, usando TC de hoy (o viernes anterior si fin de semana)
    const salarioBaseOrig = Number(emp.salario_base) || 0;
    let salarioBase = salarioBaseOrig;
    if (emp.moneda === "USD") {
      try {
        const tcRes = await base44.functions.invoke("obtenerTipoCambio", {});
        const tc = tcRes?.venta || tcRes?.compra || 1;
        salarioBase = Math.round(salarioBaseOrig * tc);
      } catch { /* usa valor original */ }
    }

    // Calcular días trabajados totales
    const diasTotales = Math.floor((hoy - fechaIngreso) / (1000 * 60 * 60 * 24));

    // Vacaciones ganadas: 15 días hábiles por cada 365 días
    const diasGanados = Math.floor((diasTotales / 365) * 15);

    // Los permisos sin goce no consumen días de vacaciones remuneradas.
    const solicitudes = await base44.entities.VacacionSolicitud.filter({
      empleado_id, estado: { $in: ['aplicada', 'aprobada'] }, tipo_vacacion: { $ne: 'sin_goce' },
    });
    const diasUsados = solicitudes.reduce((acc, s) => acc + (Number(s.dias_solicitados) || 0), 0);

    const saldo_actual = Math.max(0, diasGanados - diasUsados);

    // Fecha de vencimiento: 1 año después de generarse el derecho
    const aniosCompletos = Math.floor(diasTotales / 365);
    const fechaVencimiento = new Date(fechaIngreso);
    fechaVencimiento.setFullYear(fechaVencimiento.getFullYear() + aniosCompletos + 1);

    // Estado del saldo
    let estado = 'vigente';
    if (saldo_actual <= 0) estado = 'agotado';
    else if (hoy > fechaVencimiento) estado = 'vencido';

    return Response.json({
      ok: true,
      resultado: {
        empleado_id,
        empresa_id: empresa_id || emp.empresa_id,
        fecha_generacion: hoy.toISOString().split('T')[0],
        dias_ganados: diasGanados,
        dias_disponibles: saldo_actual,
        dias_usados: diasUsados,
        saldo_actual,
        fecha_vencimiento: fechaVencimiento.toISOString().split('T')[0],
        estado,
        _detalle: {
          fecha_ingreso: emp.fecha_ingreso,
          dias_trabajados: diasTotales,
          anios_completos: aniosCompletos,
          salario_diario: Math.round(salarioBase / 30),
          valor_dia_vacacion: Math.round(salarioBase / 30),
          valor_saldo_total: Math.round(saldo_actual * (salarioBase / 30)),
        }
      }
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}