import {
  type AuthResult,
  authResponseSchema,
  type Platform,
  type SupportView,
  signedInSchema,
} from "@ds/shared/contract";
import { SUPPORT_VIEW_ENDED } from "@ds/shared/errors";
import { ApiError, type RequestApi } from "../api/client";

export type Realm = "school" | "admin";
export type SessionState =
  | { next: "restoring" | "signed_out" | "update_required" }
  | { next: "restore_failed"; message: string }
  | (AuthResult & {
      /** The school an admin is looking at. It lives in memory, so a reload returns to Admin. */
      support?: SupportView;
      /** The server ended the last view, so say why the admin screens are back. */
      supportEnded?: true;
    });

export interface CredentialStore {
  read(): Promise<string | null>;
  write(value: string | null): Promise<void>;
  // All browser tabs acquire the same origin-wide lock for cookie mutations.
  lock<T>(operation: () => Promise<T>): Promise<T>;
}

const ownerPrefix = "/v1/owner/";
/** Owner screens keep their addresses. The support view answers them in the owner's place. */
function supportPath(path: string, support?: SupportView) {
  return support && path.startsWith(ownerPrefix)
    ? `/v1/admin/support/${support.id}/owner/${path.slice(ownerPrefix.length)}`
    : path;
}

function authPath(realm: Realm, action: string) {
  return `/v1/${realm === "admin" ? "admin/" : ""}auth/${action}`;
}

export class Sessions {
  state: SessionState = { next: "restoring" };
  private listeners = new Set<() => void>();
  private realm: Realm = "school";
  private generation = 0;
  private credential: string | null = null;
  private refreshInFlight?: Promise<void>;

  constructor(
    readonly platform: Platform,
    private api: RequestApi,
    private store: CredentialStore,
    private clearPrivateData: () => void,
  ) {}

  subscribe = (callback: () => void) => {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  };
  snapshot = () => this.state;

  // A stable, non-secret cache partition across refreshes of the same identity.
  get identity() {
    return this.generation;
  }

