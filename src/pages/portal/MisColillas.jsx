import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { FileText, ChevronDown, ChevronUp, Download } from "lucide-react";
import { jsPDF } from "jspdf";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import BoletaAguinaldo from "@/components/portal/BoletaAguinaldo";

const formatCRC = (v) => `₡ ${Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const formatUSD = (v) => `$${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatCurrency = (v, moneda) => moneda === "USD" ? formatUSD(v) : formatCRC(v);

// Para PDF usamos texto plano sin caracteres especiales
const formatPDF = (v, moneda) => {
  const num = Number(v || 0).toLocaleString("es-CR");
  return moneda === "USD" ? `$${num}` : `CRC ${num}`;
};

function descargarPDF({ detalle, movimientos, periodo, monedaEmpleado, empleadoNombre, empresa }) {
  const doc = new jsPDF();
  const ingresos = movimientos.filter(m => m.tipo_movimiento === "ingreso");
  const deducciones = movimientos.filter(m => m.tipo_movimiento === "deduccion");
  const periodLabel = periodo ? `${periodo.fecha_inicio} al ${periodo.fecha_fin}` : "Periodo";

  const nombreEmpresa = empresa?.nombre_comercial || empresa?.nombre_legal || "Empresa";
  const cedulaEmpresa = empresa?.cedula_juridica ? `Cedula Juridica: ${empresa.cedula_juridica}` : "";
  const telEmpresa = empresa?.telefono ? `Tel: ${empresa.telefono}` : "";
  const correoEmpresa = empresa?.correo || "";
  const dirEmpresa = empresa?.direccion || "";

  // ── Cabecera con info de empresa ──
  doc.setFillColor(30, 64, 175);
  doc.rect(0, 0, 210, 38, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text(nombreEmpresa, 14, 12);

  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  let hx = 14;
  if (cedulaEmpresa) { doc.text(cedulaEmpresa, hx, 19); hx += 60; }
  if (telEmpresa)    { doc.text(telEmpresa, hx, 19);    hx += 45; }
  if (correoEmpresa) { doc.text(correoEmpresa, hx, 19); }
  if (dirEmpresa)    { doc.text(dirEmpresa, 14, 25); }

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("Colilla de Pago", 14, 33);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text(`Periodo: ${periodLabel}`, 100, 33);

  // ── Info empleado ──
  doc.setTextColor(30, 30, 30);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("Empleado:", 14, 48);
  doc.setFont("helvetica", "normal");
  doc.text(empleadoNombre || "—", 50, 48);
  doc.setFont("helvetica", "bold");
  doc.text("Moneda:", 14, 55);
  doc.setFont("helvetica", "normal");
  doc.text(monedaEmpleado, 50, 55);

  doc.setDrawColor(200, 200, 200);
  doc.line(14, 60, 196, 60);

  let y = 68;

  // ── Ingresos ──
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(5, 150, 105);
  doc.text("INGRESOS", 14, y);
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(50, 50, 50);
  ingresos.forEach(m => {
    doc.text(m.descripcion || m.concepto_id || "—", 14, y);
    doc.text(formatPDF(m.monto, monedaEmpleado), 196, y, { align: "right" });
    y += 7;
  });
  doc.setFont("helvetica", "bold");
  doc.setTextColor(5, 150, 105);
  doc.text("Total Ingresos", 14, y);
  doc.text(formatPDF(detalle.ingresos_totales, monedaEmpleado), 196, y, { align: "right" });
  y += 10;

  // ── Deducciones ──
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(220, 38, 38);
  doc.text("DEDUCCIONES", 14, y);
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(50, 50, 50);
  deducciones.forEach(m => {
    doc.text(m.descripcion || m.concepto_id || "—", 14, y);
    doc.text(formatPDF(m.monto, monedaEmpleado), 196, y, { align: "right" });
    y += 7;
  });
  doc.setFont("helvetica", "bold");
  doc.setTextColor(220, 38, 38);
  doc.text("Total Deducciones", 14, y);
  doc.text(formatPDF(detalle.deducciones_totales, monedaEmpleado), 196, y, { align: "right" });
  y += 12;

  // ── Neto ──
  doc.setFillColor(239, 246, 255);
  doc.roundedRect(14, y, 182, 14, 3, 3, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(30, 64, 175);
  doc.text("NETO A PAGAR", 20, y + 9);
  doc.text(formatPDF(detalle.neto_pagar, monedaEmpleado), 190, y + 9, { align: "right" });

  // ── Pie de página ──
  doc.setFontSize(8);
  doc.setFont("helvetica", "italic");
  doc.setTextColor(150, 150, 150);
  doc.text("Documento generado electronicamente - No requiere firma", 105, 285, { align: "center" });

  doc.save(`colilla_${periodLabel.replace(/ /g, "_")}.pdf`);
}

function ColillaCard({ detalle, movimientos, periodo, monedaEmpleado, empleadoNombre, empresa }) {
  const [expanded, setExpanded] = useState(false);
  const ingresos = movimientos.filter(m => m.tipo_movimiento === "ingreso");
  const deducciones = movimientos.filter(m => m.tipo_movimiento === "deduccion");
  const periodLabel = periodo ? `${periodo.fecha_inicio} al ${periodo.fecha_fin}` : "Periodo";

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <button
        className="w-full flex items-center justify-between p-4 hover:bg-gray-50 transition-colors"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center">
            <FileText className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-left">
            <p className="font-semibold text-gray-800 text-sm">{periodLabel}</p>
            <p className="text-xs text-gray-400">Planilla ordinaria</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="text-xs text-gray-400">Neto a pagar</p>
            <p className="font-bold text-blue-700">{formatCurrency(detalle.neto_pagar, monedaEmpleado)}</p>
            <p className="text-xs text-gray-400 mt-0.5">{monedaEmpleado}</p>
          </div>
          {expanded ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-gray-100 p-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase mb-2">Ingresos</p>
              {ingresos.map(m => (
                <div key={m.id} className="flex justify-between text-sm py-1.5 border-b border-gray-50">
                  <span className="text-gray-700">{m.descripcion || m.concepto_id}</span>
                  <span className="font-medium text-emerald-700">{formatCurrency(m.monto, monedaEmpleado)}</span>
                </div>
              ))}
              <div className="flex justify-between text-sm font-bold pt-2">
                <span>Total Ingresos</span>
                <span className="text-emerald-700">{formatCurrency(detalle.ingresos_totales, monedaEmpleado)}</span>
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase mb-2">Deducciones</p>
              {deducciones.map(m => (
                <div key={m.id} className="flex justify-between text-sm py-1.5 border-b border-gray-50">
                  <span className="text-gray-700">{m.descripcion || m.concepto_id}</span>
                  <span className="font-medium text-red-600">{formatCurrency(m.monto, monedaEmpleado)}</span>
                </div>
              ))}
              <div className="flex justify-between text-sm font-bold pt-2">
                <span>Total Deducciones</span>
                <span className="text-red-600">{formatCurrency(detalle.deducciones_totales, monedaEmpleado)}</span>
              </div>
            </div>
            <div className="md:col-span-2 bg-blue-50 rounded-lg p-3 flex justify-between items-center">
              <span className="font-semibold text-gray-700">NETO A PAGAR</span>
              <span className="text-xl font-bold text-blue-700">{formatCurrency(detalle.neto_pagar, monedaEmpleado)}</span>
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <button
              onClick={(e) => {
                e.stopPropagation();
                descargarPDF({ detalle, movimientos, periodo, monedaEmpleado, empleadoNombre, empresa });
              }}
              className="flex items-center gap-2 text-sm px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg transition-colors"
            >
              <Download className="w-4 h-4" /> Descargar PDF
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MisColillas() {
  const [detalles, setDetalles] = useState([]);
  const [movimientos, setMovimientos] = useState([]);
  const [planillas, setPlanillas] = useState([]);
  const [periodos, setPeriodos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [empleadoId, setEmpleadoId] = useState(null);
  const [monedaEmpleado, setMonedaEmpleado] = useState("CRC");
  const [empleadoNombre, setEmpleadoNombre] = useState("");
  const [empresa, setEmpresa] = useState(null);
  const [errorColillas, setErrorColillas] = useState(false);
  const { user } = useAuth();
  const aguinaldos = useInfiniteQuery({
    queryKey: ['mis-boletas-aguinaldo', user?.id, user?.empleado_id],
    enabled: !!user?.empleado_id,
    initialPageParam: null,
    queryFn: async ({ pageParam }) => (await base44.functions.invoke('listarMisBoletasAguinaldo', { cursor: pageParam })).data,
    getNextPageParam: page => page.next_cursor || undefined,
  });
  const paginasAguinaldo = aguinaldos.data?.pages || [];
  const boletasAguinaldo = paginasAguinaldo.flatMap(page => page.items);

  useEffect(() => {
    base44.auth.me().then(async (me) => {
      if (!me?.empleado_id) { setLoading(false); return; }
      setEmpleadoId(me.empleado_id);
      const [dets, movs, pers, emps] = await Promise.all([
        base44.entities.PlanillaDetalle.filter({ empleado_id: me.empleado_id }),
        base44.entities.MovimientoPlanilla.filter({ empleado_id: me.empleado_id }),
        base44.entities.PeriodoPlanilla.list(),
        base44.entities.Empleado.filter({ id: me.empleado_id }),
      ]);
      const ids = [...new Set(dets.map(d => d.planilla_id))];
      const plans = ids.length ? await base44.entities.Planilla.filter({ id: { $in: ids } }, '-created_date', ids.length) : [];
      const empleado = emps[0];
      setMonedaEmpleado(empleado?.moneda || "CRC");
      setEmpleadoNombre(empleado ? `${empleado.nombre} ${empleado.apellidos}` : "");
      // Cargar empresa del empleado
      if (empleado?.empresa_id) {
        const empresas = await base44.entities.Empresa.filter({ id: empleado.empresa_id });
        setEmpresa(empresas[0] || null);
      }
      setDetalles(dets);
      setMovimientos(movs);
      setPlanillas(plans);
      setPeriodos(pers);
    }).catch(error => {
      if (error.status === 401) base44.auth.redirectToLogin(window.location.href);
      else setErrorColillas(true);
    }).finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="p-8 text-center text-gray-400">Cargando colillas...</div>;
  if (!empleadoId) return <div className="p-8 text-center text-gray-400">No se encontró vínculo con empleado.</div>;

  const planillaMap = Object.fromEntries(planillas.map(p => [p.id, p]));
  const periodoMap = Object.fromEntries(periodos.map(p => [p.id, p]));
  const planillasAguinaldo = new Set(planillas.filter(p => p.tipo_planilla === 'aguinaldo').map(p => p.id));
  for (const mov of movimientos) {
    if (mov.descripcion === 'Aguinaldo' && mov.origen === 'automatico' && mov.referencia_origen_id) planillasAguinaldo.add(mov.planilla_id);
  }
  const otrosDetalles = detalles.filter(d => !planillasAguinaldo.has(d.planilla_id));
  const cantidad = otrosDetalles.length + boletasAguinaldo.length;

  return (
    <div className="p-6 space-y-5 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Mis Boletas de Pago</h1>
        <p className="text-gray-500 text-sm mt-1">{cantidad} {aguinaldos.hasNextPage ? 'recibos cargados' : 'recibos disponibles'}</p>
      </div>

      {errorColillas && <p role="alert" className="text-sm text-destructive">No se pudieron cargar las otras boletas de pago.</p>}
      {aguinaldos.isPending && <p className="text-sm text-muted-foreground">Cargando boletas de aguinaldo…</p>}
      {aguinaldos.isError && <div role="alert" className="flex items-center gap-3 text-sm text-destructive">No se pudieron cargar las boletas de aguinaldo.<Button variant="outline" size="sm" onClick={() => aguinaldos.hasNextPage ? aguinaldos.fetchNextPage() : aguinaldos.refetch()}>Reintentar</Button></div>}
      {paginasAguinaldo.flatMap(page => page.items.map(boleta => <BoletaAguinaldo key={boleta.id} boleta={boleta} empleado={page.empleado} empresa={page.empresa} />))}
      {aguinaldos.hasNextPage && !aguinaldos.isError && <Button variant="outline" disabled={aguinaldos.isFetchingNextPage} onClick={() => aguinaldos.fetchNextPage()}>{aguinaldos.isFetchingNextPage ? 'Cargando…' : 'Cargar más boletas de aguinaldo'}</Button>}

      {cantidad === 0 && !errorColillas && aguinaldos.isSuccess && !aguinaldos.hasNextPage ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <FileText className="w-10 h-10 mx-auto mb-3 text-gray-300" />
          <p className="text-gray-400">No hay colillas de pago disponibles aún</p>
        </div>
      ) : (
        <div className="space-y-3">
          {otrosDetalles.map(det => {
            const planilla = planillaMap[det.planilla_id];
            const periodo = planilla ? periodoMap[planilla.periodo_id] : null;
            const movsDet = movimientos.filter(m => m.planilla_id === det.planilla_id);
            return (
              <ColillaCard
                key={det.id}
                detalle={det}
                movimientos={movsDet}
                periodo={periodo}
                monedaEmpleado={monedaEmpleado}
                empleadoNombre={empleadoNombre}
                empresa={empresa}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}