import { z } from "zod";
export const ownerIdSchema = z.strictObject({ id: z.uuid() });
export const listSchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export const pageOf = <T extends z.ZodType>(item: T) =>
  z.strictObject({ items: z.array(item), nextCursor: z.uuid().nullable() });
export const shortText = z.string().trim().min(1, "Required").max(120);
export const paiseSchema = z.int32().nonnegative();
export const dateSchema = z.iso
  .date()
  .refine((d) => d >= "0001-01-01" && d <= "9998-12-31", "Enter a valid date");
export const changed = (value: object) => Object.keys(value).length > 0;
