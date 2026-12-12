/// <reference path="../../types/sslcommerz-lts.d.ts" />
import SSLCommerzPayment from "sslcommerz-lts";

import { isValidValId } from "./sslcommerz.val-id.ts";

/** True when both SSLCommerz credentials are present in the environment. */
export function isSslcommerzConfigured(): boolean {
  return Boolean(
    process.env.SSLCOMMERZ_STORE_ID && process.env.SSLCOMMERZ_STORE_PASS,
  );
}

export interface SslcommerzInitInput {
  /** Amount in BDT major units (taka), already converted from minor units. */
  totalAmount: number;
  tranId: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
}

/**
 * Starts a hosted SSLCommerz checkout and returns the gateway redirect URL.
 * Credentials stay server-side; nothing sensitive is logged.
 */
export async function initSslcommerzCheckout(
  input: SslcommerzInitInput,
): Promise<string> {
  const storeId = process.env.SSLCOMMERZ_STORE_ID;
  const storePassword = process.env.SSLCOMMERZ_STORE_PASS;
  if (!storeId || !storePassword) {
    throw new Error("SSLCOMMERZ_NOT_CONFIGURED");
  }

  const isLive = process.env.SSLCOMMERZ_STORE_IS_LIVE === "true";
  const sslcz = new SSLCommerzPayment(storeId, storePassword, isLive);

  const payload: Record<string, unknown> = {
    total_amount: input.totalAmount,
    currency: "BDT",
    tran_id: input.tranId,
    success_url: input.successUrl,
    fail_url: input.failUrl,
    cancel_url: input.cancelUrl,
    ipn_url: input.ipnUrl,
    shipping_method: "Courier",
    product_name: "Railway Express ticket",
    product_category: "Service",
    product_profile: "general",
    cus_name: input.customerName,
    cus_email: input.customerEmail,
    cus_add1: "Dhaka",
    cus_city: "Dhaka",
    cus_postcode: "1000",
    cus_country: "Bangladesh",
    cus_phone: input.customerPhone ?? "01711111111",
  };

  const response = await sslcz.init(payload);
  const gatewayUrl = response?.GatewayPageURL;
  if (typeof gatewayUrl !== "string" || gatewayUrl.length === 0) {
    throw new Error("SSLCOMMERZ_NO_GATEWAY_URL");
  }
  return gatewayUrl;
}

/**
 * Verifies a payment through SSLCommerz's server-to-server validation API.
 * Returns the provider's response object. Throws on missing credentials or
 * network/provider failure (callers treat this as a verification failure).
 */
export async function validateSslcommerzPayment(
  valId: string,
): Promise<Record<string, unknown>> {
  // Reject malformed ids before any outbound request is made.
  if (!isValidValId(valId)) {
    throw new Error("SSLCOMMERZ_INVALID_VAL_ID");
  }

  const storeId = process.env.SSLCOMMERZ_STORE_ID;
  const storePassword = process.env.SSLCOMMERZ_STORE_PASS;
  if (!storeId || !storePassword) {
    throw new Error("SSLCOMMERZ_NOT_CONFIGURED");
  }

  const isLive = process.env.SSLCOMMERZ_STORE_IS_LIVE === "true";
  const sslcz = new SSLCommerzPayment(storeId, storePassword, isLive);

  const response = await sslcz.validate({ val_id: valId });
  if (typeof response !== "object" || response === null) {
    throw new Error("SSLCOMMERZ_BAD_RESPONSE");
  }
  return response as Record<string, unknown>;
}