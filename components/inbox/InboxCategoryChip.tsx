"use client";

import { categoryChipClass, categoryLabel } from "./inboxUtils";

export default function InboxCategoryChip({
  category,
}: {
  category: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium capitalize ${categoryChipClass(category)}`}
    >
      {categoryLabel(category)}
    </span>
  );
}
