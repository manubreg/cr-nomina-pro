import { Download, FileText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { Button } from '@/components/ui/button';

const monto = (v, decimales = 0) => Number(v).toLocaleString('en-US', { maximumFractionDigits: decimales });
const periodo = anio => `01/12/${anio - 1} al 30/11/${anio}`;
const fecha = valor => valor?.split('-').reverse().join('/') || 'No registrada';

function descargarPDF(boleta, empleado, empresa) {
  const doc = new jsPDF();
  doc.setFillColor(30, 64, 175);
  doc.rect(0, 0, 210, 37, 'F');
  doc.setTextColor(255);
  doc.setFontSize(17);
  doc.text(`Boleta de aguinaldo ${boleta.anio}`, 16, 23);
  doc.setTextColor(30);
  doc.setFontSize(11);
  const filas = [empresa && `Empresa: ${empresa}`, `Empleado: ${empleado}`, `Período: ${periodo(boleta.anio)}`, `Fecha de pago: ${fecha(boleta.fecha_pago)}`, 'Estado: Pagado'].filter(Boolean);
  let y = 51;
  for (const fila of filas) {
    const lineas = doc.splitTextToSize(fila, 178);
    doc.text(lineas, 16, y);
    y += 4.5 * lineas.length + 4;
  }
  doc.setFont('helvetica', 'bold');
  doc.text(`Monto pagado: CRC ${monto(boleta.monto, 2)}`, 16, y + 5);
  doc.save(`Boleta_Aguinaldo_${boleta.anio}.pdf`);
}

export default function BoletaAguinaldo({ boleta, empleado, empresa }) {
  return (
    <details className="rounded-xl border bg-card text-card-foreground">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl p-4 hover:bg-muted">
        <span className="flex items-center gap-3 text-sm font-semibold"><FileText className="size-4 shrink-0" />Aguinaldo {boleta.anio}</span>
        <span className="text-right text-sm font-semibold">₡ {monto(boleta.monto)} <span className="block text-xs font-normal text-muted-foreground">Pagado · Ver detalle</span></span>
      </summary>
      <div className="space-y-3 border-t p-4 text-sm">
        <p><strong>Empleado:</strong> {empleado}</p>
        <p><strong>Período:</strong> {periodo(boleta.anio)}</p>
        <p><strong>Fecha de pago:</strong> {fecha(boleta.fecha_pago)}</p>
        <Button type="button" onClick={() => descargarPDF(boleta, empleado, empresa)}><Download />Descargar PDF</Button>
      </div>
    </details>
  );
}