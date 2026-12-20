export interface PincodeLookupResult {
  pin: string;
  state: string;
  district: string;
  postOffices: string[];
}

/**
 * Resolves Indian State & District from a 6-digit PIN code using the public India Post API.
 * Returns null gracefully when offline, invalid, or unavailable so users can enter manually.
 */
export async function lookupIndianPincode(rawPin: string): Promise<PincodeLookupResult | null> {
  const pin = rawPin.replace(/\D/g, '').slice(0, 6);
  if (!/^[1-9][0-9]{5}$/.test(pin)) return null;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return null;

    const json = (await res.json()) as Array<{
      Status?: string;
      PostOffice?: Array<{ Name?: string; District?: string; State?: string }>;
    }>;

    const entry = json?.[0];
    if (!entry || entry.Status !== 'Success' || !Array.isArray(entry.PostOffice) || entry.PostOffice.length === 0) {
      return null;
    }

    const first = entry.PostOffice[0];
    const postOffices = Array.from(
      new Set(entry.PostOffice.map((p) => (p.Name || '').trim()).filter(Boolean)),
    ).slice(0, 12);

    return {
      pin,
      state: (first.State || '').trim(),
      district: (first.District || '').trim(),
      postOffices,
    };
  } catch {
    return null;
  }
}
