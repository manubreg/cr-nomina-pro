import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Plus, Gift, Calculator, Loader2, Info, Users, Trash2, Search, X, Eye, Banknote } from "lucide-react";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/use-toast";
import AguinaldoDetalleModal from "@/components/aguinaldo/AguinaldoDetalleModal";
import { useEmpresaContext } from "@/components/EmpresaContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const estadoColor = { calculado: "bg-blue-100 text-blue-700", pagado: "bg-emerald-100 text-emerald-700", anulado: "bg-red-100 text-red-600" };
const emptyAg = { empleado_id: "", empresa_id: "", anio: new Date().getFullYear(), total_salarios_computables: 0, monto_aguinaldo: 0, fecha_calculo: new Date().toISOString().split("T")[0], estado: "calculado" };

export default function AguinaldoPage() {
  const qc = useQueryClient();
  const { empresaId, filterByEmpresa, currentUser } = useEmpresaContext();
  const { toast } = useToast();
  const [pagoPendiente, setPagoPendiente] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyAg);
  const [editing, setEditing] = useState(null);
  const [visualizando, setVisualizando] = useState(null);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const { data: aguinaldosRaw = [], isLoading } = useQuery({ queryKey: ["aguinaldos", empresaId], queryFn: () => base44.entities.Aguinaldo.list("-anio") });
  const aguinaldos = filterByEmpresa(aguinaldosRaw);
  const { data: empleados = [] } = useQuery({ queryKey: ["empleados"], queryFn: () => base44.entities.Empleado.list() });
  const empleadoMap = Object.fromEntries(empleados.map(e => [e.id, `${e.nombre} ${e.apellidos}`]));
  const visualizado = aguinaldos.find(a => a.id === visualizando?.id);
  const hoyCR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const permitePago = a => ['admin', 'admin_rrhh'].includes(currentUser?.role) && a.estado === 'calculado' && Number(a.monto_aguinaldo) > 0 && hoyCR > `${a.anio}-11-30` && empleados.some(e => e.id === a.empleado_id && e.estado !== 'liquidado');
  const registrarPago = useMutation({
    mutationFn: async ({ id }) => {
      const res = await base44.functions.invoke('registrarPagoAguinaldo', { aguinaldo_id: id });
      if (!res.data?.ok) throw new Error(res.data?.error || 'No se pudo registrar el pago.');
      return res.data.registro;
    },
    onSuccess: registro => {
      qc.setQueryData(['aguinaldos', empresaId], prev => prev?.map(a => a.id === registro.id ? registro : a));
      for (const key of ['aguinaldos', 'planillas', 'periodos']) qc.invalidateQueries({ queryKey: [key] });
      setPagoPendiente(null);
      toast({ title: 'Aguinaldo marcado como pagado', description: 'La planilla pagada ya está disponible en Planillas.' });
    },
    onError: error => toast({ title: 'No se pudo registrar el pago', description: error.response?.data?.error || error.message, variant: 'destructive' }),
  });

  const save = useMutation({
    mutationFn: async (data) => {
      const empleado = await base44.entities.Empleado.get(data.empleado_id);
      if (empleado.estado === "liquidado") throw new Error("No se puede registrar un aguinaldo para una persona liquidada. Su aguinaldo proporcional corresponde a la liquidación.");
      if (editing && (await base44.entities.Aguinaldo.get(editing)).estado === 'pagado') throw new Error('No se puede recalcular un aguinaldo pagado.');
      const repetidos = await base44.entities.Aguinaldo.count({ empleado_id: empleado.id, anio: Number(data.anio), estado: { $ne: 'anulado' }, ...(editing ? { id: { $ne: editing } } : {}) });
      if (repetidos) throw new Error('Ya existe un aguinaldo vigente para este empleado y año. Edite el registro existente.');
      if (!Number.isFinite(Number(data.total_salarios_computables)) || Number(data.total_salarios_computables) < 0) throw new Error('Los salarios computables deben ser un monto válido no negativo.');
      const response = await base44.functions.invoke('calcularAguinaldo', { empleado_id: empleado.id, empresa_id: empleado.empresa_id, anio: Number(data.anio) });
      const actual = response.data?.resultado;
      if (!response.data?.ok) throw new Error(response.data?.error || 'No se pudo validar el cálculo.');
      if (!actual._detalle.tiene_derecho) throw new Error('No se cumple el mínimo de un mes continuo de relación laboral al corte.');
      if (data.estado === 'pagado') throw new Error('Use «Marcar pagado» en la lista o en el detalle para vincular el pago con Planillas.');
      if (detalleCalculo && !actual._detalle.registrable) throw new Error(actual._detalle.advertencia);
      const total = detalleCalculo ? actual.total_salarios_computables : Number(data.total_salarios_computables);
      const { _detalle, ...campos } = data;
      const registro = { ...campos, empresa_id: empleado.empresa_id, total_salarios_computables: total, monto_aguinaldo: Math.round((total / 12 + Number.EPSILON) * 100) / 100 };
      return editing ? base44.entities.Aguinaldo.update(editing, registro) : base44.entities.Aguinaldo.create(registro);
    },
    onSuccess: () => { qc.invalidateQueries(["aguinaldos"]); setOpen(false); },
  });

  const eliminar = useMutation({
    mutationFn: (id) => base44.entities.Aguinaldo.delete(id),
    onSuccess: () => qc.invalidateQueries(["aguinaldos"]),
  });

  const [calculando, setCalculando] = useState(false);
  const [errorCalculo, setErrorCalculo] = useState('');
  const [detalleCalculo, setDetalleCalculo] = useState(null);
  const [masivo, setMasivo] = useState(false);
  const [anioMasivo, setAnioMasivo] = useState(new Date().getFullYear());
  const [calculandoMasivo, setCalculandoMasivo] = useState(false);
  const [resultadoMasivo, setResultadoMasivo] = useState(null);

  const calcularAuto = async () => {
    if (!form.empleado_id || !form.anio) return;
    setCalculando(true);
    setErrorCalculo('');
    setDetalleCalculo(null);
    try {
      const res = await base44.functions.invoke('calcularAguinaldo', {
        empleado_id: form.empleado_id, anio: form.anio, empresa_id: form.empresa_id || empresaId,
      });
      if (!res.data?.ok) throw new Error(res.data?.error || 'No se pudo calcular el aguinaldo.');
      const { _detalle, ...datos } = res.data.resultado;
      setForm(f => ({ ...f, ...datos }));
      setDetalleCalculo(_detalle);
    } catch (error) {
      setErrorCalculo(error.response?.data?.error || error.message);
    } finally {
      setCalculando(false);
    }
  };

  const calcularMasivo = async () => {
    const activos = empleados.filter(e => e.empresa_id === empresaId && e.estado === "activo");
    if (activos.length === 0) return;
    setCalculandoMasivo(true);
    setResultadoMasivo(null);
    let ok = 0, err = 0;
    const errores = [];
    try {
      for (const emp of activos) {
        try {
          const existentes = await base44.entities.Aguinaldo.filter({ empleado_id: emp.id, anio: Number(anioMasivo) });
          const vigentes = existentes.filter(a => a.estado !== 'anulado');
          if (vigentes.length > 1 || existentes.some(a => ['pagado', 'anulado'].includes(a.estado))) throw new Error('Registro pagado, anulado o duplicado: no se modifica.');
          const res = await base44.functions.invoke('calcularAguinaldo', { empleado_id: emp.id, anio: anioMasivo, empresa_id: empresaId });
          if (!res.data?.ok) throw new Error(res.data?.error || 'No se pudo calcular.');
          const { _detalle, ...registro } = res.data.resultado;
          if (!_detalle.registrable) throw new Error(_detalle.advertencia);
          if (vigentes[0]) await base44.entities.Aguinaldo.update(vigentes[0].id, registro);
          else await base44.entities.Aguinaldo.create(registro);
          ok++;
        } catch (error) {
          err++;
          errores.push(`${emp.nombre} ${emp.apellidos}: ${error.response?.data?.error || error.message}`);
        }
      }
    } finally {
      setCalculandoMasivo(false);
      setResultadoMasivo({ ok, err, errores, total: activos.length });
      qc.invalidateQueries(["aguinaldos"]);
    }
  };

  const openNew = () => { setForm({ ...emptyAg, empresa_id: empresaId || "" }); setEditing(null); setDetalleCalculo(null); setErrorCalculo(''); setOpen(true); };
  const openEdit = (a) => { setForm(a); setEditing(a.id); setDetalleCalculo(null); setErrorCalculo(''); setOpen(true); };

  // Filtros
  const [busqueda, setBusqueda] = useState("");
  const [filtroAnio, setFiltroAnio] = useState("todos");
  const [filtroEstado, setFiltroEstado] = useState("todos");

  const aniosDisponibles = useMemo(() => {
    const set = new Set(aguinaldos.map(a => a.anio));
    return Array.from(set).sort((a, b) => b - a);
  }, [aguinaldos]);

  const aguinaldosFiltrados = useMemo(() => {
    return aguinaldos.filter(a => {
      const nombre = (empleadoMap[a.empleado_id] || "").toLowerCase();
      if (busqueda && !nombre.includes(busqueda.toLowerCase())) return false;
      if (filtroAnio !== "todos" && String(a.anio) !== filtroAnio) return false;
      if (filtroEstado !== "todos" && a.estado !== filtroEstado) return false;
      return true;
    });
  }, [aguinaldos, busqueda, filtroAnio, filtroEstado, empleadoMap]);

  const { data: totalFiltrado = 0 } = useQuery({
    queryKey: ["totalAguinaldos", aguinaldosFiltrados.map(a => [a.id, a.monto_aguinaldo, a.estado])],
    queryFn: async () => {
      if (!aguinaldosFiltrados.length) return 0;
      const resumen = await base44.entities.Aguinaldo.aggregate({ query: { id: { $in: aguinaldosFiltrados.map(a => a.id) }, estado: { $ne: "anulado" } }, sum: ["monto_aguinaldo"] });
      return resumen.rows[0]?.sum_monto_aguinaldo || 0;
    },
  });
  const hayFiltros = busqueda || filtroAnio !== "todos" || filtroEstado !== "todos";

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Aguinaldo</h1>
          <p className="text-gray-500 text-sm mt-1">Sector privado · Ley 2412: salarios ordinarios y extraordinarios del 1 de diciembre al 30 de noviembre ÷ 12. Pago del 1 al 20 de diciembre.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => { setMasivo(true); setResultadoMasivo(null); }} className="border-emerald-300 text-emerald-700 hover:bg-emerald-50">
            <Users className="w-4 h-4 mr-2" /> Cálculo Masivo
          </Button>
          <Button onClick={openNew} className="bg-blue-700 hover:bg-blue-800">
            <Plus className="w-4 h-4 mr-2" /> Nuevo Aguinaldo
          </Button>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap gap-3 items-center bg-white border border-gray-200 rounded-xl px-4 py-3">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Buscar empleado..." value={busqueda} onChange={e => setBusqueda(e.target.value)} className="pl-9 h-8 text-sm" />
        </div>
        <Select value={filtroAnio} onValueChange={setFiltroAnio}>
          <SelectTrigger className="w-32 h-8 text-sm"><SelectValue placeholder="Año" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los años</SelectItem>
            {aniosDisponibles.map(a => <SelectItem key={a} value={String(a)}>{a}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filtroEstado} onValueChange={setFiltroEstado}>
          <SelectTrigger className="w-36 h-8 text-sm"><SelectValue placeholder="Estado" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos</SelectItem>
            <SelectItem value="calculado">Calculado</SelectItem>
            <SelectItem value="pagado">Pagado</SelectItem>
            <SelectItem value="anulado">Anulado</SelectItem>
          </SelectContent>
        </Select>
        {hayFiltros && (
          <button onClick={() => { setBusqueda(""); setFiltroAnio("todos"); setFiltroEstado("todos"); }} className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800">
            <X className="w-3 h-3" /> Limpiar
          </button>
        )}
        <span className="text-xs text-gray-400 ml-auto">{aguinaldosFiltrados.length} registro(s) · Total: <strong className="text-blue-700">₡ {totalFiltrado.toLocaleString("en-US", { maximumFractionDigits: 0 })}</strong></span>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {isLoading ? <div className="p-8 text-center text-gray-400">Cargando...</div> : aguinaldosFiltrados.length === 0 ? (
          <div className="p-12 text-center"><Gift className="w-10 h-10 mx-auto mb-3 text-gray-300" /><p className="text-gray-400">{hayFiltros ? "Sin resultados para los filtros aplicados" : "Sin registros de aguinaldo"}</p></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Empleado</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Año</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase hidden md:table-cell">Salarios Comp.</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Monto</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase hidden md:table-cell">F. Cálculo</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Estado</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {aguinaldosFiltrados.map(a => (
                  <tr key={a.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-800">{empleadoMap[a.empleado_id] || "—"}</td>
                    <td className="px-4 py-3 font-bold text-gray-700">{a.anio}</td>
                    <td className="px-4 py-3 text-right text-gray-600 hidden md:table-cell font-mono text-xs">₡ {Number(a.total_salarios_computables).toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
                    <td className="px-4 py-3 text-right font-bold text-blue-700 font-mono">₡ {Number(a.monto_aguinaldo).toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
                    <td className="px-4 py-3 text-gray-500 text-xs hidden md:table-cell">{a.fecha_calculo}</td>
                    <td className="px-4 py-3"><Badge className={estadoColor[a.estado]}>{a.estado}</Badge></td>
                    <td className="px-4 py-3 text-right flex items-center justify-end gap-2">
                       <button onClick={() => setVisualizando(a)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><Eye className="h-3.5 w-3.5" />Visualizar</button>
                       {a.estado !== 'pagado' && empleados.find(e => e.id === a.empleado_id)?.estado !== "liquidado" && <button onClick={() => openEdit(a)} className="text-xs text-blue-600 hover:underline">Editar</button>}
                       {permitePago(a) && <button onClick={() => setPagoPendiente(a)} className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"><Banknote className="h-3.5 w-3.5" />Marcar pagado</button>}
                       {!(a.estado === 'pagado' && a.planilla_id) && <button onClick={() => { if (confirm("¿Eliminar este aguinaldo?")) eliminar.mutate(a.id); }} className="text-red-400 hover:text-red-600 transition-colors"><Trash2 className="w-4 h-4" /></button>}
                     </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {visualizado && <AguinaldoDetalleModal registro={visualizado} empleado={empleadoMap[visualizado.empleado_id]} onClose={() => setVisualizando(null)} onConfirmarPago={permitePago(visualizado) ? () => setPagoPendiente(visualizado) : undefined} />}
      {pagoPendiente && <ConfirmDialog open title="¿Marcar aguinaldo como pagado?" type="success" confirmLabel="Marcar pagado" loading={registrarPago.isPending}
        description={`${empleadoMap[pagoPendiente.empleado_id] || 'Empleado'} · ₡ ${Number(pagoPendiente.monto_aguinaldo).toLocaleString('en-US', { maximumFractionDigits: 0 })}. Confirme únicamente si el pago ya se realizó. Se registrará en Planillas, sin hacer ninguna transferencia.`}
        onClose={() => setPagoPendiente(null)} onConfirm={() => registrarPago.mutate(pagoPendiente)} />}

      {/* Modal cálculo masivo */}
      <Dialog open={masivo} onOpenChange={setMasivo}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Users className="w-5 h-5 text-emerald-600" /> Cálculo Masivo de Aguinaldo</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-500">Calcula salarios computables ÷ 12 para los empleados activos. Antes del cierre del 30 de noviembre se guarda únicamente el acumulado provisional. No modifica registros pagados o anulados.</p>
          <div className="space-y-3 mt-2">
            <div className="space-y-1">
              <Label>Año</Label>
              <Input type="number" value={anioMasivo} onChange={e => setAnioMasivo(Number(e.target.value))} />
            </div>
            {resultadoMasivo && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-sm text-emerald-800 space-y-1">
                <p className="font-semibold">Proceso completado</p>
                <p>✔ {resultadoMasivo.ok} calculados correctamente</p>
                {resultadoMasivo.err > 0 && <p className="text-destructive">{resultadoMasivo.err} sin modificar; requieren revisión.</p>}
                {resultadoMasivo.errores?.map((mensaje, index) => <p key={index} className="text-xs text-destructive">{mensaje}</p>)}
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setMasivo(false)} disabled={calculandoMasivo}>Cerrar</Button>
            <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={calcularMasivo} disabled={calculandoMasivo || !empresaId}>
              {calculandoMasivo ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Calculando...</> : <><Calculator className="w-4 h-4 mr-2" /> Calcular</>}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editing ? "Editar Aguinaldo" : "Nuevo Aguinaldo"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-4 mt-2">
            <div className="col-span-2 space-y-1">
              <Label>Empleado *</Label>
              <Select value={form.empleado_id} onValueChange={v => { setForm(f => ({ ...f, empleado_id: v, empresa_id: empleados.find(e => e.id === v)?.empresa_id || '', total_salarios_computables: 0, monto_aguinaldo: 0 })); setDetalleCalculo(null); setErrorCalculo(''); }}>
                <SelectTrigger><SelectValue placeholder="Seleccionar empleado" /></SelectTrigger>
                <SelectContent>{empleados.filter(e => e.estado !== "liquidado").map(e => <SelectItem key={e.id} value={e.id}>{e.nombre} {e.apellidos}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Año *</Label>
              <Input type="number" value={form.anio} onChange={e => { setForm(f => ({ ...f, anio: Number(e.target.value), total_salarios_computables: 0, monto_aguinaldo: 0 })); setDetalleCalculo(null); setErrorCalculo(''); }} />
            </div>
            <div className="space-y-1">
              <Label>Fecha de Cálculo</Label>
              <Input type="date" value={form.fecha_calculo} onChange={e => set("fecha_calculo", e.target.value)} />
            </div>
            <div className="col-span-2">
              <Button type="button" variant="outline" className="w-full border-blue-300 text-blue-700 hover:bg-blue-50"
                onClick={calcularAuto} disabled={calculando || !form.empleado_id}>
                {calculando ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Calculando...</> : <><Calculator className="w-4 h-4 mr-2" /> Calcular Automáticamente (Ley 2412 CR)</>}
              </Button>
            </div>
            {errorCalculo && <p role="alert" className="col-span-2 text-sm text-destructive">{errorCalculo}</p>}
            {detalleCalculo && (
              <div className="col-span-2 bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-800 space-y-1">
                <p className="font-semibold flex items-center gap-1"><Info className="w-3 h-3" /> Detalle del cálculo</p>
                <p>Período: <strong>{detalleCalculo.periodo_inicio}</strong> al <strong>{detalleCalculo.periodo_fin}</strong></p>
                <p>Meses con planillas incluidas: <strong>{detalleCalculo.meses_en_periodo}</strong>. El divisor siempre es 12.</p>
                <p><strong>{detalleCalculo.provisional ? 'Acumulado provisional' : 'Período cerrado'}</strong> · Corte: {detalleCalculo.fin_efectivo}</p>
                <p>{detalleCalculo.advertencia}</p>
              </div>
            )}
            <div className="space-y-1">
              <Label>Total Salarios Comp. (₡)</Label>
              <Input type="number" min="0" step="0.01" value={form.total_salarios_computables} onChange={e => { const total = Number(e.target.value); setForm(f => ({ ...f, total_salarios_computables: total, monto_aguinaldo: Math.round((total / 12 + Number.EPSILON) * 100) / 100 })); setDetalleCalculo(null); }} />
            </div>
            <div className="space-y-1">
              <Label>Monto Aguinaldo (₡)</Label>
              <Input type="number" value={form.monto_aguinaldo} readOnly />
            </div>
            <p className="col-span-2 text-xs text-muted-foreground">Registro manual: ingrese únicamente salarios computables documentados; el monto se divide siempre entre 12. No se aplican CCSS ni renta al aguinaldo legal. Las incapacidades y los períodos que cruzan el corte anual requieren revisión de sus bases salariales.</p>
            <div className="col-span-2 space-y-1">
              <Label>Estado</Label>
              <Select value={form.estado} onValueChange={v => set("estado", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="calculado">Calculado</SelectItem>
                  <SelectItem value="anulado">Anulado</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
            <Button className="bg-blue-700 hover:bg-blue-800" onClick={() => save.mutate(form)} disabled={save.isPending || calculando || !form.empleado_id || !!errorCalculo || (detalleCalculo && !detalleCalculo.registrable)}>
              {save.isPending ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}