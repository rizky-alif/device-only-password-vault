import { readFileSync } from "node:fs";
import { join } from "node:path";

import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PinInput } from "@/components/vault/PinInput";
import { PasswordInput } from "@/components/vault/shared";

// Chrome's "Save password?" prompt must never appear inside the vault
// (it did on the account form, 2026-12-12). These tests pin the defences:
// anti-autofill attributes on every credential input, and no <form> +
// submit-button shape for password managers to latch onto.

const vaultFile = (name: string) =>
  readFileSync(join(process.cwd(), "src/components/vault", name), "utf8")
    // Strip comments: several files explain in prose why they avoid <form>.
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

describe("credential inputs carry anti-autofill attributes", () => {
  it("PasswordInput forces new-password + ignore attributes, caller cannot override", () => {
    const { container } = render(
      <PasswordInput aria-label="pw" autoComplete="current-password" name="password" />,
    );
    const input = container.querySelector("input")!;
    expect(input.getAttribute("type")).toBe("password");
    expect(input.getAttribute("autocomplete")).toBe("new-password");
    expect(input.getAttribute("data-lpignore")).toBe("true");
    expect(input.getAttribute("data-1p-ignore")).toBe("true");
    expect(input.getAttribute("data-bwignore")).toBe("true");
    expect(input.getAttribute("data-form-type")).toBe("other");
    expect(input.getAttribute("name")).toMatch(/^mpv-secret-/);
  });

  it("PinInput is not a password field and carries ignore attributes", () => {
    const { container } = render(<PinInput label="PIN" value="" onChange={() => {}} />);
    const input = container.querySelector("input")!;
    expect(input.getAttribute("type")).toBe("text");
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(input.getAttribute("data-lpignore")).toBe("true");
    expect(input.getAttribute("data-1p-ignore")).toBe("true");
    expect(input.getAttribute("data-bwignore")).toBe("true");
    expect(input.getAttribute("name")).toMatch(/^mpv-pin-/);
  });
});

describe("credential screens are not login-form shaped", () => {
  const credentialScreens = [
    "AccountForm.tsx",
    "SetupScreen.tsx",
    "UnlockScreen.tsx",
    "SettingsView.tsx",
    "RestoreBackupDialog.tsx",
    "QuickUnlockSettings.tsx",
  ];

  it.each(credentialScreens)("%s has no <form> and no submit button", (file) => {
    const src = vaultFile(file);
    expect(src).not.toMatch(/<form[\s>]/);
    expect(src).not.toContain('type="submit"');
  });

  it("account form username/email/url avoid credential-detection types", () => {
    const src = vaultFile("AccountForm.tsx");
    expect(src).not.toContain('type="email"');
    expect(src).not.toContain('type="url"');
    expect(src).toContain('inputMode="email"');
    expect(src).toContain('noAutofillProps("mpv-account-user")');
    expect(src).toContain('noAutofillProps("mpv-account-contact")');
  });

  it("PasswordInput has no opt-out prop", () => {
    const src = vaultFile("shared.tsx");
    expect(src).not.toMatch(/noAutofill\?:/);
    expect(src).toContain('autoComplete="new-password"');
  });
});
