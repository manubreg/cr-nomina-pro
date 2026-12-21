import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Plus, Briefcase, Calculator, Loader2, Info, Upload } from "lucide-react";
import ImportarLiquidacionesModal from "@/components/liquidaciones/ImportarLiquidacionesModal";
import ImporteLiquidacionInput from "@/components/liquidaciones/ImporteLiquidacionInput";
import { useEmpresaContext } from "@/components/EmpresaContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";

const estadoColor = { borrador: "bg-gray-100 text-gray-600", aprobada: "bg-emerald-100 text-emerald-700", pagada: "bg-purple-100 text-purple-700", anulada: "bg-red-100 text-red-600" };
const motivos = ["renuncia","despido_sin_causa","despido_con_causa","mutuo_acuerdo","fin_contrato","fallecimiento","otro"];
const emptyLiq = { empleado_id: "", empresa_id: "", fecha_salida: "", motivo_salida: "renuncia", salario_promedio: 0, preaviso: 0, cesantia: 0, vacaciones_pendientes: 0, dias_vacaciones_pendientes: 0, aguinaldo_proporcional: 0, salario_pendiente: 0, deducciones_finales: 0, total_liquidacion: 0, neto_liquidar: 0, estado: "borrador", observaciones: "" };

export default function Liquidaciones() {
  const qc = useQueryClient();
  const { empresaId, filterByEmpresa } = useEmpresaContext();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyLiq);
  const [editing, setEditing] = useState(null);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const recalcularNeto = (f) => {
    const total = (Number(f.preaviso)||0) + (Number(f.cesantia)||0) + (Number(f.vacaciones_pendientes)||0) + (Number(f.aguinaldo_proporcional)||0) + (Number(f.salario_pendiente)||0);
    const neto = total - (Number(f.deducciones_finales)||0);
    return { ...f, total_liquidacion: Math.round(total * 100) / 100, neto_liquidar: Math.round(neto * 100) / 100 };
  };
  const setCalc = (k, v) => setForm(f => recalcularNeto({ ...f, [k]: v }));

  const { data: liquidacionesRaw = [], isLoading } = useQuery({ queryKey: ["liquidaciones", empresaId], queryFn: () => base44.entities.Liquidacion.list("-fecha_salida") });
  const liquidaciones = filterByEmpresa(liquidacionesRaw);
  const { data: empleados = [] } = useQuery({ queryKey: ["empleados"], queryFn: () => base44.entities.Empleado.list() });
  const empleadoMap = Object.fromEntries(empleados.map(e => [e.id, `${e.nombre} ${e.apellidos}`]));
  const empleadosActivos = empleados.filter(e => e.estado !== 'liquidado');

  const save = useMutation({
    mutationFn: async (data) => {
      const liq = editing ? await base44.entities.Liquidacion.update(editing, data) : await base44.entities.Liquidacion.create(data);
      let sync = null;
      if (data.estado === "aprobada") {
        const res = await base44.functions.invoke('generarPlanillaLiquidacion', { liquidacion_id: liq.id });
        sync = res.data;
      }
      return { liq, sync };
    },
    onSuccess: ({ sync }) => {
      qc.invalidateQueries(["liquidaciones"]);
      qc.invalidateQueries(["planillas"]);
      setOpen(false);
      if (sync?.ok) toast({ title: "Planilla de liquidación generada", description: sync.mensaje });
    },
  });

  const [importOpen, setImportOpen] = useState(false);
  const [calculando, setCalculando] = useState(false);
  const [detalleCalculo, setDetalleCalculo] = useState(null);
  const [preavisoOpcion, setPreavisoOpcion] = useState("pagar");
  const [preavisoDias, setPreavisoDias] = useState("");

  const calcularAuto = async () => {
    if (!form.empleado_id || !form.fecha_salida || !form.motivo_salida) return;
    setCalculando(true);
    setDetalleCalculo(null);
    const res = await base44.functions.invoke('calcularLiquidacion', {
      empleado_id: form.empleado_id,
      fecha_salida: form.fecha_salida,
      motivo_salida: form.motivo_salida,
      empresa_id: form.empresa_id || empresaId,
      preaviso_opcion: preavisoOpcion,
      preaviso_dias: preavisoOpcion === "dias_pendientes" ? Number(preavisoDias) || 0 : undefined,
    });
    if (res.data?.ok) {
      const r = res.data.resultado;
      setForm(f => recalcularNeto({ ...f, ...r }));
      setDetalleCalculo({ ...r._detalle, dias_vacaciones_pendientes: r.dias_vacaciones_pendientes });
    }
    setCalculando(false);
  };

  const openNew = () => { setForm({ ...emptyLiq, empresa_id: empresaId || "" }); setEditing(null); setDetalleCalculo(null); setPreavisoOpcion("pagar"); setPreavisoDias(""); setOpen(true); };
  const openEdit = (l) => { setForm(l); setEditing(l.id); setDetalleCalculo(null); setPreavisoOpcion("pagar"); setPreavisoDias(""); setOpen(true); };

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Liquidaciones</h1>
          <p className="text-gray-500 text-sm mt-1">{liquidaciones.length} liquidaciones registradas</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="w-4 h-4 mr-2" /> Importar Excel
          </Button>
          <Button onClick={openNew} className="bg-blue-700 hover:bg-blue-800">
            <Plus className="w-4 h-4 mr-2" /> Nueva Liquidación
          </Button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {isLoading ? <div className="p-8 text-center text-gray-400">Cargando...</div> : liquidaciones.length === 0 ? (
          <div className="p-12 text-center"><Briefcase className="w-10 h-10 mx-auto mb-3 text-gray-300" /><p className="text-gray-400">Sin liquidaciones</p></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Empleado</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase hidden md:table-cell">F. Salida</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase hidden md:table-cell">Motivo</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Neto</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Estado</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {liquidaciones.map(l => (
                  <tr key={l.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-800">{empleadoMap[l.empleado_id] || "—"}</td>
                    <td className="px-4 py-3 text-gray-600 hidden md:table-cell">{l.fecha_salida}</td>
                    <td className="px-4 py-3 text-gray-600 hidden md:table-cell capitalize text-xs">{l.motivo_salida?.replace(/_/g," ")}</td>
                    <td className="px-4 py-3 text-right font-bold text-blue-700 font-mono">₡ {Number(l.neto_liquidar).toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
                    <td className="px-4 py-3"><Badge className={estadoColor[l.estado]}>{l.estado}</Badge></td>
                    <td className="px-4 py-3 text-right"><button onClick={() => openEdit(l)} className="text-xs text-blue-600 hover:underline">Editar</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editing ? "Editar Liquidación" : "Nueva Liquidación"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-4 mt-2">
            <div className="col-span-2 space-y-1">
              <Label>Empleado *</Label>
              <Select value={form.empleado_id} onValueChange={v => set("empleado_id", v)}>
                <SelectTrigger><SelectValue placeholder="Seleccionar empleado" /></SelectTrigger>
                <SelectContent>{empleadosActivos.map(e => <SelectItem key={e.id} value={e.id}>{e.nombre} {e.apellidos}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Fecha de Salida *</Label>
              <Input type="date" value={form.fecha_salida} onChange={e => set("fecha_salida", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Motivo de Salida *</Label>
              <Select value={form.motivo_salida} onValueChange={v => set("motivo_salida", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{motivos.map(m => <SelectItem key={m} value={m}>{m.replace(/_/g," ")}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Se ha ejercido el preaviso</Label>
              <Select value={preavisoOpcion} onValueChange={setPreavisoOpcion}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="trabajado">Preaviso trabajado total</SelectItem>
                  <SelectItem value="pagar">Preaviso a pagar total</SelectItem>
                  <SelectItem value="dias_pendientes">Días pendientes de preaviso</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {preavisoOpcion === "dias_pendientes" && (
              <div className="space-y-1">
                <Label>Días pendientes de preaviso</Label>
                <Input type="number" min="0" value={preavisoDias} onChange={e => setPreavisoDias(e.target.value)} placeholder="Días que no se trabajaron" />
              </div>
            )}
            {/* Botón calcular automático */}
            <div className="col-span-2">
              <Button type="button" variant="outline" className="w-full border-blue-300 text-blue-700 hover:bg-blue-50"
                onClick={calcularAuto} disabled={calculando || !form.empleado_id || !form.fecha_salida}>
                {calculando ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Calculando...</> : <><Calculator className="w-4 h-4 mr-2" /> Calcular Automáticamente (Ley CR)</>}
              </Button>
            </div>
            {detalleCalculo && (
              <div className="col-span-2 bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-800 space-y-1">
                <p className="font-semibold flex items-center gap-1"><Info className="w-3 h-3" /> Detalle del cálculo</p>
                <p>Antigüedad: <strong>{detalleCalculo.anios_servicio} años</strong> ({detalleCalculo.dias_servicio} días)</p>
                <p>Salario diario: <strong>₡ {Number(detalleCalculo.salario_diario).toLocaleString("en-US", { maximumFractionDigits: 0 })}</strong></p>
                {detalleCalculo.fuente_salario && (
                  <p>Salario promedio: <strong>{detalleCalculo.fuente_salario}</strong></p>
                )}
                {detalleCalculo.salarios_mensuales?.length > 0 && (
                  <div className="mt-1 border-t border-emerald-200 pt-1">
                    <p className="font-semibold">Salarios por mes (solo meses completos entran al promedio)</p>
                    {detalleCalculo.salarios_mensuales.map(s => {
                      const [y, m] = s.mes.split("-");
                      const nombresMes = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];
                      return (
                        <p key={s.mes} className="flex justify-between pr-1">
                          <span>{nombresMes[Number(m) - 1]} {y}{s.completo ? "" : " (parcial, no entra al promedio)"}</span>
                          <span>₡ {Number(s.salario).toLocaleString("en-US", { maximumFractionDigits: 0 })}</span>
                        </p>
                      );
                    })}
                  </div>
                )}
                <p>Meses aguinaldo: <strong>{detalleCalculo.meses_aguinaldo}</strong></p>
                {detalleCalculo.dias_preaviso_pagados != null && (
                  <p>Preaviso: <strong>{detalleCalculo.dias_preaviso_pagados} días</strong> {detalleCalculo.preaviso_opcion === "trabajado" ? "(ejercido, sin pago)" : "a pagar"}</p>
                )}
                {detalleCalculo.dias_cesantia != null && (
                  <p>Cesantía (art. 29): <strong>{detalleCalculo.dias_cesantia} días de salario</strong></p>
                )}
                {detalleCalculo.dias_vacaciones_pendientes != null && (
                  <p>Vacaciones: <strong>{detalleCalculo.dias_vacaciones_pendientes} días pendientes</strong> ({Math.floor(detalleCalculo.dias_vacaciones_devengados)} acumulados menos {detalleCalculo.dias_vacaciones_tomados} tomados con goce). Los permisos sin goce no se descuentan de este saldo.</p>
                )}
                {detalleCalculo.dias_salario_pendiente != null && (
                  <p>Salario pendiente: <strong>{detalleCalculo.dias_salario_pendiente} días</strong>
                    {detalleCalculo.ultimo_periodo_pagado
                      ? ` desde el último período pagado (${detalleCalculo.ultimo_periodo_pagado})`
                      : " (estimado por frecuencia de pago)"}
                  </p>
                )}
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="liq-salario-promedio">Salario Promedio (₡)</Label>
              <ImporteLiquidacionInput id="liq-salario-promedio" value={form.salario_promedio} onChange={v => set("salario_promedio", v)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="liq-preaviso">Preaviso (₡)</Label>
              <ImporteLiquidacionInput id="liq-preaviso" value={form.preaviso} onChange={v => setCalc("preaviso", v)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="liq-cesantia">Cesantía (₡)</Label>
              <ImporteLiquidacionInput id="liq-cesantia" value={form.cesantia} onChange={v => setCalc("cesantia", v)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="liq-vacaciones">
                Vacaciones Pendientes (₡)
                {Number(form.dias_vacaciones_pendientes) > 0 && (
                  <span className="text-blue-600 font-semibold"> · {Number(form.dias_vacaciones_pendientes).toLocaleString("es-CR", { maximumFractionDigits: 2 })} días</span>
                )}
              </Label>
              <ImporteLiquidacionInput id="liq-vacaciones" value={form.vacaciones_pendientes} onChange={v => setCalc("vacaciones_pendientes", v)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="liq-aguinaldo">Aguinaldo Proporcional (₡)</Label>
              <ImporteLiquidacionInput id="liq-aguinaldo" value={form.aguinaldo_proporcional} onChange={v => setCalc("aguinaldo_proporcional", v)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="liq-salario-pendiente">Salario Pendiente (₡)</Label>
              <ImporteLiquidacionInput id="liq-salario-pendiente" value={form.salario_pendiente} onChange={v => setCalc("salario_pendiente", v)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="liq-deducciones">Deducciones Finales (₡)</Label>
              <ImporteLiquidacionInput id="liq-deducciones" value={form.deducciones_finales} onChange={v => setCalc("deducciones_finales", v)} />
            </div>
            <div className="col-span-2 bg-blue-50 rounded-lg p-3 grid grid-cols-2 gap-2">
              <div>
                <p className="text-xs text-gray-500">Total Liquidación</p>
                <p className="font-bold text-gray-800 text-lg">₡ {Number(form.total_liquidacion).toLocaleString("en-US", { maximumFractionDigits: 2 })}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Neto a Liquidar</p>
                <p className="font-bold text-blue-700 text-lg">₡ {Number(form.neto_liquidar).toLocaleString("en-US", { maximumFractionDigits: 2 })}</p>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Estado</Label>
              <Select value={form.estado} onValueChange={v => set("estado", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="borrador">Borrador</SelectItem>
                  <SelectItem value="aprobada">Aprobada</SelectItem>
                  <SelectItem value="pagada">Pagada</SelectItem>
                  <SelectItem value="anulada">Anulada</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Observaciones</Label>
              <Input value={form.observaciones} onChange={e => set("observaciones", e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button className="bg-blue-700 hover:bg-blue-800" onClick={() => save.mutate({ ...form, detalle_calculo: detalleCalculo ? JSON.stringify(detalleCalculo) : form.detalle_calculo })} disabled={save.isPending}>
              {save.isPending ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <ImportarLiquidacionesModal
        open={importOpen}
        onOpenChange={setImportOpen}
        empresaId={empresaId}
        empleados={empleados}
        onSuccess={() => qc.invalidateQueries(["liquidaciones"])}
      />
    </div>
  );
}