export type TabName = "dashboard" | "accounts" | "favorites" | "categories" | "generator" | "settings";

export type View =
  | { name: "dashboard" }
  | { name: "accounts"; category?: string | null | undefined }
  | { name: "favorites" }
  | { name: "categories" }
  | { name: "generator" }
  | { name: "settings" }
  | { name: "detail"; id: string }
  | { name: "form"; id?: string | undefined; category?: string | undefined }
  | { name: "paste" }
  | { name: "photo" }
  | { name: "audit" };

export type Navigate = (view: View) => void;
