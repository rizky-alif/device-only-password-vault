import { Check, Copy, Eye, EyeOff, KeyRound, ShieldCheck, Star } from "lucide-react";
import {
  forwardRef,
  useId,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { categoryIcon } from "@/lib/vault/categories";
import { passwordStrength } from "@/lib/vault/generator";
import type { Account } from "@/lib/vault/types";
import { cn } from "@/lib/utils";

export function AppLogo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const box = { sm: "h-9 w-9 rounded-lg", md: "h-12 w-12 rounded-xl", lg: "h-16 w-16 rounded-2xl" }[size];
  const icon = { sm: "h-5 w-5", md: "h-6 w-6", lg: "h-8 w-8" }[size];
  return (
    <div className={cn("grid place-items-center bg-primary text-primary-foreground shadow-glow", box)}>
      <ShieldCheck className={icon} strokeWidth={2.2} />
    </div>
  );
}

export async function copyText(text: string, label: string) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (!ok) {
      toast.error("Copy failed. Your browser blocked clipboard access.");
      return;
    }
  }
  toast.success(`${label} copied`);
}

export function CopyButton({
  value,
  label,
  className,
  size = "icon",
}: {
  value: string;
  label: string;
  className?: string;
  size?: "icon" | "icon-sm";
}) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size={size}
      className={cn("text-muted-foreground hover:text-foreground", className)}
      aria-label={`Copy ${label.toLowerCase()}`}
      disabled={!value}
      onClick={async (e) => {
        e.stopPropagation();
        await copyText(value, label);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="text-success" /> : <Copy />}
    </Button>
  );
}

/**
 * Attributes that keep browser password managers, extensions and keyboard
 * autofill away from vault secrets. Credential fields must also live outside
 * a <form>: a username/email + password + submit button is exactly the login
 * form Chrome's "Save password?" prompt latches onto.
 */
export function noAutofillProps(name: string) {
  return {
    name,
    autoCapitalize: "off",
    autoCorrect: "off",
    spellCheck: false,
    "data-lpignore": "true",
    "data-1p-ignore": "true",
    "data-bwignore": "true",
    "data-form-type": "other",
  } as const;
}

type PasswordInputProps = ComponentProps<typeof Input>;

/**
 * Can this browser mask a text input with CSS (-webkit-text-security)?
 * Chrome/Edge/Safari (incl. Chrome Android, the target) can; Firefox cannot.
 */
function supportsMaskedText(): boolean {
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("-webkit-text-security", "disc")
  );
}

/**
 * Every password field in the vault — account entries, Master Password,
 * restore — carries the anti-autofill attributes unconditionally; there is
 * no opt-out. The forced attributes come after {...props} so callers cannot
 * override them.
 *
 * The field is type="text" masked with -webkit-text-security, never
 * type="password" where masking is supported: password managers key their
 * save/update prompts on type="password", and Chrome still offered
 * "Perbarui sandi?" (2026-12-12) despite new-password + ignore attributes +
 * non-form markup once a credential for this origin existed in Google
 * Password Manager. With no password field there is nothing to detect.
 * Only where text-security is unsupported (Firefox) does it fall back to a
 * real type="password" — visible plaintext would be worse than a prompt —
 * keeping autoComplete="new-password" there ("off" is ignored by Chrome
 * for password fields; for the masked text field "off" is honoured).
 */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput({ className, style, ...props }, ref) {
    const [show, setShow] = useState(false);
    const uid = useId().replace(/:/g, "");
    const masked = supportsMaskedText();
    return (
      <div className="relative">
        <Input
          ref={ref}
          {...props}
          type={masked || show ? "text" : "password"}
          autoComplete={masked ? "off" : "new-password"}
          {...noAutofillProps(`mpv-secret-${uid}`)}
          style={
            masked
              ? ({ ...style, WebkitTextSecurity: show ? "none" : "disc" } as CSSProperties)
              : style
          }
          className={cn("pr-12 font-mono tracking-wide", className)}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide password" : "Show password"}
        >
          {show ? <EyeOff /> : <Eye />}
        </Button>
      </div>
    );
  },
);

const STRENGTH_BAR = ["bg-destructive", "bg-destructive", "bg-warning", "bg-success", "bg-success"];
const STRENGTH_TEXT = ["text-destructive", "text-destructive", "text-warning", "text-success", "text-success"];

export function StrengthMeter({ password, showTips = false }: { password: string; showTips?: boolean }) {
  const s = passwordStrength(password);
  return (
    <div className="space-y-1.5">
      <div className="flex gap-1" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={cn(
              "h-1.5 flex-1 rounded-full bg-surface transition-colors",
              password && s.score > i && STRENGTH_BAR[s.score],
              password && i === 0 && STRENGTH_BAR[s.score],
            )}
          />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Strength:{" "}
        <span className={cn("font-semibold", password ? STRENGTH_TEXT[s.score] : "")}>{s.label}</span>
        {showTips && password && s.tips.length > 0 && <> · {s.tips.slice(0, 2).join(" · ")}</>}
      </p>
    </div>
  );
}

const AVATAR_TONES = [
  "bg-chart-1/15 text-chart-1",
  "bg-chart-2/15 text-chart-2",
  "bg-chart-3/15 text-chart-3",
  "bg-chart-4/15 text-chart-4",
  "bg-chart-5/15 text-chart-5",
];

export function AccountAvatar({ name, className }: { name: string; className?: string }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <div
      className={cn(
        "grid h-11 w-11 shrink-0 place-items-center rounded-xl text-base font-bold uppercase",
        AVATAR_TONES[h % AVATAR_TONES.length],
        className,
      )}
    >
      {name.trim().charAt(0) || <KeyRound className="h-5 w-5" />}
    </div>
  );
}

export function CategoryBadge({ name }: { name: string }) {
  const Icon = categoryIcon(name);
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      <Icon className="h-3 w-3" />
      {name}
    </span>
  );
}

export function AccountRow({
  account,
  onOpen,
}: {
  account: Account;
  onOpen: (a: Account) => void;
}) {
  const sub = account.username || account.email || account.url || "No username";
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(account)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(account);
        }
      }}
      className="group flex cursor-pointer items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 transition-colors hover:border-border hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <AccountAvatar name={account.name} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate font-semibold">{account.name}</p>
          {account.favorite && <Star className="h-3.5 w-3.5 shrink-0 fill-favorite text-favorite" aria-label="Favorite" />}
        </div>
        <p className="truncate text-sm text-muted-foreground">{sub}</p>
      </div>
      <CopyButton value={account.password} label="Password" />
    </div>
  );
}

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-4 shadow-card sm:p-5", className)}>
      {children}
    </section>
  );
}

export function PanelTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">{children}</h2>
      {action}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-primary-tint text-primary-soft">
        <Icon className="h-6 w-6" />
      </div>
      <p className="font-semibold">{title}</p>
      {text && <p className="mt-1 max-w-xs text-sm text-muted-foreground">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
