import { parsePhoneNumberFromString } from "libphonenumber-js/min";

export function normalizeIndianPhone(input: string): string {
  const phone = parsePhoneNumberFromString(input, { defaultCountry: "IN", extract: false });
  if (phone?.country !== "IN" || phone.ext || !phone.isValid()) {
    throw new Error("Enter a valid Indian phone number");
  }
  return phone.number;
}
