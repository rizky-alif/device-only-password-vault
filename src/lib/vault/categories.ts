import {
  Briefcase,
  Clapperboard,
  Code2,
  Folder,
  Gamepad2,
  GraduationCap,
  Mail,
  ShoppingBag,
  Tag,
  Users,
  type LucideIcon,
} from "lucide-react";

export const DEFAULT_CATEGORIES = [
  "Email",
  "Social Media",
  "Work",
  "Development",
  "Gaming",
  "Shopping",
  "Education",
  "Entertainment",
  "Others",
] as const;

const ICONS: Record<string, LucideIcon> = {
  email: Mail,
  "social media": Users,
  work: Briefcase,
  development: Code2,
  gaming: Gamepad2,
  shopping: ShoppingBag,
  education: GraduationCap,
  entertainment: Clapperboard,
  others: Folder,
};

export function categoryIcon(name: string): LucideIcon {
  return ICONS[name.trim().toLocaleLowerCase()] ?? Tag;
}

export function allCategories(custom: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of [...DEFAULT_CATEGORIES, ...custom]) {
    const k = c.trim().toLocaleLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(c.trim());
  }
  return out;
}