  private set(state: SessionState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private reset() {
    this.generation++;
    this.clearPrivateData();
    this.set({ next: "signed_out" });
  }

  private async call(path: string, request: Parameters<RequestApi>[1]) {
    try {
      return await this.api(path, request);
    } catch (error) {
      if (error instanceof ApiError && error.status === 426) {
        this.clearPrivateData();
        this.set({ next: "update_required" });
      }
      throw error;
    }
  }

  private async accept(result: AuthResult, newIdentity: boolean) {
    if (result.next === "signed_in") {
      if (
        result.platform !== this.platform ||
        (result.role === "admin" && this.platform !== "web")
      ) {
        throw new Error("Use the web");
      }
      this.realm = result.role === "admin" ? "admin" : "school";
      if (this.platform === "web") {
        // The random suffix distinguishes accounts in tabs even when both use the same role.
        if (newIdentity) this.credential = `${this.realm}:${crypto.randomUUID()}`;
      } else {
        if (result.platform === "web") throw new Error("Please sign in again");
        this.credential = result.refreshToken;
      }
      if (newIdentity || this.platform !== "web") await this.store.write(this.credential);
    }
    // A renewed access token belongs to the same sign-in and keeps an open support view.
    const support = this.state.next === "signed_in" ? this.state.support : undefined;
    if (newIdentity) {
      this.generation++;
      this.clearPrivateData();
    }
    this.set(!newIdentity && support ? { ...result, support } : result);
  }

  /** Switch between an admin's own screens and a school's. Nothing cached may cross over. */
  private show(change: Pick<SessionState & { next: "signed_in" }, "support" | "supportEnded">) {
    if (this.state.next !== "signed_in" || this.state.role !== "admin")
      throw new Error("Please sign in");
    const { support, supportEnded, ...signedIn } = this.state;
    this.generation++;
    this.clearPrivateData();
    this.set({ ...signedIn, ...change });
  }

  enterSupport(support: SupportView) {
    this.show({ support });
  }

  /** Leave the school. If the server can't be told now, the view still ends by itself. */
  async leaveSupport() {
    if (this.state.next !== "signed_in" || !this.state.support) return;
    const { id } = this.state.support;
    await this.request(`/v1/admin/support/${id}`, { method: "DELETE" }).catch(() => {});
    if (this.state.next === "signed_in" && this.state.support?.id === id) this.show({});
  }

  async restore() {
    try {
      await this.store.lock(async () => {
        const saved = await this.store.read();
        if (this.credential === saved && this.state.next === "signed_in") return;
        this.reset();
        this.credential = saved;
        if (!saved) return;
        this.realm = this.platform === "web" && saved.startsWith("admin:") ? "admin" : "school";
        this.set({ next: "restoring" });
        try {
          await this.rotate();
        } catch {
          if (this.state.next === "update_required" || this.state.next === "signed_out") return;
          this.set({
            next: "restore_failed",
            message: "Could not restore your session. Check your connection and try again.",
          });
        }
      });
    } catch (error) {
      this.clearPrivateData();
      this.set({
        next: "restore_failed",
        message: error instanceof Error ? error.message : "Could not open secure storage.",
      });
    }
  }

  private refreshBody() {
    return this.platform === "web" ? {} : { refreshToken: this.credential };
  }

  private async checkIdentity() {
    if ((await this.store.read()) !== this.credential) {
      this.reset();
      throw new Error("Your session changed. Sign in again.");
    }
  }

  private async rotate() {
    await this.checkIdentity();
    try {
      const raw = await this.call(authPath(this.realm, "refresh"), {
        method: "POST",
        body: this.refreshBody(),
      });
      await this.accept(signedInSchema.parse(raw), false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.credential = null;
        await this.store.write(null);
        this.reset();
      }
      throw error;
    }
  }

  private refresh(accessToken: string) {
    if (!this.refreshInFlight) {
      this.refreshInFlight = this.store
        .lock(async () => {
          if (this.state.next === "signed_in" && this.state.accessToken === accessToken)
            await this.rotate();
        })
        .finally(() => {
          this.refreshInFlight = undefined;
        });
    }
    return this.refreshInFlight;
  }

  async request(path: string, request: Parameters<RequestApi>[1] = {}) {
    const session = this.state;
    if (session.next !== "signed_in") throw new Error("Please sign in");
    const generation = this.generation;
    const address = supportPath(path, session.support);
    if (this.platform === "web") await this.checkIdentity();
    const send = async (accessToken: string) => {
      try {
        const result = await this.call(address, { ...request, accessToken });
        if (generation !== this.generation) throw new Error("Your session changed. Please reload.");
        return result;
      } catch (error) {
        const ended = error instanceof ApiError && error.code === SUPPORT_VIEW_ENDED;
        if (ended && generation === this.generation) this.show({ supportEnded: true });
        throw error;
      }
    };
    try {
      return await send(session.accessToken);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401 && error.code === "UNAUTHENTICATED"))
        throw error;
      await this.refresh(session.accessToken);
      if (generation !== this.generation || this.state.next !== "signed_in") throw error;
      return send(this.state.accessToken);
    }
  }

  async login(body: unknown) {
    await this.store.lock(async () => {
      const result = authResponseSchema.parse(
        await this.call("/v1/auth/login", { method: "POST", body }),
      );
      this.realm =
        result.next === "enrol_totp" || result.next === "verify_totp" ? "admin" : "school";
      await this.accept(result, true);
    });
  }

  async totp(body: unknown) {
    await this.store.lock(async () => {
      const result = authResponseSchema.parse(
        await this.call("/v1/admin/auth/totp", { method: "POST", body }),
      );
      this.realm = "admin";
      await this.accept(result, true);
    });
  }

  async changePassword(body: unknown) {
    await this.store.lock(async () => {
      const send = () =>
        this.call(authPath(this.realm, "change-password"), {
          method: "POST",
          body,
          accessToken: this.state.next === "signed_in" ? this.state.accessToken : undefined,
        });
      let response: unknown;
      if (this.state.next === "signed_in") await this.checkIdentity();
      try {
        response = await send();
      } catch (error) {
        if (
          !(
            this.state.next === "signed_in" &&
            error instanceof ApiError &&
            error.status === 401 &&
            error.code === "UNAUTHENTICATED"
          )
        )
          throw error;
        await this.rotate();
        response = await send();
      }
      const result = signedInSchema.parse(response);
      await this.accept(result, true);
    });
  }

  async logout() {
    await this.store.lock(async () => {
      if (this.state.next === "signed_in") {
        await this.checkIdentity();
        try {
          await this.call(authPath(this.realm, "logout"), {
            method: "POST",
            body: this.refreshBody(),
          });
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 401)) throw error;
        }
      }
      this.credential = null;
      await this.store.write(null);
      this.reset();
    });
  }

  cancelChallenge() {
    this.reset();
  }
}
