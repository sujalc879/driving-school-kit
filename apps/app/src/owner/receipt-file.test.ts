import type { Download } from "@ds/shared/contract";
import { afterEach, expect, it, vi } from "vitest";
import { openReceipt } from "./receipt-file.native";

const native = vi.hoisted(() => ({
  create: vi.fn(),
  write: vi.fn(),
  download: vi.fn(),
  share: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "test" }));
vi.mock("expo-file-system", () => ({
  Paths: { cache: "file:///private" },
  File: class {
    uri: string;
    exists = true;
    constructor(directory: string, name: string) {
      this.uri = `${directory}/${name}`;
    }
    create = native.create;
    write = native.write;
    delete = native.remove;
    static downloadFileAsync = native.download;
  },
}));
vi.mock("expo-sharing", () => ({ isAvailableAsync: async () => true, shareAsync: native.share }));

const local: Download = { kind: "local", filename: "receipt.pdf", base64: "JVBERg==" };
const remote: Download = {
  kind: "s3",
  filename: "receipt.pdf",
  url: "https://example.test/signed",
  expiresAt: "2027-01-04T02:45:00Z",
};
afterEach(() => {
  vi.resetAllMocks();
});

it("cleans up the native PDF after closing or cancelling the share sheet", async () => {
  await openReceipt(local, () => true);
  expect(native.write).toHaveBeenCalledWith(local.base64, { encoding: "base64" });
  expect(native.share).toHaveBeenCalledWith(
    "file:///private/test-receipt.pdf",
    expect.objectContaining({ mimeType: "application/pdf" }),
  );
  expect(native.remove).toHaveBeenCalledOnce();
  native.share.mockRejectedValueOnce(Error("Share cancelled"));
  await expect(openReceipt(local, () => true)).rejects.toThrow("Share cancelled");
  expect(native.remove).toHaveBeenCalledTimes(2);
});

it("uses a signed URL without credentials, removes partial files and checks the session before sharing", async () => {
  native.download.mockRejectedValueOnce(Error("disconnected"));
  await expect(openReceipt(remote, () => true)).rejects.toThrow("disconnected");
  expect(native.download).toHaveBeenCalledWith(
    remote.url,
    expect.objectContaining({ uri: "file:///private/test-receipt.pdf" }),
  );
  expect(native.remove).toHaveBeenCalledOnce();
  let active = true;
  native.download.mockImplementationOnce(async () => {
    active = false;
  });
  await openReceipt(remote, () => active);
  expect(native.share).not.toHaveBeenCalled();
  expect(native.remove).toHaveBeenCalledTimes(2);
});
