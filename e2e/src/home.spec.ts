import { test, expect } from '@playwright/test';

test.describe('Home Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('should load the home page', async ({ page }) => {
    await expect(page).toHaveURL('/');
    await expect(page.locator('app-home')).toBeVisible();
  });

  test('should display the pipeline hero with heading', async ({ page }) => {
    await expect(page.locator('.pipeline-hero')).toBeVisible();
    await expect(page.locator('.pipeline-hero h1')).toContainText('Your spec and your code');
  });

  test('should describe the whole pipeline in the hero', async ({ page }) => {
    await expect(page.locator('.hero-eyebrow')).toHaveText(/UI & API automation/);
    await expect(page.locator('.hero-tags .tag')).toContainText(['Playwright', 'TypeScript', 'Reqnroll', 'C#']);
  });

  test('should take "Try the demo" to the demo on the home page', async ({ page }) => {
    const ctaButton = page.locator('.pipeline-hero a.cta-button').first();
    await expect(ctaButton).toHaveText('Try the demo');
    await ctaButton.click();
    await expect(page.locator('app-qa-pipeline')).toBeInViewport();
  });

  test('should offer the plans to subscribe, but not the why section or skills', async ({ page }) => {
    await expect(page.locator('#plans .plan')).toHaveCount(2);
    await expect(page.locator('#plans')).toContainText('Join the waitlist');
    await expect(page.locator('.why-gate')).toHaveCount(0);
    await expect(page.locator('app-skills')).toHaveCount(0);
  });

  test('should show the QA pipeline flowchart as the first test automation project', async ({ page }) => {
    const testAutomation = page.locator('app-projects app-horizontal-card-list').nth(1);
    await expect(testAutomation.locator('img').first()).toHaveAttribute('src', /qa-pipeline\.svg$/);
  });

  test('should display the projects section', async ({ page }) => {
    await expect(page.locator('app-projects')).toBeVisible();
  });

  test('should display header and footer', async ({ page }) => {
    await expect(page.locator('.desktop-nav')).toBeVisible();
    await expect(page.locator('app-footer')).toBeVisible();
  });
});
