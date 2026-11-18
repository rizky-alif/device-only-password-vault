export type TabName = "dashboard" | "accounts" | "favorites" | "categories" | "generator" | "settings";

export type View =
  | { name: "dashboard" }
  | { name: "accounts"; category?: string | null }
  | { name: "favorites" }
  | { name: "categories" }
  | { name: "generator" }
  | { name: "settings" }
  | { name: "detail"; id: string }
  | { name: "form"; id?: string; category?: string };

export type Navigate = (view: View) => void;
