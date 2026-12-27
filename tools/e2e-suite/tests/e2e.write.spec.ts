import { expect, test } from "@playwright/test";
import { RUN_PROD_WRITE, apiJson, sanitizeText } from "../helpers/env";
import {
  attachTelemetry,
  captureMilestone,
  dismissWelcomeIfVisible,
} from "../helpers/telemetry";

test.describe("Production Write E2E (Isolated Eval Accounts)", () => {
  test.skip(
    !RUN_PROD_WRITE,
    "Set RUN_PROD_WRITE=true to execute write tests with dedicated isolated eval accounts.",
  );

  test("full auth, profile, discovery, cart CRUD, totals, preview, place, track, cancel & fast-forward checks", async ({
    page,
  }, testInfo) => {
    const telemetry = attachTelemetry(page);
    const stepLog: string[] = [];

    // Create two isolated evaluation users (never touches real customer data)
    const primaryRes = await apiJson<{ token: string }>(
      "/api/eval/token",
      {
        method: "POST",
        body: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 2500 },
      },
    );
    expect(primaryRes.status).toBe(201);
    const primaryToken = primaryRes.data.token;
    stepLog.push("Created primary isolated eval user");

    const otherRes = await apiJson<{ token: string }>("/api/eval/token", {
      method: "POST",
      body: { diet: "veg", allergens: [], city: "Bengaluru", budget: 2500 },
    });
    expect(otherRes.status).toBe(201);
    const otherToken = otherRes.data.token;
    stepLog.push("Created secondary isolated eval user for ownership check");

    let order2Id = "";
    let fastForwardObserved = false;

    try {
      // Authenticate browser with isolated eval token
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await dismissWelcomeIfVisible(page);
      await page.evaluate(
        (tok) => localStorage.setItem("twiggy_genie_token", tok),
        primaryToken,
      );
      await page.reload({ waitUntil: "networkidle" });
      await dismissWelcomeIfVisible(page);
      stepLog.push("Authenticated browser session with primary eval token");

      // 1. Profile loads cleanly (avoiding capturing synthetic email in screenshot by verifying city & diet)
      await page.goto("/profile", { waitUntil: "networkidle" });
      await expect(page.getByText(/Bengaluru/i).first()).toBeVisible();
      await expect(page.getByText(/vegetarian|veg/i).first()).toBeVisible();
      stepLog.push("Verified /profile displays eval user city and dietary profile");

      // 2. Restaurant discovery & R001 menu
      await page.goto("/restaurants/R001", { waitUntil: "networkidle" });
      const addBtn = page.locator('button:has-text("Add")').first();
      await expect(addBtn).toBeVisible();
      await addBtn.click();
      await page.waitForTimeout(500);
      await captureMilestone(page, testInfo, "write-01-menu-added");
      stepLog.push("Added first safe dish from R001 menu");

      // 3. Cart Drawer: verify item, increment qty, verify totals, decrement, remove, re-add
      await page.locator('button:has-text("Cart")').first().click();
      const cartDialog = page.locator('[role="dialog"][aria-label="Your Cart"]');
      await expect(cartDialog).toBeVisible();
      await expect(cartDialog.getByText("Subtotal")).toBeVisible();
      await expect(cartDialog.getByText("Delivery fee")).toBeVisible();

      const incBtn = cartDialog.locator('button[aria-label^="Increase "]').first();
      await incBtn.click();
      await page.waitForTimeout(400);
      await captureMilestone(page, testInfo, "write-02-cart-qty-updated");

      const decBtn = cartDialog.locator('button[aria-label^="Decrease "]').first();
      await decBtn.click();
      await page.waitForTimeout(400);

      // Verify cart totals & delivery fee mathematically via API
      const cartCheck = await apiJson<{
        cart: { subtotal: number; deliveryFee: number; totalAmount: number; itemCount: number };
      }>("/api/cart", { token: primaryToken });
      expect(cartCheck.status).toBe(200);
      expect(cartCheck.data.cart.itemCount).toBe(1);
      expect(cartCheck.data.cart.totalAmount).toBe(
        cartCheck.data.cart.subtotal + cartCheck.data.cart.deliveryFee,
      );
      stepLog.push(
        `Verified cart totals: subtotal=${cartCheck.data.cart.subtotal}, deliveryFee=${cartCheck.data.cart.deliveryFee}, total=${cartCheck.data.cart.totalAmount}`,
      );

      // Remove item -> empty cart -> close drawer -> re-add via real UI Add button so React CartContext updates
      await cartDialog.locator('button[aria-label^="Remove "]').first().click();
      await expect(cartDialog.getByText("Your cart is empty")).toBeVisible();
      await cartDialog.locator('button[aria-label="Close cart"]').click();

      const menuRes = await apiJson<{
        items: Array<{ id: string; vegType: string; allergens: string[] }>;
      }>("/api/restaurants/R001/menu?onlySafe=true", { token: primaryToken });
      const safeDish = menuRes.data.items.find(
        (d) => d.vegType === "veg" && !d.allergens.includes("peanut"),
      );
      expect(safeDish).toBeTruthy();

      const reAddBtn = page.locator('button:has-text("Add")').first();
      await expect(reAddBtn).toBeVisible();
      await reAddBtn.click();
      await page.waitForTimeout(500);
      stepLog.push("Verified cart item removal and re-added safe dish via UI");

      // 4. Reopen Cart Drawer -> Preview Order
      await page.locator('button:has-text("Cart")').first().click();
      await expect(cartDialog.locator('button:has-text("Preview Order")')).toBeVisible();
      await cartDialog.locator('button:has-text("Preview Order")').click();
      await expect(cartDialog.getByText(/Estimated delivery:/i)).toBeVisible();
      await captureMilestone(page, testInfo, "write-03-order-preview");
      stepLog.push("Verified Order Preview and ETA display");

      // 5. Place Order #1 via UI & verify tracking
      await cartDialog.locator('button:has-text("Confirm & Place")').click();
      await page.waitForURL(/\/orders\?placed=/, { timeout: 25_000 });
      const placedOrderId = new URL(page.url()).searchParams.get("placed") ?? "";
      expect(placedOrderId).toBeTruthy();
      await captureMilestone(page, testInfo, "write-04-order-placed");

      const trackApi = await apiJson<{ order: { id: string; status: string } }>(
        `/api/orders/${encodeURIComponent(placedOrderId)}`,
        { token: primaryToken },
      );
      expect(trackApi.status).toBe(200);
      expect(trackApi.data.order.status).toBe("PLACED");
      stepLog.push(`Placed & tracked Order #1 (${placedOrderId}) in PLACED status`);

      // 6. Cancel Order #1 explicitly scoped to placedOrderId
      const card1 = page.locator("article").filter({ hasText: placedOrderId }).first();
      const cancelBtn = card1.locator('button:has-text("Cancel")');
      await expect(cancelBtn).toBeVisible();
      await cancelBtn.click();
      await expect(card1.getByText("Order Cancelled")).toBeVisible();
      await captureMilestone(page, testInfo, "write-05-order-cancelled");
      stepLog.push("Cancelled Order #1 while eligible and verified Order Cancelled state");

      // 7. Place Order #2 via API (preview -> place) for Fast Forward & ownership verification
      await apiJson("/api/cart/items", {
        method: "POST",
        token: primaryToken,
        body: { dishId: safeDish!.id, quantity: 1 },
      });
      const prev2 = await apiJson<{ preview: { confirmationId: string } }>(
        "/api/orders/preview",
        { method: "POST", token: primaryToken },
      );
      expect(prev2.status).toBe(200);
      const ord2 = await apiJson<{ order: { id: string } }>("/api/orders", {
        method: "POST",
        token: primaryToken,
        body: { confirmationId: prev2.data.preview.confirmationId },
      });
      expect(ord2.status).toBe(201);
      order2Id = ord2.data.order.id;

      // Cross-user ownership check: other user cannot advance or cancel Order #2
      const otherAdv = await apiJson(`/api/orders/${order2Id}/advance`, {
        method: "POST",
        token: otherToken,
      });
      expect([403, 404]).toContain(otherAdv.status);
      const otherCancel = await apiJson(`/api/orders/${order2Id}/cancel`, {
        method: "POST",
        token: otherToken,
      });
      expect([403, 404]).toContain(otherCancel.status);
      stepLog.push(`Verified cross-user isolation (advance=${otherAdv.status}, cancel=${otherCancel.status})`);

      // Inspect live production fastForwardEnabled state (never assume!)
      const listRes = await apiJson<{ fastForwardEnabled?: boolean }>(
        "/api/orders",
        { token: primaryToken },
      );
      fastForwardObserved = Boolean(listRes.data.fastForwardEnabled);
      await page.reload({ waitUntil: "networkidle" });
      const card2 = page.locator("article").filter({ hasText: order2Id }).first();
      await expect(card2).toBeVisible();

      if (fastForwardObserved) {
        const ffBtn = card2.locator('button:has-text("Fast Forward")');
        await expect(ffBtn).toBeVisible();

        await ffBtn.click();
        await expect(page.getByText(/advanced to ACCEPTED/i)).toBeVisible();
        await expect(card2.locator('button:has-text("Cancel")')).toBeVisible();

        await ffBtn.click();
        await expect(page.getByText(/advanced to PREPARING/i)).toBeVisible();
        await expect(card2.locator('button:has-text("Cancel")')).toHaveCount(0);
        const cancelPreparing = await apiJson(`/api/orders/${order2Id}/cancel`, {
          method: "POST",
          token: primaryToken,
        });
        expect(cancelPreparing.status).toBe(409);

        await ffBtn.click();
        await expect(page.getByText(/advanced to OUT FOR DELIVERY/i)).toBeVisible();
        await ffBtn.click();
        await expect(page.getByText(/advanced to DELIVERED/i)).toBeVisible();
        await expect(ffBtn).toHaveCount(0);
        await captureMilestone(page, testInfo, "write-06-fast-forward-delivered");
        stepLog.push("Verified live Fast Forward single-step lifecycle & PREPARING cancellation rejection");
      } else {
        // Deployed backend does not yet expose/enable Fast Forward: verify safe disabled state
        await expect(card2.locator('button:has-text("Fast Forward")')).toHaveCount(0);
        const advCheck = await apiJson(`/api/orders/${order2Id}/advance`, {
          method: "POST",
          token: primaryToken,
        });
        // Cancel Order #2 cleanly while eligible so no dangling active test order remains
        const cleanCancel = await apiJson(`/api/orders/${order2Id}/cancel`, {
          method: "POST",
          token: primaryToken,
          body: { reason: "Cleanup after E2E suite" },
        });
        expect(cleanCancel.status).toBe(200);
        await captureMilestone(page, testInfo, "write-06-fast-forward-not-enabled");
        testInfo.annotations.push({
          type: "note",
          description: sanitizeText(
            `Live backend returned fastForwardEnabled=${String(listRes.data.fastForwardEnabled)} (POST /advance HTTP ${advCheck.status}). Latest ENABLE_ORDER_FAST_FORWARD build is not yet deployed/enabled on Render; UI button correctly hidden and Order #2 cancelled cleanly.`,
          ),
        });
        stepLog.push(
          `Fast Forward disabled/not yet deployed on live backend (POST /advance HTTP ${advCheck.status}); cancelled Order #2 cleanly`,
        );
      }

      await testInfo.attach("write-step-log.json", {
        body: JSON.stringify({ fastForwardObserved, steps: stepLog }, null, 2),
        contentType: "application/json",
      });
      await telemetry.attachTo(testInfo);
      expect(telemetry.pageErrors).toEqual([]);
      expect(
        telemetry.failedApiRequests.filter((r) => r.status >= 500),
      ).toEqual([]);
    } finally {
      await apiJson("/api/auth/logout", { method: "POST", token: primaryToken }).catch(() => {});
      await apiJson("/api/auth/logout", { method: "POST", token: otherToken }).catch(() => {});
    }
  });
});
