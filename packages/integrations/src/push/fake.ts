export type Push = {
  eventId: string;
  recipientId: string;
  kind:
    | "schedule_changed"
    | "new_student"
    | "schedule_failed"
    | "receipt_failed"
    | "report_failed"
    | "message_failed"
    | "whatsapp_action_needed";
};
export interface PushDriver {
  send(event: Push): Promise<void>;
}
export class FakePush implements PushDriver {
  readonly records = new Map<string, Push>();
  async send(event: Push) {
    this.records.set(event.eventId, event);
  }
}
