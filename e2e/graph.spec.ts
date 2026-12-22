import { expect, test } from "@playwright/test";

test("opens on a written overview, with the map of groups below @phone", async ({ page }) => {
  await page.goto("/graph");
  await expect(page.getByRole("region", { name: "Overview" })).toContainText(/people fall into \d+ groups\. The strongest is/);
  await expect(page.getByRole("list", { name: "Strong areas" }).getByRole("listitem").first()).toBeVisible();
  await expect(page.getByRole("list", { name: "Connectors" }).getByRole("listitem").first()).toBeVisible();
  await expect(page.locator("canvas").first()).toBeVisible();
});

test("opens a group from the overview, and Back closes it @phone", async ({ page }) => {
  await page.goto("/graph");
  const strongest = page.getByRole("region", { name: "Overview" }).getByRole("link").first();
  const name = await strongest.innerText();
  await strongest.click();
  await expect(page).toHaveURL(/\?group=[a-z0-9-]+$/);
  await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "People", exact: true })).toBeVisible();
  // The list shows the same group by company and event.
  await page.getByRole("tab", { name: "List" }).click();
  await expect(page.getByRole("button", { name: "All groups" })).toBeVisible();

  await page.goBack();
  await expect(page).not.toHaveURL(/group=/);
  await expect(page.getByRole("heading", { level: 2, name, exact: true })).toHaveCount(0);
});

test("says which groups a connector links, and how @phone", async ({ page }) => {
  await page.goto("/graph");
  await page.getByRole("list", { name: "Connectors" }).getByRole("button").first().click();
  await expect(page.getByRole("heading", { name: /^Links \d+ groups$/ })).toBeVisible();
  await expect(page.getByText(/^(met at|introduced you|knows|used to work|works on)/i).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Open profile" })).toBeVisible();
});

test("finds people on the map", async ({ page }) => {
  await page.goto("/graph");
  await page.getByRole("textbox", { name: /Highlight people/ }).fill("Berlin");
  await expect(page.getByRole("status")).toHaveText(/^\d+ of \d+ people$/);
  await page.getByRole("tab", { name: "List" }).click();
  await expect(page.getByText("Ravi Iyer").last()).toBeVisible();
  await page.getByRole("button", { name: "Show everyone" }).click();
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("goes from the graph to Insights and back", async ({ page }) => {
  await page.goto("/graph");
  await page.getByRole("link", { name: "Trends in Insights" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
  await page.getByRole("link", { name: "Groups on the graph" }).click();
  await expect(page.getByRole("region", { name: "Overview" })).toBeVisible();
});
