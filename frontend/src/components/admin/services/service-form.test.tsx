import { describe, expect, it } from "vitest";

import * as retiredServiceForm from "./service-form";

describe("retired legacy service form", () => {
  it("does not export the obsolete flat-fee edit form", () => {
    expect("ServiceForm" in retiredServiceForm).toBe(false);
  });
});
