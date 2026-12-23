import type { Download } from "@ds/shared/contract";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";

export async function openReceipt(download: Download, active: () => boolean) {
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
        mimeType: "application/pdf",
        UTI: "com.adobe.pdf",
        dialogTitle: "Share receipt",
      });
    }
  } finally {
    if (file.exists) file.delete();
  }
}
