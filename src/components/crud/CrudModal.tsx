import { useState, useEffect } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetFooter } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Save, Loader2, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { parseError } from "@/lib/errorMapper";

export interface FieldSpec {
  name: string;
  label: string;
  type: "text" | "number" | "select" | "switch" | "enum";
  required?: boolean;
  placeholder?: string;
  options?: { value: string; label: string }[];
  enumValues?: string[];
  step?: string;
  defaultValue?: any;
  hidden?: boolean;
  visibleWhen?: (form: Record<string, any>) => boolean;
  requiredWhen?: (form: Record<string, any>) => boolean;
  disabledWhen?: (form: Record<string, any>) => boolean;
  /** Campos que voltam a vazio quando este muda (ex.: trocar a empresa limpa armazém e turno). */
  clearsOnChange?: string[];
}

interface CrudModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  fields: FieldSpec[];
  initialData?: Record<string, any> | null;
  onSave: (data: Record<string, any>) => Promise<boolean>;
  onFormChange?: (form: Record<string, any>) => void;
  /** Aviso embaixo de um campo, vindo da tela (ex.: resultado de uma checagem no banco). */
  fieldNotes?: Record<string, { tone: "danger" | "muted"; text: string } | undefined>;
  /** Quando preenchido, Salvar fica desativado; o motivo já aparece em fieldNotes. */
  saveBlocked?: string | null;
}

export function CrudModal({ open, onClose, title, fields, initialData, onSave, onFormChange, fieldNotes, saveBlocked }: CrudModalProps) {
  const [form, setForm] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      const defaults: Record<string, any> = {};
      fields.forEach((f) => {
        if (initialData && initialData[f.name] !== undefined) {
          defaults[f.name] = initialData[f.name];
        } else if (f.defaultValue !== undefined) {
          defaults[f.name] = f.defaultValue;
        } else if (f.type === "switch") {
          defaults[f.name] = true;
        } else {
          defaults[f.name] = "";
        }
      });
      setForm(defaults);
      onFormChange?.(defaults);
      setErrors({});
    }
  }, [open, initialData]);

  const set = (name: string, value: any) => {
    const dependentes = fields.find((f) => f.name === name)?.clearsOnChange ?? [];
    setForm((p) => {
      const next = { ...p, [name]: value };
      if (p[name] !== value) dependentes.forEach((d) => { next[d] = ""; });
      onFormChange?.(next);
      return next;
    });
    setErrors((e) => { const n = { ...e }; delete n[name]; return n; });
  };

  const validate = () => {
    const errs: Record<string, string> = {};
    fields.forEach((f) => {
      const isVisible = !f.hidden && (!f.visibleWhen || f.visibleWhen(form));
      const isRequired = f.requiredWhen ? f.requiredWhen(form) : f.required;
      if (isRequired && isVisible && (form[f.name] === "" || form[f.name] === undefined || form[f.name] === null)) {
        errs[f.name] = "Campo obrigatório";
      }
    });
    return errs;
  };

  const handleSave = async () => {
    if (saveBlocked) return;
    const errs = validate();
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setSaving(true);
    const cleanData: Record<string, any> = {};
    fields.forEach((f) => {
      if (!f.hidden) {
        let val = form[f.name];
        if (f.type === "number" && val !== "" && val !== undefined) val = Number(val);
        if (val === "" && !f.required) val = null;
        cleanData[f.name] = val;
      }
    });
    try {
      const ok = await onSave(cleanData);
      if (ok) onClose();
    } catch (err: unknown) {
      const parsed = parseError(err, "salvar registro");
      // Mesmo id do toast do useCrud: um erro só aparece uma vez. Erro de negócio mostra a mensagem do banco.
      const texto = parsed.type === "business" ? parsed.details ?? parsed.instruction : parsed.technicalMessage;
      const max = parsed.type === "business" ? 400 : 150;
      const desc = texto ? (texto.length > max ? texto.slice(0, max) + "…" : texto) : undefined;
      toast.error(parsed.title, { id: "crud-erro-salvar", description: desc });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-2xl !p-0 flex flex-col gap-0">
        <SheetHeader className="px-6 py-4 border-b border-border shrink-0">
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {fields.filter(f => !f.hidden && (!f.visibleWhen || f.visibleWhen(form))).map((f) => (
              <div key={f.name} className={f.type === "switch" ? "flex items-center gap-3 md:col-span-2" : ""}>
                {f.type !== "switch" && (
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5 uppercase tracking-wide">
                    {f.label}{(f.requiredWhen ? f.requiredWhen(form) : f.required) && <span className="text-destructive ml-0.5">*</span>}
                  </label>
                )}

                {f.type === "text" && (
                  <input
                    value={form[f.name] || ""}
                    onChange={(e) => set(f.name, e.target.value)}
                    placeholder={f.placeholder}
                    className={cn(
                      "w-full h-10 px-3 rounded-lg border bg-secondary/40 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors",
                      errors[f.name] ? "border-destructive" : "border-border",
                      "focus:border-primary focus:ring-1 focus:ring-primary/30"
                    )}
                  />
                )}

                {f.type === "number" && (
                  <input
                    type="number"
                    step={f.step || "any"}
                    value={form[f.name] ?? ""}
                    onChange={(e) => set(f.name, e.target.value)}
                    placeholder={f.placeholder}
                    className={cn(
                      "w-full h-10 px-3 rounded-lg border bg-secondary/40 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors",
                      errors[f.name] ? "border-destructive" : "border-border",
                      "focus:border-primary focus:ring-1 focus:ring-primary/30"
                    )}
                  />
                )}

                {(f.type === "select" || f.type === "enum") && (
                  <select
                    value={form[f.name] || ""}
                    onChange={(e) => set(f.name, e.target.value)}
                    className={cn(
                      "w-full h-10 px-3 rounded-lg border bg-secondary/40 text-sm text-foreground outline-none transition-colors cursor-pointer",
                      errors[f.name] ? "border-destructive" : "border-border",
                      "focus:border-primary focus:ring-1 focus:ring-primary/30",
                      !form[f.name] && "text-muted-foreground"
                    )}
                  >
                    <option value="">{f.placeholder || "Selecionar..."}</option>
                    {f.type === "enum" && f.enumValues?.map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                    {f.type === "select" && f.options?.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                )}

                {f.type === "switch" && (() => {
                  const isDisabled = f.disabledWhen ? f.disabledWhen(form) : false;
                  return (
                    <>
                      <Switch
                        checked={!!form[f.name]}
                        onCheckedChange={(v) => set(f.name, v)}
                        disabled={isDisabled}
                        className={isDisabled ? "opacity-50" : ""}
                      />
                      <label className={cn("text-sm text-foreground", isDisabled && "opacity-50")}>{f.label}</label>
                    </>
                  );
                })()}

                {errors[f.name] && f.type !== "switch" && (
                  <p className="flex items-center gap-1 mt-1 text-xs text-destructive">
                    <AlertCircle size={11} /> {errors[f.name]}
                  </p>
                )}
                {!errors[f.name] && fieldNotes?.[f.name] && (
                  <p
                    role={fieldNotes[f.name]!.tone === "danger" ? "alert" : undefined}
                    className={cn("mt-1 text-caption", fieldNotes[f.name]!.tone === "danger" ? "text-danger" : "text-muted-foreground")}
                  >
                    {fieldNotes[f.name]!.text}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>

        <SheetFooter className="px-6 py-4 border-t border-border shrink-0 flex-row justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !!saveBlocked}
            title={saveBlocked ?? undefined}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
