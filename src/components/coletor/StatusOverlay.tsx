import { useEffect, useState } from "react";
import { Check, X, AlertTriangle } from "lucide-react";

export type OverlayType = "success" | "error" | "warning" | null;

interface StatusOverlayProps {
  type: OverlayType;
  message?: string;
  onDone?: () => void;
  duration?: number;
}

/** Feedback de tela cheia do coletor (junto com som e vibração), só com os tons do design system. */
const config = {
  success: { fundo: "bg-success/25", texto: "text-success", icon: Check, defaultMsg: "Confirmado" },
  error: { fundo: "bg-danger/25", texto: "text-danger", icon: X, defaultMsg: "Erro" },
  warning: { fundo: "bg-warning/25", texto: "text-warning", icon: AlertTriangle, defaultMsg: "Atenção" },
};

export function StatusOverlay({ type, message, onDone, duration = 800 }: StatusOverlayProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!type) { setVisible(false); return; }
    setVisible(true);
    const t = setTimeout(() => { setVisible(false); onDone?.(); }, duration);
    return () => clearTimeout(t);
  }, [type, duration, onDone]);

  if (!visible || !type) return null;
  const c = config[type];
  const Icon = c.icon;

  return (
    <div role="status" className={`fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 pointer-events-none animate-in fade-in duration-150 ${c.fundo} ${c.texto}`}>
      <Icon size={72} strokeWidth={3} aria-hidden="true" />
      <span className="mt-3 text-center text-metric">{message || c.defaultMsg}</span>
    </div>
  );
}
