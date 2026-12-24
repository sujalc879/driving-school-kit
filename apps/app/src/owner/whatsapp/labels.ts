import type { MessageView, TemplateName, WhatsappState } from "@ds/shared/contract";

export const templateLabel: Record<TemplateName, string> = {
  admission_receipt: "Admission receipt",
  admission_welcome: "Welcome",
  payment_receipt: "Payment receipt",
  lesson_completed: "Lesson update",
  course_completed: "Course completed",
};
export const connectionLabel: Record<WhatsappState["status"], string> = {
  disconnected: "Not connected",
  connecting: "Connecting",
  connected: "Connected",
  action_needed: "Needs attention",
};
const messageLabel: Record<MessageView["status"], string> = {
  queued: "Waiting to send",
  skipped: "Not sent",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  failed: "Failed",
  uncertain: "Not confirmed",
  historical: "Recorded before WhatsApp was set up",
};

// Every reason says what happened and, where there is one, what to do next.
const reasons: Record<string, string> = {
  // Why a message was not sent
  school_read_only: "the school is read-only",
  opted_out: "the student sent STOP",
  no_opt_in: "the student has not agreed to WhatsApp messages",
  guardian_consent_required: "guardian consent is missing",
  whatsapp_not_connected: "WhatsApp was not connected",
  undone: "the lesson was undone",
  payment_voided: "the payment was voided",
  already_delivered: "an earlier attempt was delivered",
  student_archived: "the student is archived",
  contact_changed: "the student's phone number changed",
  sender_changed: "the school's WhatsApp number changed",
  template_not_approved: "Meta has not approved this message",
  enrollment_cancelled: "the enrollment was cancelled",
  identity_conflict: "WhatsApp linked this number to another student. Check the phone number",
  // Why a message failed
  receipt_unavailable: "the receipt PDF is not available",
  attempts_exhausted: "it could not be sent after several tries",
  delivery_uncertain: "WhatsApp did not answer. The student may have received it",
  meta_131026: "this number can't receive it. Check that it is on WhatsApp",
  meta_131047: "WhatsApp did not accept it",
  meta_131049: "WhatsApp limited messages to this student. Try again later",
  // Why the connection is not ready
  setup_in_progress: "Setting up a new number. The current one stays in use until then.",
  code_expired: "Meta's sign-up code ran out before it was used. Connect again.",
  verification_failed: "Meta could not verify this account. Connect again.",
  invalid_grant:
    "The sign-up did not allow access to this account. Connect again and accept all permissions.",
  phone_mismatch: "The number does not belong to the chosen WhatsApp account. Connect again.",
  number_unverified:
    "Meta has not verified this number yet. Finish that in Meta and connect again.",
  invalid_phone: "Only Indian phone numbers can be connected.",
  mode_mismatch: "The number did not match your choice. Connect again and pick the other option.",
  number_in_use: "Another school already uses this number. Use a different one.",
  subscription_failed: "Meta did not allow delivery updates for this number. Connect again.",
  registration_failed: "Meta refused the number or PIN. Connect again with the right PIN.",
  templates_failed: "Meta did not accept the message templates. Contact support.",
  provider_unavailable: "Meta did not respond. Connect again later.",
  setup_interrupted: "Setup was interrupted. Connect again.",
  templates_pending: "Waiting for Meta to approve the message templates.",
  billing_unknown: "Waiting for Meta to confirm the payment method.",
  billing_missing: "Add a payment method in Meta.",
  number_not_ready: "Meta has not activated this number.",
  test_pending: "Finish the owner test.",
  template_rejected: "Meta rejected a message template. Contact support.",
  template_paused: "Meta paused a message template. Contact support.",
  template_disabled: "Meta disabled a message template. Contact support.",
  quality_low: "Meta gave this number a low quality rating. Check for complaints or blocks.",
  token_revoked: "Access was removed in Meta. Connect again.",
  number_missing: "This number is no longer in your WhatsApp account. Connect again.",
  access_lost: "Meta no longer allows access to this account. Connect again.",
  // Why one template can't be used
  template_missing: "It is missing from the WhatsApp account",
  template_mismatch: "Its text was changed in Meta",
  template_unavailable: "Meta gave no reason",
  category_changed: "Meta changed its category",
  // Why the owner test failed
  test_expired: "The phrase ran out. Start a new test.",
  number_hidden: "That account hides its phone number. Use one that shows it.",
  same_number: "The message came from the school's own number. Use a different WhatsApp account.",
  sender_unclear: "That number is linked to more than one student. Use a different account.",
  sender_opted_out: "That number sent STOP to this school. Use a different account.",
  reply_failed: "The reply could not be delivered. Start a new test.",
};

export function reasonText(reason: string | null) {
  if (!reason) return null;
  const code = /^meta_(\d+)$/.exec(reason)?.[1];
  return reasons[reason] ?? (code ? `WhatsApp refused it (code ${code})` : "Contact support");
}

/** What the owner should know or do about the connection now. */
export function connectionText({ status, reason }: Pick<WhatsappState, "status" | "reason">) {
  const text = reasonText(reason);
  // A connected number has no problem of its own. This is about a try to replace it.
  return text && status === "connected" && reason !== "setup_in_progress"
    ? `The last try to connect did not work. ${text}`
    : text;
}

const explained: MessageView["status"][] = ["skipped", "failed", "uncertain"];
export function messageText({ status, reason }: Pick<MessageView, "status" | "reason">) {
  const why = explained.includes(status) ? reasonText(reason) : null;
  return why ? `${messageLabel[status]} · ${why}` : messageLabel[status];
}

const templateStatus = {
  pending: "Waiting for approval",
  approved: "Approved",
  rejected: "Rejected",
  paused: "Paused",
  disabled: "Can't be used",
};
export function templateText({ name, status, reason }: WhatsappState["templates"][number]) {
  // Meta's own codes look like INVALID_FORMAT. NONE means that it gave no reason.
  const code = reason && reason !== "NONE" ? reason.toLowerCase().replaceAll("_", " ") : null;
  const why = reasons[reason ?? ""] ?? (code && `Meta's reason: ${code}`);
  return [templateLabel[name], templateStatus[status], why].filter(Boolean).join(" · ");
}

type Step = { label: string; done: boolean; text: string };
/** The three checks and the number itself, in words. Never rely on color. */
export function checklist(state: WhatsappState): Step[] {
  const approved = state.templates.filter((t) => t.status === "approved").length;
  const billing = {
    confirmed: "Confirmed by Meta",
    missing: "Not added yet",
    unknown: "Not confirmed yet",
  }[state.billing];
  const test = {
    passed: "Passed",
    sent: "Reply sent. Waiting for delivery",
    pending: "Not done yet",
    failed: reasonText(state.testReason) ?? "Failed",
  }[state.test];
  return [
    {
      label: "Message templates",
      done: approved === state.templates.length && approved > 0,
      text: `${approved} of ${state.templates.length || 5} approved`,
    },
    { label: "Payment method in Meta", done: state.billing === "confirmed", text: billing },
    { label: "Owner test", done: state.test === "passed", text: test },
  ];
}
