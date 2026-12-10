import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { fechaCostaRica } from '../../shared/calculoAguinaldo.ts';

const fail = (error, status) => Response.json({ error }, { status });
const notFound = e => e.status === 404 ? null : Promise.reject(e);

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(e => e.status === 401 ? null : Promise.reject(e));
    if (!user) return fail('No autorizado.', 401);
    if (user.role !== 'admin' && (user.role !== 'admin_rrhh' || !user.empresa_id)) return fail('No tiene permiso para registrar pagos.', 403);
    const { aguinaldo_id } = await req.json().catch(() => ({}));
    if (typeof aguinaldo_id !== 'string' || !aguinaldo_id.trim()) return fail('Indique el aguinaldo que desea marcar como pagado.', 400);

    const e = base44.entities;
    const ag = await e.Aguinaldo.get(aguinaldo_id).catch(notFound);
    if (!ag) return fail('Aguinaldo no encontrado.', 404);
    if (!ag.empresa_id || (user.role !== 'admin' && ag.empresa_id !== user.empresa_id)) return fail('Empresa no autorizada.', 403);
    if (user.role !== 'admin' && user.rol_personalizado_id) {
      const rol = await e.RolPersonalizado.get(user.rol_personalizado_id).catch(notFound);
      if (!rol?.permisos?.includes('Aguinaldo')) return fail('No tiene acceso al módulo de Aguinaldo.', 403);
    }
    if (ag.estado === 'pagado' && ag.planilla_id) return Response.json({ ok: true, registro: ag });
    if (ag.estado !== 'calculado') return fail('Solo se puede registrar el pago de un aguinaldo calculado.', 409);
    const hoy = fechaCostaRica();
    const fechaInicio = `${ag.anio - 1}-12-01`;
    const fechaFin = `${ag.anio}-11-30`;
    if (!Number.isInteger(ag.anio) || ag.anio < 1900 || hoy <= fechaFin) return fail('El período de aguinaldo debe estar cerrado.', 409);
    const monto = Number(ag.monto_aguinaldo);
    if (!Number.isFinite(monto) || monto <= 0) return fail('El aguinaldo debe tener un monto guardado mayor a cero.', 400);

    const [emp, duplicados] = await Promise.all([
      e.Empleado.get(ag.empleado_id).catch(notFound),
      e.Aguinaldo.filter({ empleado_id: ag.empleado_id, anio: ag.anio, id: { $ne: ag.id }, estado: { $ne: 'anulado' } }, '-created_date', 1),
    ]);
    if (!emp || emp.empresa_id !== ag.empresa_id) return fail('El empleado no corresponde a la empresa del aguinaldo.', 409);
    if (emp.estado === 'liquidado') return fail('El aguinaldo de una persona liquidada se gestiona en su liquidación.', 409);
    if (duplicados.length) return fail('Hay más de un aguinaldo vigente para el empleado y año. Revise los registros antes de confirmar el pago.', 409);

    // Las referencias permiten retomar un registro interrumpido sin crear otra planilla.
    const empresa_id = ag.empresa_id;
    const referencia = `Pago de aguinaldo ${ag.id}`;
    const nombre = `${emp.nombre} ${emp.apellidos || ''}`.trim();
    const [planillas, conceptos] = await Promise.all([
      e.Planilla.filter({ empresa_id, tipo_planilla: 'aguinaldo', observacion: referencia }, '-created_date', 2),
      e.ConceptoPago.filter({ empresa_id, codigo: 'PAGO_AGUINALDO', tipo: 'ingreso' }, '-created_date', 1),
    ]);
    let planilla = planillas[0];
    if (planillas.length > 1 || planilla?.estado === 'anulado' || (ag.planilla_id && ag.planilla_id !== planilla?.id)) return fail('La planilla vinculada requiere revisión.', 409);
    let periodo;
    if (planilla) {
      periodo = await e.PeriodoPlanilla.get(planilla.periodo_id);
    } else {
      [periodo] = await e.PeriodoPlanilla.filter({ empresa_id, tipo_periodo: 'aguinaldo', observaciones: referencia }, '-created_date', 1);
      if (!periodo) periodo = await e.PeriodoPlanilla.create({ empresa_id, tipo_periodo: 'aguinaldo', fecha_inicio: fechaInicio, fecha_fin: fechaFin, estado: 'calculado', observaciones: referencia, usuario_creacion: user.email });
      planilla = await e.Planilla.create({ empresa_id, periodo_id: periodo.id, codigo_planilla: `Aguinaldo ${ag.anio} · ${nombre}`, tipo_planilla: 'aguinaldo', fecha_calculo: ag.fecha_calculo || hoy, estado: 'calculado', observacion: referencia, usuario_genero: user.email });
    }
    const fechaPago = planilla.fecha_pago || hoy;
    if (planilla.estado !== 'pagado') {
      const concepto = conceptos[0] || await e.ConceptoPago.create({ empresa_id, codigo: 'PAGO_AGUINALDO', nombre: 'Aguinaldo', tipo: 'ingreso', categoria: 'legal', calculo_tipo: 'manual', aplica_ccss: false, aplica_impuesto: false, afecta_aguinaldo: false, afecta_vacaciones: false, estado: 'activo' });
      const valores = { ingresos_totales: monto, deducciones_totales: 0, neto_pagar: monto };
      const [previo] = await e.PlanillaDetalle.filter({ planilla_id: planilla.id, empleado_id: emp.id }, '-created_date', 1);
      const detalle = previo ? await e.PlanillaDetalle.update(previo.id, valores) : await e.PlanillaDetalle.create({ ...valores, empresa_id, planilla_id: planilla.id, empleado_id: emp.id });
      const [mov] = await e.MovimientoPlanilla.filter({ planilla_detalle_id: detalle.id, referencia_origen_id: ag.id }, '-created_date', 1);
      if (mov) await e.MovimientoPlanilla.update(mov.id, { monto });
      else await e.MovimientoPlanilla.create({ planilla_id: planilla.id, planilla_detalle_id: detalle.id, empleado_id: emp.id, concepto_id: concepto.id, tipo_movimiento: 'ingreso', descripcion: 'Aguinaldo', monto, origen: 'automatico', referencia_origen_id: ag.id });
      await e.PeriodoPlanilla.update(periodo.id, { estado: 'pagado', fecha_pago: fechaPago });
      await e.Planilla.update(planilla.id, { estado: 'pagado', fecha_pago: fechaPago, total_ingresos: monto, total_deducciones: 0, total_neto: monto, cantidad_empleados: 1 });
    }
    const registro = await e.Aguinaldo.update(ag.id, { estado: 'pagado', planilla_id: planilla.id });
    return Response.json({ ok: true, registro });
  } catch (error) {
    console.error('Error al registrar el pago de aguinaldo:', error.message);
    return fail('No se pudo completar el registro. Vuelva a intentar desde el aguinaldo.', 500);
  }
}