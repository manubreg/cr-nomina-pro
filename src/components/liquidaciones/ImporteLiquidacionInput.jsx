import { useState } from "react";
import { Input } from "@/components/ui/input";

const formato = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export default function ImporteLiquidacionInput({ value, onChange, ...props }) {
  const [borrador, setBorrador] = useState(null);

  return (
    <Input
      {...props}
      type="text"
      inputMode="decimal"
      value={borrador ?? formato.format(Number(value) || 0)}
      onFocus={() => setBorrador(String(value ?? 0))}
      onBlur={() => setBorrador(null)}
      onChange={e => {
        const texto = e.target.value.replace(/,/g, "");
        if (!/^-?\d*(\.\d*)?$/.test(texto)) return;
        const monto = Number(texto);
        setBorrador(texto);
        onChange(Number.isFinite(monto) ? monto : 0);
      }}
    />
  );
}