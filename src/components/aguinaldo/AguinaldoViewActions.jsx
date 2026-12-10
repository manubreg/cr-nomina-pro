import { Maximize2, Minimize2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AguinaldoViewActions({ expanded, onToggle, loading }) {
  const ViewIcon = expanded ? Minimize2 : Maximize2;
  return (
    <>
      <Button type="button" variant="outline" onClick={onToggle} aria-pressed={expanded}>
        <ViewIcon className="h-4 w-4" /> {expanded ? "Restaurar vista" : "Maximizar vista"}
      </Button>
      <Button type="button" variant="outline" onClick={() => window.print()} disabled={loading}>
        <Printer className="h-4 w-4" /> Imprimir en PDF
      </Button>
    </>
  );
}