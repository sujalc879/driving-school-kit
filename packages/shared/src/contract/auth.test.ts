import { describe, expect, it } from "vitest";
import { authResponseSchema, changePasswordSchema, loginSchema } from "./auth.ts";
import { createSchoolSchema, updateSchoolSchema } from "./schools.ts";

describe("auth contracts", () => {
  it("normalizes email and Indian phone identifiers before login", () => {
    const credentials = { platform: "android", password: "old" };
    expect(loginSchema.parse({ ...credentials, login: " Owner@EXAMPLE.test " }).login).toBe(
      "owner@example.test",
    );
    expect(loginSchema.parse({ ...credentials, login: "9999910010" }).login).toBe("+919999910010");
    for (const login of ["", "123", "something +919999910010 else", "+12025550101"]) {
      expect(loginSchema.safeParse({ ...credentials, login }).success).toBe(false);
    }
    expect(
      loginSchema.safeParse({ ...credentials, login: "owner@example.test", schoolId: "other" })
        .success,
    ).toBe(false);
  });

  it("accepts existing passwords while enforcing the new-password policy", () => {
    expect(
      changePasswordSchema.parse({ currentPassword: "old", newPassword: "  long password  " })
        .newPassword,
    ).toBe("  long password  ");
    expect(changePasswordSchema.safeParse({ ticket: "ticket", newPassword: "short" }).success).toBe(
      false,
    );
  });

  it("uses distinct native and browser credential responses", () => {
    const session = { next: "signed_in", role: "owner", accessToken: "access", expiresIn: 900 };
    expect(authResponseSchema.safeParse({ ...session, platform: "web" }).success).toBe(true);
    expect(
      authResponseSchema.safeParse({ ...session, platform: "web", refreshToken: "secret" }).success,
    ).toBe(false);
    expect(authResponseSchema.safeParse({ ...session, platform: "android" }).success).toBe(false);
    expect(
      authResponseSchema.safeParse({ ...session, platform: "android", refreshToken: "secret" })
        .success,
    ).toBe(true);
  });

  it("validates provisioning and rejects empty updates", () => {
    const school = {
      name: " Test Motor School ",
      receiptPrefix: "TMS",
      planStatus: "active",
      expiryDate: null,
      owner: { name: "Test Owner", phone: "9999910010", temporaryPassword: "temp password 123" },
    };
    expect(createSchoolSchema.parse(school).owner.phone).toBe("+919999910010");
    expect(
      createSchoolSchema.safeParse({
        ...school,
        owner: { name: "Owner", temporaryPassword: "temp password 123" },
      }).success,
    ).toBe(false);
    expect(updateSchoolSchema.safeParse({}).success).toBe(false);
    expect(updateSchoolSchema.safeParse({ expiryDate: "2026-02-29" }).success).toBe(false);
  });
});
