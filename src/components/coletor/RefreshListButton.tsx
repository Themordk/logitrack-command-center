import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useRefreshCooldown } from "@/hooks/useRefreshCooldown";

interface Props {
  onRefresh: () => void | Promise<void>;
  cooldownMs?: number;
  successMessage?: string;
}

export function RefreshListButton({ onRefresh, cooldownMs = 3000, successMessage = "Lista atualizada" }: Props) {
  const { refresh, state, secondsLeft } = useRefreshCooldown(async () => {
    await onRefresh();
    toast.success(successMessage);
  }, cooldownMs);

  const disabled = state !== "idle";
  const isLoading = state === "loading";
  const isCooldown = state === "cooldown";

  return (
    <button
      type="button"
      onClick={refresh}
      disabled={disabled}
      aria-label={isCooldown ? `Atualizar lista (aguarde ${secondsLeft} s)` : "Atualizar lista"}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors disabled:text-muted-foreground"
    >
      {isCooldown && secondsLeft > 0
        ? <span className="text-body tabular-nums">{secondsLeft}s</span>
        : <RefreshCw className={isLoading ? "h-5 w-5 animate-spin" : "h-5 w-5"} aria-hidden />}
    </button>
  );
}
