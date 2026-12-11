import { useSyncExternalStore } from "react";

export function loadTrips() {
  // A full load on purpose: the router cache holds what was rendered for a signed-out visitor.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/trips");
}

const subscribeToNothing = () => () => {};

// False in the server render and until React has attached the form's handler.
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );
}
