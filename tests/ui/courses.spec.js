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
    // Scope to the specs block: the lesson outline below repeats the same
    // date string on any lesson scheduled for the course start date.
    const specs = page.locator('.course-specifications');
    await expect(specs.getByText(`${course.hours_count} ساعة`)).toBeVisible();
    await expect(specs.getByText(course.start_date)).toBeVisible();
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

// CourseLessons.vue: the course page lists every lesson's title. Free
// previews get their content buttons; the rest show a lock.
test.describe('course outline', () => {
  test('the course page lists every lesson title @responsive', async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.withLessons;
    test.skip(!detail, 'no course has a lesson on this environment');

    await page.goto(`/course/${detail.id}`);
    const section = page.locator('.course-lessons');
    await expect(section).toBeVisible();
    await expect(section.getByRole('heading', { name: /محتوى الدورة/ })).toBeVisible();
    await expect(section.locator('tbody tr')).toHaveCount(detail.lessons.length);
    await expect(section.getByText(detail.lessons[0].title, { exact: false }).first()).toBeVisible();
  });

  test('a locked lesson shows its title and a lock, never a content button', async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.withLockedLessons;
    test.skip(!detail, 'every lesson is a free preview right now');

    await page.goto(`/course/${detail.id}`);
    const lockedRows = page.locator('.course-lessons tbody tr.locked-lesson-row');
    const lockedCount = detail.lessons.filter((l) => l.is_free !== true).length;
    await expect(lockedRows).toHaveCount(lockedCount);
    await expect(lockedRows.first()).toContainText('للمشتركين');
    expect(await lockedRows.first().locator('button').count(), 'a locked row offers no content button').toBe(0);
  });

  test('a free lesson is badged and offers its content', async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.withFreeLessons;
    test.skip(!detail, 'no course publishes a free lesson on this environment');
    const free = detail.lessons.find((l) => l.is_free === true);
    test.skip(!(free.explanation_file || free.test_link || free.video_link), 'the free lesson carries no content');

    await page.goto(`/course/${detail.id}`);
    const freeRow = page.locator('.course-lessons tbody tr.free-lesson-row').first();
    await expect(freeRow).toContainText('مجاني');
    expect(await freeRow.locator('button').count()).toBeGreaterThan(0);
  });

  test('a course without lessons shows no outline', async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.withoutLessons;
    test.skip(!detail, 'every listed course has lessons right now');

    await page.goto(`/course/${detail.id}`);
    await expect(page.locator('.course-card')).toBeVisible();
    await expect(page.locator('.course-lessons')).toHaveCount(0);
  });

  test('the outline renders without console errors', async ({ page, consoleErrors, publicCourseDetails }) => {
    const detail = publicCourseDetails.withLessons || publicCourseDetails.details[0];
    test.skip(!detail, 'no course to open');

    await page.goto(`/course/${detail.id}`);
    await page.waitForLoadState('networkidle');
    expect(consoleErrors).toEqual([]);
  });
});

// CourseTeacher.vue: the teacher's photo and bio come from the teacher record.
test.describe('course teacher', () => {
  test('the course page shows the teacher name and bio @responsive', async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.details.find((d) => d.teacher);
    test.skip(!detail, 'no course has a teacher on this environment');

    await page.goto(`/course/${detail.id}`);
    const card = page.locator('.course-teacher');
    await expect(card).toBeVisible();
    await expect(card.locator('.course-teacher-name')).toHaveText(detail.teacher.name);
    if (detail.teacher.bio) {
      await expect(card.locator('.course-teacher-bio')).toHaveText(detail.teacher.bio);
    }
  });

  test("the teacher's photo loads", async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.details.find((d) => d.teacher && d.teacher.image);
    test.skip(!detail, 'no teacher has uploaded a photo yet');

    await page.goto(`/course/${detail.id}`);
    const photo = page.locator('.course-teacher-photo');
    await expect(photo).toBeVisible();
    const loaded = await photo.evaluate((img) => img.complete && img.naturalWidth > 0);
    expect(loaded, 'teacher photo is broken').toBe(true);
  });

  test('a course without a teacher shows no teacher card', async ({ page, publicCourseDetails }) => {
    const detail = publicCourseDetails.details.find((d) => d.teacher === null);
    test.skip(!detail, 'every listed course has a teacher right now');

    await page.goto(`/course/${detail.id}`);
    await expect(page.locator('.course-card')).toBeVisible();
    await expect(page.locator('.course-teacher')).toHaveCount(0);
  });
});
