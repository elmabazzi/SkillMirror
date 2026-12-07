// TEST-ONLY: shows the router's current location, so tests can check redirects.
import { useLocation } from "react-router";

export function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}
