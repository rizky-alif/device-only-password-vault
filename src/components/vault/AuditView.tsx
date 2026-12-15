import {
  ArrowLeft,
  CalendarClock,
  ChevronRight,
  Copy,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import { auditVault, type AuditFinding } from "@/lib/vault/audit";
import { useVault } from "@/lib/vault/store";
import { cn } from "@/lib/utils";

import type { Navigate } from "./nav";
import { AccountAvatar, CategoryBadge, EmptyState, PageHeading, Panel, PanelTitle } from "./shared";

function scoreTone(score: number) {
  return score >= 75 ? "text-success" : score >= 50 ? "text-warning" : "text-destructive";
}

function FindingRow({
  accountId,
  name,
  category,
  reason,
  navigate,
}: AuditFinding & { navigate: Navigate }) {
  return (
    <button
      type="button"
      onClick={() => navigate({ name: "detail", id: accountId })}
      className="flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left transition-colors hover:border-border hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <AccountAvatar name={name} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="truncate font-semibold">{name}</span>
          <CategoryBadge name={category} />
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{reason}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function SummaryChip({ label, count, tone }: { label: string; count: number; tone: string }) {
  return (
    <div className="rounded-xl bg-muted px-3 py-2.5 text-center">
      <p className={cn("text-xl font-bold tabular-nums", count > 0 ? tone : "text-muted-foreground")}>{count}</p>
      <p className="text-[11px] leading-tight text-muted-foreground">{label}</p>
    </div>
  );
}

export function AuditView({ navigate, back }: { navigate: Navigate; back: () => void }) {
  const { accounts } = useVault();
  const audit = useMemo(() => auditVault(accounts), [accounts]);

  return (
    <div className="space-y-5">
      <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={back}>
        <ArrowLeft /> Kembali
      </Button>
      <PageHeading
        title="Audit keamanan"
        subtitle="Dicek langsung di perangkat ini — tidak ada data yang dikirim ke mana pun. Ketuk temuan untuk membuka akunnya dan mengganti password-nya."
      />

      {audit.totalAccounts === 0 ? (
        <Panel>
          <EmptyState
            icon={ShieldCheck}
            title="Belum ada akun untuk diaudit"
            text="Tambahkan akun dulu, nanti kesehatan password-nya dicek di sini."
            action={
              <Button onClick={() => navigate({ name: "form" })}>Tambah akun</Button>
            }
          />
        </Panel>
      ) : (
        <>
          <Panel>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-baseline gap-1">
                <span className={cn("text-5xl font-bold tabular-nums", scoreTone(audit.score ?? 0))}>
                  {audit.score}
                </span>
                <span className="text-sm text-muted-foreground">/100</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Skor kesehatan brankas: {audit.label}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {audit.findingCount === 0
                    ? `${audit.totalAccounts} akun dicek, tidak ada temuan.`
                    : `${audit.totalAccounts} akun dicek, ada ${audit.findingCount} temuan di bawah ini.`}
                </p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <SummaryChip label="Password/PIN lemah" count={audit.weak.length} tone="text-destructive" />
              <SummaryChip label="Akun pakai password sama" count={audit.reusedAccountCount} tone="text-warning" />
              <SummaryChip label="Sudah lama tidak diganti" count={audit.old.length} tone="text-warning" />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              PIN di kategori PIN dinilai sebagai PIN: 6 digit angka itu wajar dan tidak dianggap lemah.
              Yang ditandai hanya PIN berpola mudah ditebak (berurutan, berulang) atau PIN yang sama
              dipakai di beberapa akun.
            </p>
          </Panel>

          {audit.findingCount === 0 ? (
            <Panel>
              <EmptyState
                icon={ShieldCheck}
                title="Brankasmu sehat"
                text="Tidak ada password lemah, tidak ada yang dipakai berulang, dan tidak ada yang sudah terlalu lama tidak diganti. Pertahankan ya."
              />
            </Panel>
          ) : (
            <>
              {audit.weak.length > 0 && (
                <Panel>
                  <PanelTitle>
                    <span className="inline-flex items-center gap-1.5">
                      <TriangleAlert className="h-3.5 w-3.5" /> Lemah ({audit.weak.length})
                    </span>
                  </PanelTitle>
                  <div className="-mx-2 space-y-0.5">
                    {audit.weak.map((f) => (
                      <FindingRow key={f.accountId} {...f} navigate={navigate} />
                    ))}
                  </div>
                </Panel>
              )}

              {audit.reused.length > 0 && (
                <Panel>
                  <PanelTitle>
                    <span className="inline-flex items-center gap-1.5">
                      <Copy className="h-3.5 w-3.5" /> Dipakai berulang ({audit.reusedAccountCount} akun)
                    </span>
                  </PanelTitle>
                  <p className="mb-2 text-sm text-muted-foreground">
                    Kalau satu akun bocor, akun lain yang password/PIN-nya sama ikut terancam. Buat yang
                    beda-beda ya.
                  </p>
                  <div className="space-y-3">
                    {audit.reused.map((group, i) => (
                      <div key={i} className="rounded-xl border border-border p-2">
                        <p className="px-2 pb-1 pt-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {group.isPin ? "PIN yang sama" : "Password yang sama"} · {group.accounts.length} akun
                        </p>
                        <div className="space-y-0.5">
                          {group.accounts.map((a) => (
                            <FindingRow
                              key={a.accountId}
                              {...a}
                              reason={group.isPin ? "PIN sama dengan akun lain di grup ini" : "Password sama dengan akun lain di grup ini"}
                              navigate={navigate}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </Panel>
              )}

              {audit.old.length > 0 && (
                <Panel>
                  <PanelTitle>
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="h-3.5 w-3.5" /> Sudah lama ({audit.old.length})
                    </span>
                  </PanelTitle>
                  <div className="-mx-2 space-y-0.5">
                    {audit.old.map((f) => (
                      <FindingRow key={f.accountId} {...f} navigate={navigate} />
                    ))}
                  </div>
                </Panel>
              )}

              <p className="flex items-start gap-2 px-1 text-xs text-muted-foreground">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Audit ini hanya membaca data di perangkat ini dan tidak mengubah apa pun. Password asli
                tidak ditampilkan di daftar ini.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
