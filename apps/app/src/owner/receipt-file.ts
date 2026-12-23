import type { Download, ExportDownload } from "@ds/shared/contract";
import { fileType } from "./file-type";

async function openFile(file: Download | ExportDownload, active: () => boolean) {
  if (!active()) return;
  const link = document.createElement("a");
  link.download = file.filename;
  link.referrerPolicy = "no-referrer";
  if (file.kind === "local") {
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    link.href = URL.createObjectURL(new Blob([bytes], { type: fileType(file).mimeType }));
  } else {
    link.href = file.url;
  }
  try {
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    if (file.kind === "local") setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

export const openReceipt = (file: Download, active: () => boolean) => openFile(file, active);
export const openExport = (file: ExportDownload, active: () => boolean) => openFile(file, active);
