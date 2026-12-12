import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  AVAILABLE_MCUS,
  AVAILABLE_PERIPHERALS,
  GLOBAL_GEO_HUBS,
  buildAutonomousDeliverable,
  buildCircuitSchematic,
  computeGreatCircleRoute,
  detectCircuitFromPrompt,
  detectGeoRouteFromPrompt,
} from "@/lib/ai/alamin-ai-modules";

describe("Alamin AI clean-room workstation modules", () => {
  it("builds complete schematics, safety notes, and firmware for every MCU + peripheral pair", () => {
    for (const mcu of AVAILABLE_MCUS) {
      for (const periph of AVAILABLE_PERIPHERALS) {
        const schematic = buildCircuitSchematic(mcu.id, periph.id);
        expect(schematic.wires.length).toBeGreaterThanOrEqual(3);
        expect(schematic.safetyNotes.length).toBeGreaterThan(0);
        expect(schematic.firmwareCode.length).toBeGreaterThan(40);
        for (const wire of schematic.wires) {
          expect(schematic.peripheral.pins).toContain(wire.sourceLabel);
          expect(schematic.mcu.pins).toContain(wire.targetLabel);
        }
      }
    }
  });

  it("includes critical 3.3V ECHO voltage-divider warning when wiring HC-SR04 to ESP32", () => {
    const espUltrasonic = buildCircuitSchematic("esp32-devkit", "hc-sr04");
    expect(espUltrasonic.safetyNotes.join(" ")).toMatch(/NOT 5V-tolerant|divider/i);
  });

  it("detects natural-language circuit and geospatial intents accurately", () => {
    const circuit = detectCircuitFromPrompt("Alamin AI, how to connect DHT11 to ESP32?");
    expect(circuit.matched).toBe(true);
    expect(circuit.mcu).toBe("esp32-devkit");
    expect(circuit.peripheral).toBe("dht11");

    const geo = detectGeoRouteFromPrompt("Plot flight route from Dhaka to London on the 3D globe");
    expect(geo.matched).toBe(true);
    expect(geo.originCode).toBe("DAC");
    expect(geo.destinationCode).toBe("LHR");
  });

  it("computes realistic Haversine great-circle distance and waypoints between Dhaka and London", () => {
    expect(GLOBAL_GEO_HUBS.length).toBeGreaterThanOrEqual(8);
    const route = computeGreatCircleRoute("DAC", "LHR", 24);
    expect(route.distanceKm).toBeGreaterThan(7800);
    expect(route.distanceKm).toBeLessThan(8200);
    expect(route.estimatedFlightHours).toBeGreaterThan(9);
    expect(route.waypoints.length).toBe(25);
  });

  it("generates formula-safe CSV roadmaps and markdown deliverables", () => {
    const csvDoc = buildAutonomousDeliverable({
      format: "roadmap-csv",
      topic: "Utho Cloud Rollout",
      contextNotes: "=SUM(1,2) dangerous formula test",
    });
    expect(csvDoc.filename).toMatch(/\.csv$/);
    // Formula-injection prefix must be neutralized with leading quote
    expect(csvDoc.content).toContain("'=SUM(1,2)");

    const reportDoc = buildAutonomousDeliverable({
      format: "executive-report",
      topic: "Alamin AI Strategy",
    });
    expect(reportDoc.filename).toMatch(/\.md$/);
    expect(reportDoc.content).toContain("# Executive Brief: Alamin AI Strategy");
  });

  it("enforces RBAC authentication on POST /api/v1/admin/alamin-ai", async () => {
    vi.resetModules();
    const { POST } = await import("@/app/api/v1/admin/alamin-ai/route");
    const unauthReq = new NextRequest("http://localhost/api/v1/admin/alamin-ai", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Hello Alamin AI" }),
    });
    const res = await POST(unauthReq);
    expect(res.status).toBe(401);
  });
});
