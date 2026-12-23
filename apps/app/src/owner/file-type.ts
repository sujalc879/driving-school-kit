import type { Download, ExportDownload } from "@ds/shared/contract";

export function fileType(file: Download | ExportDownload) {
  return "format" in file && file.format === "xlsx"
    ? {
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        UTI: "org.openxmlformats.spreadsheetml.sheet",
      }
    : { mimeType: "application/pdf", UTI: "com.adobe.pdf" };
}
