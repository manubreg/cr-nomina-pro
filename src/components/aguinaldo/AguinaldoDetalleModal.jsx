import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Banknote, Loader2, Maximize2, Minimize2, Printer } from "lucide-react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import AguinaldoCalculoDetalle from "@/components/aguinaldo/AguinaldoCalculoDetalle";
import "@/components/aguinaldo/aguinaldo-print.css";

export default function AguinaldoDetalleModal({ registro, empleado, onClose, onConfirmarPago }) {
  const [maximizado, setMaximizado] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["detalleAguinaldo", registro.id],
    staleTime: 0,
    queryFn: async () => {
      const response = await base44.functions.invoke("calcularAguinaldo", {
        empleado_id: registro.empleado_id,
        empresa_id: registro.empresa_id,
        anio: registro.anio,
        visualizar: true,
      });
      if (!response.data?.ok) throw new Error(response.data?.error || "No se pudo obtener el detalle.");
      return response.data.resultado;
    },
    retry: false,
  });
  return (
    <Dialog open onOpenChange={value => { if (!value) onClose(); }}>
      <DialogContent className={`aguinaldo-print-dialog content-start overflow-y-auto ${maximizado ? "h-[calc(100dvh_-_1rem)] w-[calc(100%_-_1rem)] max-w-none" : "max-w-3xl max-h-[85vh]"}`}>
        <DialogHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pr-8 text-left print:pr-0">
          <DialogTitle>Detalle de aguinaldo · {registro.anio}</DialogTitle>
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button type="button" variant="outline" size="sm" onClick={() => setMaximizado(valor => !valor)}>
              {maximizado ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
              {maximizado ? "Restaurar tamaño" : "Maximizar"}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={!data || isLoading || !!error} onClick={() => window.print()}>
              <Printer aria-hidden="true" /> Imprimir en PDF
            </Button>
            {onConfirmarPago && <Button type="button" variant="outline" size="sm" onClick={onConfirmarPago}><Banknote aria-hidden="true" /> Marcar pagado</Button>}
            {registro.estado === 'pagado' && registro.planilla_id && <Button asChild variant="outline" size="sm"><Link to={`/Planillas?planilla=${encodeURIComponent(registro.planilla_id)}`}>Ver planilla pagada</Link></Button>}
          </div>
        </DialogHeader>
        <p className="font-medium">{empleado || "Empleado"} · Fecha de cálculo guardada: {registro.fecha_calculo || "—"}{registro.estado === 'pagado' && ' · Pagado'}</p>
        {isLoading && <div className="flex items-center justify-center gap-2 p-8 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />Cargando desglose...</div>}
        {error && <div role="alert" className="space-y-2 text-destructive"><p>{error.message}</p><Button variant="outline" onClick={() => refetch()}>Reintentar</Button></div>}
        {data && <AguinaldoCalculoDetalle registro={registro} resultado={data} />}
        <div className="flex justify-end print:hidden"><Button variant="outline" onClick={onClose}>Cerrar</Button></div>
      </DialogContent>
    </Dialog>
  );
}