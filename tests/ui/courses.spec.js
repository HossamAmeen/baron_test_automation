// Course catalog and details, including offer price rendering (front/AGENTS.md → CoursePrice.vue,
// backend/AGENTS.md → "Pricing").
const { test, expect } = require('../../support/fixtures');

const CURRENCY_NAMES = { EGP: 'جنيه مصري', SAR: 'ريال سعودي' };

test.describe('courses list', () => {
  test('lists subjects with prices and opens a course @responsive', async ({ page }) => {
    await page.goto('/courses');
    const cards = page.locator('.courses-list-section .custom-card');
    await expect(cards.first()).toBeVisible();
    await expect(cards.first().locator('.course-price')).toBeVisible();

    // Available courses render a "details" link; unavailable ones a disabled "soon" button.
    const details = page.locator('.courses-list-section a[href^="/course/"]').first();
    const href = await details.getAttribute('href');
    await details.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
  });

  test('filter selects have programmatically associated labels (BUG-32)', async ({ page }) => {
    await page.goto('/courses');
    for (const id of ['filter-education-level', 'filter-grade', 'filter-term']) {
      await expect(page.locator(`label[for="${id}"]`), `label for #${id}`).toHaveCount(1);
    }
  });

  test('country tabs switch without errors', async ({ page, consoleErrors }) => {
    await page.goto('/courses');
    await page.getByRole('tab', { name: /السعودية/ }).click();
    await page.getByRole('tab', { name: /مصر/ }).click();
    await page.waitForLoadState('networkidle');
    expect(consoleErrors).toEqual([]);
  });
});

test.describe('course details', () => {
  test('shows the effective price, hours and start date', async ({ page, catalog }) => {
    const course = catalog.courses[0];
    await page.goto(`/course/${course.id}`);
    await expect(page.locator('.course-title')).toHaveText(course.name);
    await expect(page.locator('.current-price')).toHaveText(`${course.price} ${CURRENCY_NAMES[course.currency]}`);
    await expect(page.getByText(`${course.hours_count} ساعة`)).toBeVisible();
    await expect(page.getByText(course.start_date)).toBeVisible();
  });

  test('offer course shows struck-through old price and the discount badge', async ({ page, catalog }) => {
    const course = catalog.offerCourse;
    test.skip(!course, 'no course with an applicable same-currency offer right now');
    await page.goto(`/course/${course.id}`);
    await expect(page.locator('del.old-price')).toContainText(String(course.original_price));
    const percent = Math.round((1 - course.price / course.original_price) * 100);
    await expect(page.locator('.discount-badge')).toHaveText(`خصم ${percent}%`);
  });

  test('course without an offer shows no old price', async ({ page, catalog }) => {
    const course = catalog.plainCourse;
    test.skip(!course, 'every course has an offer right now');
    await page.goto(`/course/${course.id}`);
    await expect(page.locator('.current-price')).toBeVisible();
    await expect(page.locator('del.old-price')).toHaveCount(0);
    await expect(page.locator('.discount-badge')).toHaveCount(0);
  });

  test('logged-out visitors are sent to login and back @responsive', async ({ page, catalog }) => {
    const course = catalog.courses[0];
    await page.goto(`/course/${course.id}`);
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await expect(page).toHaveURL(new RegExp(`/login\\?redirect=.*course.*${course.id}`));
  });

  test('unknown course id does not crash the page', async ({ page, consoleErrors }) => {
    await page.goto('/course/99999999');
    await page.waitForLoadState('networkidle');
    expect(consoleErrors.filter((e) => e.startsWith('pageerror'))).toEqual([]);
  });

  test('unknown course id renders the 404 page, not an empty course card (BUG-23)', async ({ page }) => {
    await page.goto('/course/99999999');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
    expect(await page.locator('.course-card').count()).toBe(0);
  });
});

// FreeLessons.vue: lessons flagged `is_free` are shown on the public course
// page so a visitor can sample the course before paying.
test.describe('free lessons', () => {
  test('a course with free lessons shows them before signing up @responsive', async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.withFreeLessons;
    test.skip(!detail, 'no course publishes a free lesson on this environment');

    await page.goto(`/course/${detail.id}`);
    const section = page.locator('.free-lessons');
    await expect(section).toBeVisible();
    await expect(section.getByRole('heading', { name: /دروس مجانية/ })).toBeVisible();
    await expect(section.locator('tbody tr.free-lesson-row')).toHaveCount(detail.lessons.length);
    await expect(section.getByText(detail.lessons[0].title, { exact: false }).first()).toBeVisible();
  });

  test('a free lesson with a file offers a link to it', async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.details.find((d) =>
      (d.lessons || []).some((l) => l.explanation_file || l.test_link || l.video_link)
    );
    test.skip(!detail, 'no free lesson carries content on this environment');

    await page.goto(`/course/${detail.id}`);
    const buttons = page.locator('.free-lessons tbody button');
    expect(await buttons.count()).toBeGreaterThan(0);
  });

  test('a course without free lessons shows no free-lesson section', async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.withoutFreeLessons;
    test.skip(!detail, 'every listed course publishes a free lesson right now');

    await page.goto(`/course/${detail.id}`);
    await expect(page.locator('.course-card')).toBeVisible();
    await expect(page.locator('.free-lessons')).toHaveCount(0);
  });

  test('the free-lesson section renders without console errors', async ({ page, consoleErrors, publicCourseDetails }) => {
    const detail = publicCourseDetails.withFreeLessons || publicCourseDetails.details[0];
    test.skip(!detail, 'no course to open');

    await page.goto(`/course/${detail.id}`);
    await page.waitForLoadState('networkidle');
    expect(consoleErrors).toEqual([]);
  });
});
