// Test setup (vite.config.ts → test.setupFiles).
// Adds matchers such as toBeInTheDocument() and removes rendered components after each test.
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
  cleanup();
});
