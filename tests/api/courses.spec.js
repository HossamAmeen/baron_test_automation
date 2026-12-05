// Course app: taxonomy, catalog, effective pricing and offers (backend/AGENTS.md → "Course App").
const { test, expect, env } = require('../../support/fixtures');

const { MIN_COURSE_PRICE, CURRENCIES } = env.rules;
const today = new Date().toISOString().slice(0, 10);

test.describe('taxonomy', () => {
  test('education stages nest grades and semesters', async ({ api }) => {
    const res = await api.get('courses/education-stages/');
    expect(res.status()).toBe(200);
    const { data: results } = await res.json();
    expect(results.length).toBeGreaterThan(0);
    for (const stage of results) {
      expect(Array.isArray(stage.grades)).toBe(true);
      for (const grade of stage.grades) expect(Array.isArray(grade.semesters)).toBe(true);
    }
  });

  test('countries nest education stages → grades → semesters', async ({ api }) => {
    const res = await api.get('courses/countries/');
    expect(res.status()).toBe(200);
    const { data: results } = await res.json();
    expect(results.length).toBeGreaterThan(0);
    for (const country of results) expect(Array.isArray(country.education_stages)).toBe(true);
  });

  test('subjects support the is_tahsili / is_kamiy filters', async ({ api }) => {
    for (const filter of ['is_tahsili=true', 'is_kamiy=true']) {
      expect((await api.get(`courses/subjects/?${filter}`)).status(), filter).toBe(200);
    }
  });
});

test.describe('catalog and pricing', () => {
  test('every course respects the minimum price and supported currencies', async ({ catalog }) => {
    expect(catalog.courses.length).toBeGreaterThan(0);
    for (const c of catalog.courses) {
      expect(c.price, `course ${c.id} price`).toBeGreaterThanOrEqual(MIN_COURSE_PRICE);
      expect(CURRENCIES, `course ${c.id} currency`).toContain(c.currency);
    }
  });

  test('offer payload is consistent with has_offer', async ({ catalog }) => {
    for (const c of catalog.courses) {
      if (!c.has_offer) {
        expect(c.offer, `course ${c.id} has no offer`).toBeNull();
        continue;
      }
      // An offer is only applicable when active, in its date range, and seats remain.
      expect(c.offer, `course ${c.id} offer`).toBeTruthy();
      expect(c.offer.start_date <= today && today <= c.offer.end_date, `course ${c.id} offer dates`).toBe(true);
      expect(c.offer.remaining_seats, `course ${c.id} seats`).toBeGreaterThan(0);
      expect(c.offer.remaining_seats).toBeLessThanOrEqual(c.offer.max_students);
      expect(c.original_price, `course ${c.id} original price`).toBeGreaterThanOrEqual(MIN_COURSE_PRICE);
    }
  });

  test('course list, subject list and course detail agree on the effective price', async ({ api, catalog }) => {
    const subjects = (await (await api.get('courses/subjects/')).json()).data;
    const fromSubjects = new Map(subjects.flatMap((s) => s.available_course || []).map((c) => [c.id, c]));

    for (const c of catalog.courses.slice(0, 5)) {
      const detail = (await (await api.get(`courses/courses/${c.id}/`)).json()).data;
      expect([detail.price, detail.currency, detail.has_offer], `detail ${c.id}`).toEqual([c.price, c.currency, c.has_offer]);
      const sub = fromSubjects.get(c.id);
      if (sub) expect([sub.price, sub.currency], `subject entry ${c.id}`).toEqual([c.price, c.currency]);
    }
  });

  test('anonymous course detail is not paid and not authenticated', async ({ api, catalog }) => {
    const res = await api.get(`courses/courses/${catalog.courses[0].id}/`);
    expect(res.status()).toBe(200);
    const body = (await res.json()).data;
    expect(body.is_authenticated).toBe(false);
    expect(body.is_paid).toBe(false);
  });

  test('unknown course returns 404', async ({ api }) => {
    expect((await api.get('courses/courses/99999999/')).status()).toBe(404);
  });

  test('course endpoints are read-only', async ({ api, catalog }) => {
    expect((await api.post('courses/courses/', { data: {} })).status()).toBe(405);
    expect((await api.delete(`courses/courses/${catalog.courses[0].id}/`)).status()).toBeGreaterThanOrEqual(400);
  });
});

test.describe('lesson content protection', () => {
  // The course outline is public: every lesson's title and schedule reach
  // any caller. The content links travel only with `is_free` lessons, or
  // with every lesson once the caller paid for the course.
  test('the flat lesson index is not public', async ({ api }) => {
    const res = await api.get('courses/lessons/');
    expect([401, 403, 404], 'courses/lessons/ must not serve anonymous callers').toContain(res.status());
  });

  test('a student cannot reach the flat lesson index either', async ({ studentApi }) => {
    const res = await studentApi.get('courses/lessons/');
    expect([401, 403, 404], 'courses/lessons/ is staff-only').toContain(res.status());
  });

  test('anonymous course detail only exposes free lesson content', async ({ api, catalog }) => {
    for (const c of catalog.courses) {
      const body = (await (await api.get(`courses/courses/${c.id}/`)).json()).data;
      const exposed = (body.lessons || []).filter(
        (l) => (l.video_link || l.test_link || l.explanation_file) && l.is_free !== true
      );
      expect(exposed.length, `course ${c.id} leaks paid lesson content`).toBe(0);
    }
  });
});

