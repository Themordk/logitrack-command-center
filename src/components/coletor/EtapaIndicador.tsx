interface Props { etapa: 1 | 2 | 3; }

/** Etapas do fluxo no coletor: feitas em success, atual em primary, próximas na cor da borda. */
export function EtapaIndicador({ etapa }: Props) {
  return (
    <div className="flex gap-1 -mx-3 -mt-3 shrink-0" role="progressbar" aria-label={`Etapa ${etapa} de 3`} aria-valuemin={1} aria-valuemax={3} aria-valuenow={etapa}>
      {[1, 2, 3].map((n) => (
        <div key={n} className={`h-[3px] flex-1 ${n < etapa ? "bg-success" : n === etapa ? "bg-primary" : "bg-border"}`} />
      ))}
    </div>
  );
}
