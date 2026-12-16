import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

describe("Android release cleartext hardening", () => {
  it("main manifest explicitly disables cleartext traffic and references network security config", () => {
    const manifest = read("alo-android/app/src/main/AndroidManifest.xml");
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(manifest).not.toMatch(/android:usesCleartextTraffic\s*=\s*"true"/);
    expect(manifest).toContain('android:networkSecurityConfig="@xml/network_security_config"');
    expect(manifest).toContain('android:allowBackup="false"');
  });

  it("release/default network security config denies cleartext traffic", () => {
    const cfg = read("alo-android/app/src/main/res/xml/network_security_config.xml");
    expect(cfg).toContain('cleartextTrafficPermitted="false"');
    expect(cfg).not.toMatch(/cleartextTrafficPermitted\s*=\s*"true"/);
  });

  it("debug-only cleartext exception is isolated to emulator loopback hosts", () => {
    const cfg = read("alo-android/app/src/debug/res/xml/network_security_config.xml");
    expect(cfg).toContain('cleartextTrafficPermitted="true"');
    expect(cfg).toContain(">10.0.2.2<");
    expect(cfg).toContain(">localhost<");
    expect(cfg).toContain(">127.0.0.1<");
    expect(cfg).not.toMatch(/<base-config[^>]*cleartextTrafficPermitted="true"/);
  });

  it("Gradle release build does not enable cleartext and defaults to HTTPS endpoint", () => {
    const gradle = read("alo-android/app/build.gradle.kts");
    expect(gradle).toMatch(
      /buildConfigField\("String",\s*"ALO_API_BASE_URL",\s*"\\"https:\/\/[^"\\]+\\""\)/
    );
    expect(gradle).toMatch(
      /buildConfigField\("boolean",\s*"ALLOW_CLEARTEXT_DEV_ENDPOINT",\s*"false"\)/
    );
    expect(gradle).toMatch(
      /debug\s*\{[\s\S]*?buildConfigField\("boolean",\s*"ALLOW_CLEARTEXT_DEV_ENDPOINT",\s*"true"\)/
    );
    expect(gradle).toMatch(
      /release\s*\{[\s\S]*?buildConfigField\("boolean",\s*"ALLOW_CLEARTEXT_DEV_ENDPOINT",\s*"false"\)/
    );
    expect(gradle).not.toMatch(
      /release\s*\{[\s\S]*?buildConfigField\("String",\s*"ALO_API_BASE_URL",\s*"\\"http:\/\/[^"\\]+\\""\)/
    );
  });

  it("MainActivity refuses credential transmission over insecure transport", () => {
    const kt = read("alo-android/app/src/main/java/ai/alo/MainActivity.kt");
    expect(kt).toContain("Blocked credential transmission over insecure transport.");
    expect(kt).toContain("BuildConfig.ALLOW_CLEARTEXT_DEV_ENDPOINT");
    expect(kt).toContain("Release builds require HTTPS");
    expect(kt).not.toMatch(/private val base = "http:\/\//);
  });
});
