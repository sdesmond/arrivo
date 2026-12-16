import "server-only";

import { z } from "zod";
import { MapboxError, type SearchBoxAdministrativeUnitTypes } from "@mapbox/search-js-core";

/** The administrative place types a destination lookup is limited to. */
export const ADMINISTRATIVE_LOCATION_TYPES: SearchBoxAdministrativeUnitTypes[] = [
  "place",
  "locality",
  "neighborhood",
  "region",
  "country",
];

/** Longitude, latitude. */
export const mapboxCoordinates = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);

const MAPBOX_TIMEOUT_MS = 10_000;
export const PROVIDER_TIMED_OUT = "timed out";

/** A provider answered with a failure status, or with something unusable. */
export class ProviderResponseError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
  }
}

/**
 * Why a provider call failed, safe to log: never the error's message, which can carry the token, the request URL or
 * the user's query.
 */
export function describeProviderFailure(error: unknown, signal: AbortSignal): string {
  if (signal.aborted) return PROVIDER_TIMED_OUT;
  if (error instanceof MapboxError) return `HTTP ${error.statusCode}`;
  if (error instanceof ProviderResponseError && error.status !== undefined) return `HTTP ${error.status}`;
  if (error instanceof ProviderResponseError || error instanceof SyntaxError) return "unexpected response";
  return "request failed";
}

/** Runs one Mapbox request whose signal aborts after ten seconds. A failure is described, then rethrown unchanged. */
export async function withMapboxTimeout<Result>(
  request: (signal: AbortSignal) => Promise<Result>,
  onFailure: (cause: string) => void
): Promise<Result> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MAPBOX_TIMEOUT_MS);

  try {
    return await request(controller.signal);
  } catch (error) {
    onFailure(describeProviderFailure(error, controller.signal));
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
