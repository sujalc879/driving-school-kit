import type { Download, ExportDownload } from "@ds/shared/contract";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { fileType } from "./file-type";

async function openFile(download: Download | ExportDownload, active: () => boolean) {
  if (!(await isAvailableAsync())) throw new Error("Sharing unavailable");
  if (!active()) return;
  const file = new File(Paths.cache, `${randomUUID()}-${download.filename}`);
  try {
    if (download.kind === "local") {
      file.create();
      await file.write(download.base64, { encoding: "base64" });
    } else {
      await File.downloadFileAsync(download.url, file);
    }
    if (active()) {
      await shareAsync(file.uri, {
        ...fileType(download),
        dialogTitle: "format" in download ? "Share fee report" : "Share receipt",
      });
    }
  } finally {
    if (file.exists) file.delete();
  }
}

export const openReceipt = (file: Download, active: () => boolean) => openFile(file, active);
export const openExport = (file: ExportDownload, active: () => boolean) => openFile(file, active);
