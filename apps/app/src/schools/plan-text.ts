import { formatDate } from "@ds/shared";
import type { SchoolSummary } from "@ds/shared/contract";

export const planText = ({ planStatus, readOnly, receiptPrefix, expiryDate }: SchoolSummary) =>
  [
    planStatus,
    readOnly ? "Read-only" : "Can make changes",
    receiptPrefix,
    expiryDate ? `Last usable day ${formatDate(expiryDate)}` : "No expiry date",
  ].join(" · ");
