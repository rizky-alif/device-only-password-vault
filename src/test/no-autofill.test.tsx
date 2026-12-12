import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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
  afterEach(() => vi.unstubAllGlobals());

  const stubTextSecurity = (supported: boolean) =>
    vi.stubGlobal("CSS", { supports: () => supported });

  // jsdom drops the unknown CSS property from cssText but keeps the expando
  // React assigned; real Chrome applies it as -webkit-text-security.
  const maskedValue = (input: HTMLInputElement) =>
    (input.style as CSSStyleDeclaration & { WebkitTextSecurity: string }).WebkitTextSecurity;

  it("PasswordInput is masked text (never type=password) where text-security works", () => {
    stubTextSecurity(true);
    const { container, getByLabelText } = render(
      <PasswordInput
        aria-label="pw"
        autoComplete="current-password"
        name="password"
        type="password"
      />,
    );
    const input = container.querySelector("input")!;
    // Password managers key save/update prompts on type="password"; with a
    // masked text field there is nothing for Chrome to detect.
    expect(input.getAttribute("type")).toBe("text");
    expect(maskedValue(input)).toBe("disc");
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(input.getAttribute("autocorrect")).toBe("off");
    expect(input.getAttribute("autocapitalize")).toBe("off");
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(input.getAttribute("data-lpignore")).toBe("true");
    expect(input.getAttribute("data-1p-ignore")).toBe("true");
    expect(input.getAttribute("data-bwignore")).toBe("true");
    expect(input.getAttribute("data-form-type")).toBe("other");
    expect(input.getAttribute("name")).toMatch(/^mpv-secret-/);
    // Eye toggle unmasks via CSS only; the type stays text.
    fireEvent.click(getByLabelText("Show password"));
    expect(input.getAttribute("type")).toBe("text");
    expect(maskedValue(input)).toBe("none");
    fireEvent.click(getByLabelText("Hide password"));
    expect(maskedValue(input)).toBe("disc");
  });

  it("PasswordInput falls back to type=password where text-security is unsupported", () => {
    stubTextSecurity(false);
    const { container, getByLabelText } = render(<PasswordInput aria-label="pw" />);
    const input = container.querySelector("input")!;
    expect(input.getAttribute("type")).toBe("password");
    expect(input.getAttribute("autocomplete")).toBe("new-password");
    fireEvent.click(getByLabelText("Show password"));
    expect(input.getAttribute("type")).toBe("text");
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
    expect(src).toContain('CSS.supports("-webkit-text-security", "disc")');
    expect(src).toContain("WebkitTextSecurity");
  });

  it.each(credentialScreens)("%s has no type=password field of its own", (file) => {
    // All secrets go through PasswordInput (masked text); a raw password
    // field anywhere else would re-arm Chrome's save/update prompt.
    expect(vaultFile(file)).not.toContain('type="password"');
  });
});
