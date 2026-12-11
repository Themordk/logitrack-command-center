import { useRef, useEffect, useState } from "react";
import { ScanLine } from "lucide-react";
import { useFeedback } from "@/hooks/useFeedback";
import { EVENTO_REFOCAR_LEITURA } from "@/lib/coletorFoco";

interface ScanFieldProps {
  label?: string;
  lastScanned?: string;
  onScan: (code: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Called when scan is rejected (triggers error feedback) */
  onError?: () => void;
  /** Suppress virtual keyboard for hardware scanners */
  suppressKeyboard?: boolean;
  /** Versão compacta (60px) em linha */
  compact?: boolean;
  /** Borda verde sólida (somente no modo compact) */
  confirmado?: boolean;
}

export function ScanField({
  label = "Escanear código",
  lastScanned,
  onScan,
  disabled,
  placeholder = "Aguardando leitura…",
  suppressKeyboard,
  compact,
  confirmado,
}: ScanFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const feedback = useFeedback();

  // Read preference from localStorage if not explicitly set
  const shouldSuppressKeyboard = suppressKeyboard ?? localStorage.getItem("coletor_tipo_dispositivo") === "coletor";

  // Use readOnly to suppress virtual keyboard without blocking hardware scanner IME
  const [isReadOnly, setIsReadOnly] = useState(shouldSuppressKeyboard);

  useEffect(() => {
    if (!disabled) inputRef.current?.focus();
  }, [disabled]);

  // Re-focus when overlays close
  useEffect(() => {
    const handleFocus = () => {
      if (!disabled) {
        setTimeout(() => inputRef.current?.focus(), 100);
      }
    };
    document.addEventListener("visibilitychange", handleFocus);
    // Um aviso do coletor fechou (erro de leitura, por exemplo): volta a focar para o operador bipar de novo
    window.addEventListener(EVENTO_REFOCAR_LEITURA, handleFocus);
    return () => {
      document.removeEventListener("visibilitychange", handleFocus);
      window.removeEventListener(EVENTO_REFOCAR_LEITURA, handleFocus);
    };
  }, [disabled]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // On first keydown, unlock the input so scanner/keyboard input flows through
    if (shouldSuppressKeyboard && isReadOnly) {
      setIsReadOnly(false);
    }

    if (e.key === "Enter" && value.trim()) {
      feedback.success();
      onScan(value.trim());
      setValue("");
      // Re-lock to suppress keyboard on next focus
      if (shouldSuppressKeyboard) {
        setIsReadOnly(true);
      }
    }
  };

  const handleBlur = () => {
    // Re-lock when losing focus so virtual keyboard won't appear on re-focus
    if (shouldSuppressKeyboard) {
      setIsReadOnly(true);
    }
  };

  if (compact) {
    return (
      <div
        className={`relative flex h-[60px] shrink-0 cursor-text items-center gap-3 rounded-lg border-2 bg-card px-3 ${
          confirmado ? "border-solid border-success" : "border-dashed border-primary/40"
        }`}
        onClick={() => inputRef.current?.focus()}
      >
        <ScanLine className={`h-5 w-5 shrink-0 ${confirmado ? "text-success" : "text-primary"}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-medium text-foreground">{label}</p>
          <p className={`truncate text-body ${lastScanned ? "font-mono text-muted-foreground" : "text-muted-foreground"}`}>
            {lastScanned || placeholder}
          </p>
        </div>
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          disabled={disabled}
          readOnly={shouldSuppressKeyboard && isReadOnly}
          aria-label={label}
          className="absolute inset-0 opacity-0 w-full h-full cursor-text"
          autoComplete="off"
        />
      </div>
    );
  }

  return (
    <div
      className="relative rounded-xl border-2 border-dashed border-primary/40 bg-card p-3 flex flex-col items-center gap-1.5 cursor-text"
      onClick={() => inputRef.current?.focus()}
    >
      <ScanLine size={26} className="text-primary" />
      <span className="text-sm font-semibold text-muted-foreground">{label}</span>
      {lastScanned && (
        <span className="text-xs text-muted-foreground">Último: <span className="font-mono font-bold text-foreground">{lastScanned}</span></span>
      )}
      {!lastScanned && (
        <span className="text-xs text-muted-foreground/60">{placeholder}</span>
      )}
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        disabled={disabled}
        readOnly={shouldSuppressKeyboard && isReadOnly}
        aria-label={label}
        className="absolute inset-0 opacity-0 w-full h-full cursor-text"
        autoComplete="off"
      />
    </div>
  );
}