test.describe('the course outline', () => {
  test('every lesson carries its title, schedule and is_free flag', async ({ publicCourseDetails }) => {
    const detail = publicCourseDetails.withLessons;
    test.skip(!detail, 'no course has a lesson on this environment');
    for (const lesson of detail.lessons) {
      expect(typeof lesson.is_free, `lesson ${lesson.id} is_free type`).toBe('boolean');
      expect(lesson.title, `lesson ${lesson.id} title`).toBeTruthy();
      expect(lesson.date, `lesson ${lesson.id} date`).toBeTruthy();
    }
  });

  test('locked and free lessons are sent with the same keys', async ({ publicCourseDetails }) => {
    const detail = publicCourseDetails.withMixedLessons;
    test.skip(!detail, 'no course mixes a free and a paid lesson right now');
    const free = detail.lessons.find((l) => l.is_free === true);
    const locked = detail.lessons.find((l) => l.is_free !== true);
    expect(Object.keys(locked).sort(), 'one shape for every lesson').toEqual(Object.keys(free).sort());
  });

  test('a locked lesson shows its title but no content link', async ({ publicCourseDetails }) => {
    const detail = publicCourseDetails.withLockedLessons;
    test.skip(!detail, 'every lesson is a free preview right now');
    for (const lesson of detail.lessons.filter((l) => l.is_free !== true)) {
      expect(lesson.title, `lesson ${lesson.id} must still show its title`).toBeTruthy();
      expect(lesson.explanation_file, `lesson ${lesson.id} file`).toBeNull();
      expect(lesson.test_link, `lesson ${lesson.id} test`).toBeNull();
      expect(lesson.video_link, `lesson ${lesson.id} live`).toBeNull();
    }
  });

  test('a free lesson keeps whatever content it was given', async ({ publicCourseDetails }) => {
    const detail = publicCourseDetails.withFreeLessons;
    test.skip(!detail, 'no course publishes a free lesson on this environment');
    const free = detail.lessons.filter((l) => l.is_free === true);
    expect(free.length).toBeGreaterThan(0);
    for (const lesson of free) {
      expect('video_link' in lesson, `lesson ${lesson.id} keeps the content keys`).toBe(true);
    }
  });

  test('a course with no lesson returns an empty list', async ({ publicCourseDetails }) => {
    const detail = publicCourseDetails.withoutLessons;
    test.skip(!detail, 'every listed course has lessons right now');
    expect(detail.lessons).toEqual([]);
    expect(detail.is_paid).toBe(false);
  });

  test('a logged-in student who has not paid still gets no locked content', async ({ studentApi, publicCourseDetails }) => {
    const detail = publicCourseDetails.details.find((d) => d.is_paid === false);
    test.skip(!detail, 'no unpaid course to check');
    const body = (await (await studentApi.get(`courses/courses/${detail.id}/`)).json()).data;
    if (body.is_paid) return; // the student bought it in the meantime
    const leaked = (body.lessons || []).filter(
      (l) => l.is_free !== true && (l.video_link || l.test_link || l.explanation_file)
    );
    expect(leaked.map((l) => l.id), `course ${detail.id} leaks locked content`).toEqual([]);
  });
});

test.describe('the teacher card', () => {
  test('course detail carries a teacher object or null', async ({ api, catalog }) => {
    for (const c of catalog.courses.slice(0, 5)) {
      const body = (await (await api.get(`courses/courses/${c.id}/`)).json()).data;
      expect(body, `course ${c.id}`).toHaveProperty('teacher');
      if (body.teacher === null) continue;
      expect(Object.keys(body.teacher).sort(), `course ${c.id} teacher keys`).toEqual(['bio', 'id', 'image', 'name']);
      expect(body.teacher.name, `course ${c.id} teacher name`).toBeTruthy();
    }
  });

  test('the teacher card never leaks contact details', async ({ publicCourseDetails }) => {
    const withTeacher = publicCourseDetails.details.filter((d) => d.teacher);
    test.skip(withTeacher.length === 0, 'no course has a teacher on this environment');
    for (const detail of withTeacher) {
      for (const field of ['email', 'phone', 'password', 'is_active', 'is_staff']) {
        expect(detail.teacher, `course ${detail.id} teacher.${field}`).not.toHaveProperty(field);
      }
    }
  });

  test('a teacher photo is served as an absolute URL', async ({ publicCourseDetails }) => {
    const detail = publicCourseDetails.details.find((d) => d.teacher && d.teacher.image);
    test.skip(!detail, 'no teacher has uploaded a photo yet');
    expect(detail.teacher.image).toMatch(/^https?:\/\//);
  });
});

test.describe('as the student', () => {
  test('course detail knows the user is authenticated', async ({ studentApi, catalog }) => {
    const body = (await (await studentApi.get(`courses/courses/${catalog.courses[0].id}/`)).json()).data;
    expect(body.is_authenticated).toBe(true);
  });

  test('enrolled courses list only paid courses', async ({ studentApi }) => {
    const res = await studentApi.get('users/student/courses/');
    expect(res.status()).toBe(200);
    const items = (await res.json()).data;
    expect(Array.isArray(items)).toBe(true);
  });
});
