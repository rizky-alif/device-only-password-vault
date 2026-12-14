import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PhotoImportView } from "@/components/vault/PhotoImportView";
import { DEFAULT_CATEGORIES } from "@/lib/vault/categories";
import type { Account, AccountInput } from "@/lib/vault/types";

// "Tambah dari foto": phones get Kamera + Upload foto, PC/laptop only
// Upload foto (user's explicit request). OCR is mocked here; the photo
// text must land in the same mandatory preview as paste-text, cancel
// saves nothing, and empty/failed OCR shows an honest error.

const vaultState = vi.hoisted(() => ({
  accounts: [] as Account[],
  saveAccounts: vi.fn(async (inputs: AccountInput[]) =>
    inputs.map((input, i) => ({ ...input, id: `new-${i}`, createdAt: 2, updatedAt: 2 })),
  ),
}));

const ocrState = vi.hoisted(() => ({
  recognizePhotoText: vi.fn(async () =>
    ["Pin Bank Jago", "emailkamu@gmail.com", "123456", "", "Instagram", "usernamekamu", "Password: rahasia123"].join("\n"),
  ),
}));

vi.mock("@/lib/vault/store", () => ({
  useVault: () => ({
    accounts: vaultState.accounts,
    categories: [...DEFAULT_CATEGORIES],
    saveAccounts: vaultState.saveAccounts,
  }),
}));

vi.mock("@/lib/vault/ocr", () => ({
  recognizePhotoText: ocrState.recognizePhotoText,
}));

function setPhone(isPhone: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: isPhone,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    }),
  });
}

function renderView() {
  const back = vi.fn();
  const onDone = vi.fn();
  const onPasteText = vi.fn();
  render(<PhotoImportView back={back} onDone={onDone} onPasteText={onPasteText} />);
  return { back, onDone, onPasteText };
}

function pickPhoto(label = "Upload foto") {
  const input = screen.getByLabelText(label) as HTMLInputElement;
  const file = new File(["fake-image"], "catatan.png", { type: "image/png" });
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

describe("PhotoImportView", () => {
  beforeEach(() => {
    vaultState.accounts = [];
    vaultState.saveAccounts.mockClear();
    ocrState.recognizePhotoText.mockClear();
    ocrState.recognizePhotoText.mockResolvedValue(
      ["Pin Bank Jago", "emailkamu@gmail.com", "123456", "", "Instagram", "usernamekamu", "Password: rahasia123"].join("\n"),
    );
    URL.createObjectURL = vi.fn(() => "blob:photo");
    URL.revokeObjectURL = vi.fn();
  });

  it("offers Kamera and Upload foto on phones, with camera capture", async () => {
    setPhone(true);
    renderView();
    expect(await screen.findByRole("button", { name: /Kamera/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Upload foto/ })).toBeTruthy();
    const camera = screen.getByLabelText("Ambil foto dengan kamera") as HTMLInputElement;
    expect(camera.getAttribute("capture")).toBe("environment");
    expect(camera.accept).toBe("image/*");
  });

  it("offers only Upload foto on desktop, no camera", async () => {
    setPhone(false);
    renderView();
    expect(await screen.findByRole("button", { name: /Upload foto/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Kamera/ })).toBeNull();
    expect(screen.queryByLabelText("Ambil foto dengan kamera")).toBeNull();
  });

  it("reads the photo into the same preview and saves all on confirm", async () => {
    setPhone(true);
    const { onDone } = renderView();
    await screen.findByRole("button", { name: /Kamera/ });
    pickPhoto();
    expect(await screen.findByAltText("Foto catatan akun yang dipilih")).toBeTruthy();
    expect(vaultState.saveAccounts).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Baca foto/ }));
    expect(await screen.findByText(/2 akun terbaca/)).toBeTruthy();
    expect(screen.getByText(/huruf mirip bisa ketukar/)).toBeTruthy();
    expect(screen.getByDisplayValue("Pin Bank Jago")).toBeTruthy();
    expect(vaultState.saveAccounts).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Simpan semua \(2\)/ }));
    await waitFor(() => expect(vaultState.saveAccounts).toHaveBeenCalledTimes(1));
    const inputs = vaultState.saveAccounts.mock.calls[0]![0];
    expect(inputs[0]).toMatchObject({ name: "Pin Bank Jago", password: "123456", category: "PIN" });
    expect(inputs[1]).toMatchObject({ name: "Instagram", category: "Social Media" });
    expect(onDone).toHaveBeenCalled();
  });

  it("cancel after picking a photo saves nothing and revokes the preview", async () => {
    setPhone(false);
    const { back } = renderView();
    await screen.findByRole("button", { name: /Upload foto/ });
    pickPhoto();
    await screen.findByAltText("Foto catatan akun yang dipilih");
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(back).toHaveBeenCalled();
    expect(vaultState.saveAccounts).not.toHaveBeenCalled();
    expect(ocrState.recognizePhotoText).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo");
  });

  it("shows an honest error and paste-text fallback when OCR finds nothing", async () => {
    setPhone(false);
    ocrState.recognizePhotoText.mockResolvedValue("   \n  ");
    const { onPasteText } = renderView();
    await screen.findByRole("button", { name: /Upload foto/ });
    pickPhoto();
    fireEvent.click(await screen.findByRole("button", { name: /Baca foto/ }));
    expect(await screen.findByText(/Tidak ada teks akun yang terbaca/)).toBeTruthy();
    expect(vaultState.saveAccounts).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Tempel teks manual/ }));
    expect(onPasteText).toHaveBeenCalled();
  });

  it("shows the OCR failure message and saves nothing", async () => {
    setPhone(false);
    ocrState.recognizePhotoText.mockRejectedValue(
      new Error("Foto gagal dibaca. Pastikan internet menyala untuk pemakaian pertama."),
    );
    renderView();
    await screen.findByRole("button", { name: /Upload foto/ });
    pickPhoto();
    fireEvent.click(await screen.findByRole("button", { name: /Baca foto/ }));
    expect(await screen.findByText(/Foto gagal dibaca/)).toBeTruthy();
    expect(vaultState.saveAccounts).not.toHaveBeenCalled();
  });
});
