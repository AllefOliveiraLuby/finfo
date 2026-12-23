// Configurações, Aparência: tema base e cor de destaque, aplicados na hora.
import { useEffect, useState } from "react";
import { IconCheck } from "./icons";
import { ACCENTS, THEMES, inkFor, isHexColor, readTheme, saveTheme, type ThemePref } from "./theme";

/** Amostra que abre o seletor do sistema, com o código da cor ao lado. */
export function ColorField({ value, onChange, label, disabled }: { value: string; onChange: (hex: string) => void; label: string; disabled?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="flex items-center gap-2">
      <label className={`relative w-14 h-10 rounded-md border border-[var(--border-strong)] overflow-hidden focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--link)] ${disabled ? "opacity-50" : "cursor-pointer"}`} style={{ background: value }}>
        <input type="color" aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value.toLowerCase())} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default" />
      </label>
      <input
        type="text"
        aria-label={`${label} em hexadecimal`}
        value={text}
        disabled={disabled}
        maxLength={7}
        spellCheck={false}
        onChange={(e) => {
          const raw = e.target.value.trim().toLowerCase();
          const next = raw && !raw.startsWith("#") ? `#${raw}` : raw;
          setText(next);
          if (isHexColor(next)) onChange(next);
        }}
        onBlur={() => setText(value)}
        className="w-28 h-10 rounded-md bg-[var(--field)] px-3 text-sm tabular-nums outline-none focus:ring-2 focus:ring-[var(--link)] disabled:opacity-50"
      />
    </div>
  );
}

export function AppearancePanel() {
  const [pref, setPref] = useState<ThemePref>(readTheme);
  const change = (patch: Partial<ThemePref>) => {
    const next = { ...pref, ...patch };
    setPref(next);
    saveTheme(next);
  };
  return (
    <div className="space-y-8">
      <div>
        <h4 className="font-bold text-xl text-[var(--heading)]">Aparência</h4>
        <p className="text-sm text-[var(--dim)] mt-0.5">A mudança vale na hora e só neste aparelho.</p>
      </div>
      <section className="space-y-3">
        <h5 className="text-sm font-semibold text-[var(--heading)]">Tema</h5>
        <div className="flex flex-wrap gap-3">
          {THEMES.map((t) => {
            const active = pref.base === t.id;
            return (
              <button key={t.id} type="button" aria-pressed={active} onClick={() => change({ base: t.id })} className="flex-1 min-w-[150px] text-left group">
                <span className={`relative flex h-24 rounded-lg overflow-hidden border-2 ${active ? "border-[var(--accent)]" : "border-[var(--border)] group-hover:border-[var(--muted)]"}`} aria-hidden="true">
                  <span className="w-[14%]" style={{ background: t.colors.rail }} />
                  <span className="w-[28%]" style={{ background: t.colors.side }} />
                  <span className="flex-1 p-2.5 flex flex-col justify-end gap-1.5" style={{ background: t.colors.chat }}>
                    <span className="h-1.5 w-3/4 rounded-full" style={{ background: t.colors.text }} />
                    <span className="h-1.5 w-1/2 rounded-full" style={{ background: t.colors.text }} />
                    <span className="h-3.5 rounded" style={{ background: t.colors.field }} />
                  </span>
                  {active && <span className="absolute right-1.5 top-1.5 w-5 h-5 rounded-full grid place-items-center bg-[var(--accent)] text-[var(--accent-ink)]"><IconCheck className="w-3.5 h-3.5" /></span>}
                </span>
                <span className="block mt-1.5 text-sm font-medium">{t.label}</span>
              </button>
            );
          })}
        </div>
      </section>
      <section className="space-y-3">
        <h5 className="text-sm font-semibold text-[var(--heading)]">Cor de destaque</h5>
        <div className="flex flex-wrap gap-2">
          {ACCENTS.map((a) => {
            const active = pref.accent === a.color;
            return (
              <button key={a.color} type="button" aria-pressed={active} onClick={() => change({ accent: a.color })} className={`h-11 pl-2 pr-3.5 rounded-lg border-2 flex items-center gap-2.5 text-sm font-medium ${active ? "border-[var(--accent)] bg-[var(--accent-subtle)]" : "border-[var(--border)] hover:border-[var(--muted)]"}`}>
                <span className="w-6 h-6 rounded-full grid place-items-center" style={{ background: a.color, color: inkFor(a.color) }} aria-hidden="true">{active && <IconCheck className="w-3.5 h-3.5" />}</span>
                {a.label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <ColorField value={pref.accent} onChange={(accent) => change({ accent })} label="Outra cor de destaque" />
          <p className="flex-1 min-w-[220px] text-sm text-[var(--dim)]">Muda botões, o servidor aberto, menções e a logo.</p>
        </div>
      </section>
    </div>
  );
}
