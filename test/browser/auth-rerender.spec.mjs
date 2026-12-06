import { expect, test } from "@playwright/test";

test("unrelated React renders keep authenticated video attached and advancing", async ({
  page,
}) => {
  const manifests = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/auth-fixture/manifest.m3u8")
      manifests.push(request);
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Source / }).click();
  await page.getByRole("button", { name: "Test credential renewal" }).click();
  await expect(page.getByTestId("status")).toHaveText("ready");
  await page.getByRole("button", { name: "play", exact: true }).press("Space");
  const video = page.locator("video");
  const sample = () =>
    video.evaluate((element) => ({
      time: element.currentTime,
      src: element.currentSrc,
    }));
  await expect.poll(async () => (await sample()).time).toBeGreaterThan(1);
  const before = await sample();
  const manifestCount = manifests.length;
  expect(manifestCount).toBeGreaterThanOrEqual(2);
  await page.getByRole("button", { name: /^Source / }).click();
  await page.getByText("Custom manifest URL", { exact: true }).click();
  const input = page.getByLabel("Manifest URL");
  for (let i = 0; i < 5; i++) {
    // Updating this draft rerenders the parent without selecting a new stream.
    await input.fill(`/draft-${i}.m3u8`);
    await expect(input).toHaveValue(`/draft-${i}.m3u8`);
    const current = await sample();
    expect(current.src).toBe(before.src);
    expect(current.time).toBeGreaterThanOrEqual(before.time);
  }
  await expect
    .poll(async () => (await sample()).time)
    .toBeGreaterThan(before.time + 0.5);
  await expect(page.getByTestId("status")).toHaveText("playing");
  expect(manifests).toHaveLength(manifestCount);
});
