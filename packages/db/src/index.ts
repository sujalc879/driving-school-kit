export { findUserForLogin } from "./auth.js";
export { disconnectDatabase, type Tx, withPlatform, withSchool } from "./client.js";
export { DatabaseError, isClientRequestConflict, mapDatabaseError } from "./errors.js";
export type {
  AuditLog,
  AuthSession,
  ClassSession,
  Course,
  CourseLesson,
  DeviceToken,
  Enrollment,
  EnrollmentLesson,
  Message,
  Payment,
  ReceiptCounter,
  ReceiptFile,
  School,
  SchoolHoliday,
  Student,
  User,
  WhatsappAccount,
  WhatsappTemplate,
} from "./generated/prisma/client.js";
export { createDatabaseHealthProbe } from "./health.ts";
export { takeReceiptNumber } from "./receipt-counter.js";
