import { describe, it, expect } from "vitest";
import { Store } from "../src/store.js";
import { makeFallbackHarness } from "./helpers/fallback.js";

async function paid() {
  const h = makeFallbackHarness();
  const id = (await h.exec()).json().payment_id as string;
  h.st.orderStatus = "PROCESSED";
  return { h, id };
}
const get = (h: ReturnType<typeof makeFallbackHarness>, id: string) => h.app.inject({ url: `/payments/${id}` });

describe("fallback_checkout: PROCESSED -> succeeded -> issue exactly once", () => {
  it("F4: succeeded after one /issue call, and repeated refreshes never issue again", async () => {
    const { h, id } = await paid();
    const g1 = await get(h, id);
    expect(g1.statusCode).toBe(200);
    expect(g1.json()).toMatchObject({ status: "succeeded", mode: "fallback_checkout", pine_order_id: "order_1" });
    expect(h.st.issues).toEqual([{ terms_hash: expect.stringMatching(/^sha256:/), payment_ref: "order_1" }]);
    await get(h, id); await get(h, id);
    expect(h.st.issues).toHaveLength(1);
  });
  it("concurrent refreshes still issue once", async () => {
    const { h, id } = await paid();
    await Promise.all([get(h, id), get(h, id), get(h, id)]);
    expect(h.st.issues).toHaveLength(1);
  });
  it("a transient /issue failure keeps the payment pending and the next poll retries", async () => {
    const { h, id } = await paid();
    h.st.issueStatus = 503; h.st.issueBody = { code: "UNAVAILABLE" };
    expect((await get(h, id)).json().status).toBe("pending");
    h.st.issueStatus = 200; h.st.issueBody = { issuance: { simulated_policy_ref: "SIM-1" } };
    expect((await get(h, id)).json().status).toBe("succeeded");
    expect(h.st.issues).toHaveLength(2); // one failed attempt, one success: the insurer is idempotent on payment_ref
  });
  it("409 TERMS_HASH_MISMATCH after capture is a failed receipt with ISSUE_TERMS_HASH_MISMATCH and no retry", async () => {
    const { h, id } = await paid();
    h.st.issueStatus = 409; h.st.issueBody = { error: { code: "TERMS_HASH_MISMATCH", message: "x", details: {} } };
    expect((await get(h, id)).json()).toMatchObject({ status: "failed", failure_code: "ISSUE_TERMS_HASH_MISMATCH" });
    await get(h, id);
    expect(h.st.issues).toHaveLength(1);
  });
  it("409 ALREADY_ISSUED is a failed receipt with ISSUE_ALREADY_ISSUED", async () => {
    const { h, id } = await paid();
    h.st.issueStatus = 409; h.st.issueBody = { error: { code: "ALREADY_ISSUED", message: "x", details: {} } };
    expect((await get(h, id)).json()).toMatchObject({ status: "failed", failure_code: "ISSUE_ALREADY_ISSUED" });
  });

  describe("crash between claimIssue and updatePayment (stuck issuing)", () => {
    class CrashyStore extends Store {
      crashOnce = false;
      override updatePayment(id: string, p: Parameters<Store["updatePayment"]>[1]): void {
        if (this.crashOnce && p.issue_state === "done") { this.crashOnce = false; throw new Error("simulated crash"); }
        super.updatePayment(id, p);
      }
    }
    async function crashed() {
      const store = new CrashyStore(":memory:");
      const h = makeFallbackHarness({ store });
      const id = (await h.exec()).json().payment_id as string;
      h.st.orderStatus = "PROCESSED";
      store.crashOnce = true;
      expect((await get(h, id)).statusCode).toBe(500); // process "died" after the claim and the insurer call
      expect(store.getPayment(id)!.issue_state).toBe("issuing");
      return { h, id, store };
    }
    it("within the lease the claim is respected: pending, no second /issue", async () => {
      const { h, id } = await crashed();
      h.clock.advance(29_000);
      expect((await get(h, id)).json().status).toBe("pending");
      expect(h.st.issues).toHaveLength(1);
    });
    it("after the lease a later refresh reclaims, re-calls /issue and succeeds; further polls do not issue again", async () => {
      const { h, id, store } = await crashed();
      h.clock.advance(31_000);
      expect((await get(h, id)).json().status).toBe("succeeded");
      expect(h.st.issues).toHaveLength(2); // the insurer is idempotent on payment_ref
      expect(h.st.issues[1].payment_ref).toBe("order_1");
      expect(store.getPayment(id)!.issue_state).toBe("done");
      await get(h, id);
      expect(h.st.issues).toHaveLength(2);
    });
    it("concurrent refreshes after the lease reclaim exactly once", async () => {
      const { h, id } = await crashed();
      h.clock.advance(31_000);
      await Promise.all([get(h, id), get(h, id), get(h, id)]);
      expect(h.st.issues).toHaveLength(2);
    });
  });
});
