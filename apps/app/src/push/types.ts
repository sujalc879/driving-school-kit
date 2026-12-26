export type PushPermission = "granted" | "askable" | "blocked";
/** What the person decided on this phone: not now, or no notifications. */
export type PushChoice = "later" | "off";
type Listeners = {
  /** A push arrived while the app is open. */
  received: () => void;
  /** Someone tapped a push, even if that started the app. */
  opened: (data: unknown) => void;
  /** This phone's token changed. */
  renewed: () => void;
};

/** What the app needs from the phone. Screens and tests never touch the Expo module. */
export interface PushDevice {
  /** False in Expo Go and in a build that has no Expo project. */
  readonly supported: boolean;
  permission(): Promise<PushPermission>;
  /** Show the phone's own question. */
  ask(): Promise<PushPermission>;
  token(): Promise<string>;
  listen(on: Listeners): Promise<() => void>;
  readChoice(): Promise<string | null>;
  saveChoice(choice: PushChoice | null): Promise<void>;
}
