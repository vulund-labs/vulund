export type CapabilityState = 'planned';

export interface Capability {
  id: string;
  label: string;
  state: CapabilityState;
}

export interface CapabilitiesDocument {
  schemaVersion: 1;
  service: string;
  capabilities: Capability[];
}

export type CapabilitiesResult =
  | {status: 'ready'; document: CapabilitiesDocument}
  | {status: 'error'; message: string};

const EXPECTED_IDS = ['step-analysis', 'dxf-analysis', 'quoting', 'nesting', 'exports'];

export function isCapabilitiesDocument(value: unknown): value is CapabilitiesDocument {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== 1 || candidate.service !== 'vulund-api') return false;
  if (!Array.isArray(candidate.capabilities)) return false;
  return candidate.capabilities.every(
    (capability) =>
      typeof capability === 'object' &&
      capability !== null &&
      typeof (capability as Capability).id === 'string' &&
      typeof (capability as Capability).label === 'string' &&
      (capability as Capability).state === 'planned',
  );
}

/** Fetches the real capabilities contract through the Vite /api proxy. */
export async function fetchCapabilities(signal?: AbortSignal): Promise<CapabilitiesResult> {
  let response: Response;
  try {
    response = await fetch('/api/v1/capabilities', {
      headers: {Accept: 'application/json'},
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return {status: 'error', message: 'The Vulund API could not be reached. Start the local API and try again.'};
  }
  if (!response.ok) {
    return {status: 'error', message: `The Vulund API answered with HTTP ${response.status}. Try again shortly.`};
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return {status: 'error', message: 'The Vulund API returned a response that is not valid JSON.'};
  }
  if (!isCapabilitiesDocument(body)) {
    return {status: 'error', message: 'The Vulund API returned an unexpected capabilities document.'};
  }
  const ids = body.capabilities.map((capability) => capability.id);
  if (ids.length !== EXPECTED_IDS.length || !EXPECTED_IDS.every((id, index) => ids[index] === id)) {
    return {status: 'error', message: 'The Vulund API reported an unknown capability list.'};
  }
  return {status: 'ready', document: body};
}
