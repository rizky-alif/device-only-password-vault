import { Star } from "lucide-react";
import { useMemo } from "react";

import { useVault } from "@/lib/vault/store";

import type { Navigate } from "./nav";
import { AccountRow, EmptyState, PageHeading, Panel } from "./shared";

export function FavoritesView({ navigate }: { navigate: Navigate }) {
  const { accounts } = useVault();
  const favs = useMemo(
    () => accounts.filter((a) => a.favorite).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
    [accounts],
  );
  return (
    <div>
      <PageHeading title="Favorites" subtitle="Quick access to the accounts you use most" />
      <Panel className="px-2 py-2 sm:px-2 sm:py-2">
        {favs.length ? (
          <div className="space-y-0.5">
            {favs.map((a) => (
              <AccountRow key={a.id} account={a} onOpen={(x) => navigate({ name: "detail", id: x.id })} />
            ))}
          </div>
        ) : (
          <EmptyState icon={Star} title="No favorites yet" text="Open an account and tap the star to add it here." />
        )}
      </Panel>
    </div>
  );
}
