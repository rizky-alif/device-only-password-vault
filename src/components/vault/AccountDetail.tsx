import { ArrowLeft, ExternalLink, Eye, EyeOff, Pencil, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useVault } from "@/lib/vault/store";
import { toSafeUrl } from "@/lib/vault/url";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "./ConfirmDialog";
import type { Navigate } from "./nav";
import { AccountAvatar, CategoryBadge, CopyButton, EmptyState, Panel } from "./shared";

function Field({ label, value, children, mono }: { label: string; value: string; children?: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center gap-2 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className={cn("mt-0.5 break-all", mono && "font-mono", !value && "text-muted-foreground")}>
          {value || "—"}
        </p>
      </div>
      {children}
    </div>
  );
}

export function AccountDetail({ id, back, navigate }: { id: string; back: () => void; navigate: Navigate }) {
  const { accounts, toggleFavorite, deleteAccount } = useVault();
  const account = accounts.find((a) => a.id === id);
  const [show, setShow] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!account) {
    return (
      <Panel>
        <EmptyState icon={Trash2} title="Account not found" action={<Button onClick={back}>Go back</Button>} />
      </Panel>
    );
  }
  const url = toSafeUrl(account.url);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button variant="ghost" className="-ml-3" onClick={back}>
          <ArrowLeft /> Back
        </Button>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={account.favorite ? "Remove from favorites" : "Add to favorites"}
            aria-pressed={account.favorite}
            onClick={async () => {
              await toggleFavorite(account);
              toast.success(account.favorite ? "Removed from favorites" : "Added to favorites");
            }}
          >
            <Star className={cn(account.favorite ? "fill-favorite text-favorite" : "text-muted-foreground")} />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Edit account" onClick={() => navigate({ name: "form", id })}>
            <Pencil />
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <AccountAvatar name={account.name} className="h-16 w-16 rounded-2xl text-2xl" />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold tracking-tight">{account.name}</h1>
          <div className="mt-1.5">
            <CategoryBadge name={account.category} />
          </div>
        </div>
      </div>

      <Panel className="py-1 sm:py-1">
        <Field label="Username" value={account.username}>
          <CopyButton value={account.username} label="Username" />
        </Field>
        <Field label="Email" value={account.email}>
          <CopyButton value={account.email} label="Email" />
        </Field>
        <Field label="Password" value={show ? account.password : "•".repeat(Math.min(16, account.password.length))} mono>
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-foreground"
            aria-label={show ? "Hide password" : "Show password"}
            onClick={() => setShow((s) => !s)}
          >
            {show ? <EyeOff /> : <Eye />}
          </Button>
          <CopyButton value={account.password} label="Password" />
        </Field>
        <Field label="Website" value={account.url}>
          {url && (
            <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground" asChild>
              <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open website">
                <ExternalLink />
              </a>
            </Button>
          )}
        </Field>
        {account.notes && (
          <div className="py-3">
            <p className="text-xs font-medium text-muted-foreground">Notes</p>
            <p className="mt-0.5 whitespace-pre-wrap break-words">{account.notes}</p>
          </div>
        )}
      </Panel>

      <p className="text-center text-xs text-muted-foreground">
        Added {new Date(account.createdAt).toLocaleDateString()} · Updated {new Date(account.updatedAt).toLocaleString()}
      </p>

      <div className="grid grid-cols-2 gap-3">
        <Button variant="subtle" onClick={() => navigate({ name: "form", id })}>
          <Pencil /> Edit
        </Button>
        <Button variant="destructive-soft" onClick={() => setConfirmDelete(true)}>
          <Trash2 /> Delete
        </Button>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${account.name}?`}
        description={<p>This account and its password will be permanently removed from this device.</p>}
        confirmLabel="Delete account"
        onConfirm={async () => {
          await deleteAccount(account.id);
          toast.success("Account deleted");
          back();
        }}
      />
    </div>
  );
}
