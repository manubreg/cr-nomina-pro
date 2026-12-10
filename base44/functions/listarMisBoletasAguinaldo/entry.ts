import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

export default async function(req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(e => e.status === 401 ? null : Promise.reject(e));
    if (!user) return Response.json({ error: 'Inicie sesión para ver sus boletas.' }, { status: 401 });
    if (user.role !== 'empleado') return Response.json({ error: 'Esta consulta es para el portal del empleado.' }, { status: 403 });
    if (!user.empleado_id) return Response.json({ items: [], next_cursor: null });
    const { cursor } = (await req.json().catch(() => null)) || {};
    if (cursor != null && typeof cursor !== 'string') return Response.json({ error: 'Página inválida.' }, { status: 400 });

    const { Empleado, Aguinaldo, Planilla, Empresa } = base44.entities;
    const empleado = await Empleado.get(user.empleado_id).catch(e => e.status === 404 ? null : Promise.reject(e));
    if (!empleado?.empresa_id || (user.empresa_id && user.empresa_id !== empleado.empresa_id)) return Response.json({ items: [], next_cursor: null });
    const empresa_id = empleado.empresa_id;
    const page = await Aguinaldo.filter({ empleado_id: empleado.id, empresa_id, estado: 'pagado', monto_aguinaldo: { $gt: 0 } }, { sort: '-anio', limit: 20, ...(cursor ? { cursor } : {}) });
    if (!page.items.length) return Response.json({ items: [], next_cursor: null });

    const ids = [...new Set(page.items.map(a => a.planilla_id).filter(Boolean))];
    const [empresa, planillas] = await Promise.all([
      Empresa.get(empresa_id).catch(e => e.status === 404 ? null : Promise.reject(e)),
      ids.length ? Planilla.filter({ id: { $in: ids }, empresa_id, tipo_planilla: 'aguinaldo', estado: 'pagado' }, '-created_date', ids.length) : [],
    ]);
    const planillaMap = new Map(planillas.map(p => [p.id, p]));
    const items = page.items.filter(a => !a.planilla_id || planillaMap.has(a.planilla_id)).map(a => ({
      id: a.id,
      anio: a.anio,
      monto: a.monto_aguinaldo,
      fecha_pago: planillaMap.get(a.planilla_id)?.fecha_pago || null,
    }));
    return Response.json({ items, next_cursor: page.has_more ? page.next_cursor : null,
      empleado: `${empleado.nombre} ${empleado.apellidos || ''}`.trim(),
      empresa: empresa?.nombre_comercial || empresa?.nombre_legal || '',
    });
  } catch (error) {
    console.error('No se pudieron cargar las boletas de aguinaldo:', error.message);
    return Response.json({ error: 'No se pudieron cargar las boletas de aguinaldo.' }, { status: 500 });
  }
}