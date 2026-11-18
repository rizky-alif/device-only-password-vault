import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

// The vault uses IndexedDB and WebCrypto, so it renders only in the browser.
const VaultApp = lazy(() => import("@/components/vault/VaultApp"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "My Password Vault — Private, offline password manager" },
      {
        name: "description",
        content:
          "A local-first password vault. Accounts are encrypted with AES-256-GCM and Argon2id and stored only on your device.",
      },
      { property: "og:title", content: "My Password Vault" },
      {
        property: "og:description",
        content: "Private, offline password manager. Encrypted on your device, never sent to a server.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Splash() {
  return (
    <main className="flex min-h-dvh items-center justify-center" aria-busy="true">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-soft border-t-transparent" />
    </main>
  );
}

function Index() {
  return (
    <ClientOnly fallback={<Splash />}>
      <Suspense fallback={<Splash />}>
        <VaultApp />
      </Suspense>
    </ClientOnly>
  );
}
