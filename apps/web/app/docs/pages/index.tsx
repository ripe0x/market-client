import type { NavGroup } from "../Sidebar";
import { docs } from "./start";

export const DOCS = docs;
export const NAV: NavGroup[] = DOCS.reduce<NavGroup[]>((groups, doc) => {
  const item = { href: doc.slug ? `/docs/${doc.slug}` : "/docs", title: doc.title };
  const last = groups[groups.length - 1];
  if (last?.group === doc.group) last.items.push(item);
  else groups.push({ group: doc.group, items: [item] });
  return groups;
}, []);
