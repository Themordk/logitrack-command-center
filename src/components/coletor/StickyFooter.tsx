interface Props { children: React.ReactNode; }

/**
 * Rodapé fixo dentro da área de conteúdo do ColetorLayout (main com p-3).
 * -bottom-3 compensa o padding do main: sem ele, o conteúdo rolado aparecia numa faixa de 12 px abaixo do rodapé.
 */
export function StickyFooter({ children }: Props) {
  return (
    <div className="sticky -bottom-3 -mx-3 -mb-3 mt-auto px-2.5 py-2 bg-background border-t border-border z-10 shrink-0 text-body">
      {children}
    </div>
  );
}
