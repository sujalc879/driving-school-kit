import { expect, it } from "vitest";
import { storageSettings } from "./index.js";

it("refuses production without a storage choice", () => {
  const production = { NODE_ENV: "production" };
  const s3 = { ...production, STORAGE_DRIVER: "s3", AWS_REGION: "ap-south-1", S3_BUCKET: "files" };
  expect(storageSettings(s3)).toEqual({ driver: "s3", region: "ap-south-1", bucket: "files" });
  for (const [name, env] of [
    ["STORAGE_DRIVER", production],
    ["STORAGE_DRIVER", { ...production, STORAGE_DRIVER: " " }],
    ["STORAGE_DRIVER", { ...production, STORAGE_DRIVER: "disk" }],
    ["AWS_REGION", { ...s3, AWS_REGION: "" }],
    ["S3_BUCKET", { ...s3, S3_BUCKET: undefined }],
    // A folder inside the container disappears with it.
    ["STORAGE_LOCAL_DIR", { ...production, STORAGE_DRIVER: "local" }],
    ["STORAGE_LOCAL_DIR", { ...production, STORAGE_DRIVER: "local", STORAGE_LOCAL_DIR: ".data" }],
  ] as const)
    expect(() => storageSettings(env), JSON.stringify(env)).toThrow(
      expect.objectContaining({ code: name, message: `Check the setting ${name}` }),
    );
  // A rehearsal on one computer names a folder on purpose.
  const rehearsal = { ...production, STORAGE_DRIVER: "local", STORAGE_LOCAL_DIR: "/data" };
  expect(storageSettings(rehearsal)).toEqual({ driver: "local", directory: "/data" });

  // Development and tests stay on this computer.
  expect(storageSettings({}).driver).toBe("local");
  expect(() => storageSettings({ ...s3, NODE_ENV: "test" })).toThrow("Use local storage in tests");
});
