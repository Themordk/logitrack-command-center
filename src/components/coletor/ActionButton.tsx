import { Loader2 } from "lucide-react";

interface ActionButtonProps {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: "primary" | "success" | "danger" | "warning" | "secondary";
  type?: "button" | "submit";
  className?: string;
}

/** Cores só dos tokens do design system (seguem o tema); ação principal = primary. */
const variantStyles: Record<string, string> = {
  primary: "bg-primary text-primary-foreground active:bg-primary/85",
  success: "bg-success text-success-foreground active:bg-success/85",
  danger: "bg-danger text-danger-foreground active:bg-danger/85",
  warning: "bg-warning text-warning-foreground active:bg-warning/85",
  secondary: "bg-secondary text-secondary-foreground border border-border active:bg-muted",
};

export function ActionButton({ children, onClick, disabled, loading, variant = "primary", type = "button", className = "" }: ActionButtonProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      className={`w-full h-[52px] rounded-lg font-semibold text-base flex items-center justify-center gap-2 transition-colors duration-150 disabled:opacity-40 ${variantStyles[variant]} ${className}`}
    >
      {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : children}
    </button>
  );
}
