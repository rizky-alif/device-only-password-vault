import { Copy, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { DEFAULT_GENERATOR, generatePassword, type GeneratorOptions } from "@/lib/vault/generator";

import { copyText, PageHeading, Panel, StrengthMeter } from "./shared";

const TOGGLES: { key: keyof Omit<GeneratorOptions, "length">; label: string; hint: string }[] = [
  { key: "upper", label: "Uppercase letters", hint: "A–Z" },
  { key: "lower", label: "Lowercase letters", hint: "a–z" },
  { key: "numbers", label: "Numbers", hint: "0–9" },
  { key: "symbols", label: "Special characters", hint: "!@#$%" },
  { key: "excludeAmbiguous", label: "Exclude ambiguous characters", hint: "I l 1 O 0 o" },
];

export function GeneratorView() {
  const [opts, setOpts] = useState<GeneratorOptions>(DEFAULT_GENERATOR);
  const [pw, setPw] = useState("");
  const anySet = opts.upper || opts.lower || opts.numbers || opts.symbols;

  const regen = useCallback(() => {
    if (anySet) setPw(generatePassword(opts));
  }, [opts, anySet]);

  useEffect(() => {
    regen();
  }, [regen]);

  return (
    <div className="space-y-4">
      <PageHeading title="Password Generator" subtitle="Strong random passwords from your device's secure generator" />

      <Panel>
        <div className="flex items-center gap-2 rounded-xl bg-muted p-3">
          <p className="min-w-0 flex-1 break-all font-mono text-lg leading-relaxed" aria-live="polite" data-testid="generated-password">
            {anySet ? pw : <span className="text-sm text-muted-foreground">Select at least one character type</span>}
          </p>
          <Button variant="ghost" size="icon" onClick={regen} aria-label="Generate new password" disabled={!anySet}>
            <RefreshCw />
          </Button>
        </div>
        <div className="mt-3">{anySet && <StrengthMeter password={pw} />}</div>
        <Button size="lg" className="mt-4 w-full" disabled={!anySet} onClick={() => copyText(pw, "Password")}>
          <Copy /> Copy password
        </Button>
      </Panel>

      <Panel className="space-y-5">
        <div>
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-medium">Length</span>
            <span className="rounded-md bg-primary-tint px-2 py-0.5 font-mono text-sm font-semibold text-primary-soft">{opts.length}</span>
          </div>
          <Slider
            min={8}
            max={64}
            step={1}
            value={[opts.length]}
            onValueChange={([v]) => setOpts((o) => ({ ...o, length: v ?? o.length }))}
            aria-label="Password length"
          />
        </div>
        <div className="space-y-1">
          {TOGGLES.map((t) => (
            <label key={t.key} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg py-2">
              <span>
                <span className="block text-sm font-medium">{t.label}</span>
                <span className="font-mono text-xs text-muted-foreground">{t.hint}</span>
              </span>
              <Switch checked={opts[t.key]} onCheckedChange={(v) => setOpts((o) => ({ ...o, [t.key]: v }))} aria-label={t.label} />
            </label>
          ))}
        </div>
      </Panel>
    </div>
  );
}
