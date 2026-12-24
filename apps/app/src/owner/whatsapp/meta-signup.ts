import {
  type Connect,
  type SignupAttempt,
  signupEventSchema,
  signupLoginSchema,
} from "@ds/shared/contract";

/** The parts of Meta's browser SDK that Embedded Signup uses. */
export type FacebookSdk = {
  init(options: { appId: string; version: string; xfbml: false; autoLogAppEvents: false }): void;
  login(callback: (response: unknown) => void, options: object): void;
};
declare global {
  interface Window {
    FB?: FacebookSdk;
  }
}
export type SignupResult = Pick<Connect, "code" | "wabaId" | "phoneNumberId">;

const popupOrigins = ["https://www.facebook.com", "https://web.facebook.com"];
let loading: Promise<FacebookSdk> | undefined;

/** Load Meta's script. Call this only after the owner chose to start a live sign-up. */
export function loadMeta({ appId, graphVersion }: SignupAttempt): Promise<FacebookSdk> {
  loading ??= new Promise<FacebookSdk>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://connect.facebook.net/en_US/sdk.js";
    script.async = true;
    script.crossOrigin = "anonymous";
    const fail = () => {
      // Let the owner try again, for example after turning off a blocker.
      loading = undefined;
      script.remove();
      reject(new Error("Meta's sign-up did not load. Check your connection or ad blocker."));
    };
    script.onerror = fail;
    script.onload = () => {
      const sdk = window.FB;
      if (!sdk) return fail();
      sdk.init({ appId, version: graphVersion, xfbml: false, autoLogAppEvents: false });
      resolve(sdk);
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Open the popup and wait for both of its answers: the code from the login callback and the
 * number from a window message. They can arrive in either order. Resolve with null if the
 * owner closes it. Call this directly from a button press, or the browser blocks the popup.
 *
 * The option names follow RESEARCH_NOTES §1.5 (Embedded Signup v4). Confirm them, and that
 * the coexistence event names the phone number, during live acceptance.
 */
export function openSignup(
  sdk: FacebookSdk,
  { configId, state }: SignupAttempt,
  mode: Connect["mode"],
  signal: AbortSignal,
): Promise<SignupResult | null> {
  return new Promise((resolve, reject) => {
    let code: string | undefined;
    let ids: Omit<SignupResult, "code"> | undefined;
    let popup: MessageEventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function stop() {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      signal.removeEventListener("abort", cancel);
    }
    function cancel() {
      stop();
      resolve(null);
    }
    function refuse(message: string) {
      stop();
      reject(new Error(message));
    }
    function finish() {
      if (!code || !ids) return;
      stop();
      resolve({ code, ...ids });
    }
    function receive(event: MessageEvent) {
      if (!popupOrigins.includes(event.origin) || typeof event.data !== "string") return;
      if (!event.source || event.source === window) return;
      let data: unknown;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      const message = signupEventSchema.safeParse(data);
      if (!message.success) return;
      // Every answer has to come from the window that sent the first one.
      popup ??= event.source;
      if (popup !== event.source) return;
      if (message.data.event === "CANCEL") return cancel();
      if (!("data" in message.data)) return refuse("Meta reported a problem. Start again.");
      if (message.data.state && message.data.state !== state) return;
      const existing = message.data.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING";
      if (existing !== (mode === "coexistence"))
        return refuse("The number did not match your choice. Pick the other option and try again.");
      ids = { wabaId: message.data.data.waba_id, phoneNumberId: message.data.data.phone_number_id };
      finish();
    }

    if (signal.aborted) return resolve(null);
    window.addEventListener("message", receive);
    signal.addEventListener("abort", cancel);
    sdk.login(
      (response) => {
        if (signal.aborted) return;
        const login = signupLoginSchema.safeParse(response);
        if (!login.success) return cancel();
        const { authResponse } = login.data;
        if (authResponse.state && authResponse.state !== state)
          return refuse("This sign-up belongs to another request. Start again.");
        code = authResponse.code;
        finish();
        if (!ids)
          timer = setTimeout(
            () => refuse("Meta did not return a phone number. Start again."),
            15_000,
          );
      },
      {
        config_id: configId,
        response_type: "code",
        override_default_response_type: true,
        extras: {
          setup: {},
          ...(mode === "coexistence" ? { featureType: "whatsapp_business_app_onboarding" } : {}),
        },
      },
    );
  });
}
