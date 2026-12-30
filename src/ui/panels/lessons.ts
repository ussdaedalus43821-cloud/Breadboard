// Guided lessons: a Lessons menu plus a step card. Progress checks live in
// domain/lessons.ts; this file only starts a lesson, draws the current step,
// and advances when a check passes or the learner clicks Next.

import { LESSONS, LESSON_BY_ID, type Lesson, type LessonWorld } from '../../domain/lessons';

export interface LessonHost {
  readonly start: (lesson: Lesson) => Promise<void>;
  readonly showFinished: (demo: string) => Promise<void>;
  readonly world: () => LessonWorld | null;
}

export function mountLessons(
  menu: HTMLSelectElement,
  card: HTMLElement,
  host: LessonHost,
): { start: (id: string) => Promise<void>; refresh: () => void } {
  const title = card.querySelector<HTMLElement>('[data-lesson="title"]')!;
  const progress = card.querySelector<HTMLElement>('[data-lesson="progress"]')!;
  const body = card.querySelector<HTMLElement>('[data-lesson="body"]')!;
  const status = card.querySelector<HTMLElement>('[data-lesson="status"]')!;
  const back = card.querySelector<HTMLButtonElement>('[data-lesson="back"]')!;
  const next = card.querySelector<HTMLButtonElement>('[data-lesson="next"]')!;
  const finished = card.querySelector<HTMLButtonElement>('[data-lesson="demo"]')!;
  const close = card.querySelector<HTMLButtonElement>('[data-lesson="close"]')!;

  for (const lesson of LESSONS) {
    const o = document.createElement('option');
    o.value = lesson.id;
    o.textContent = lesson.title;
    menu.append(o);
  }

  let current: Lesson | null = null;
  let index = 0;

  const world = (): LessonWorld | null => host.world();

  const stepDone = (): boolean => {
    const step = current?.steps[index];
    if (!step?.check) return true;
    const w = world();
    return !!w && step.check(w);
  };

  const render = (): void => {
    if (!current) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    const step = current.steps[index]!;
    title.textContent = current.title;
    progress.textContent = `Step ${index + 1} of ${current.steps.length}: ${step.title}`;
    body.textContent = step.body;
    const done = stepDone();
    status.textContent = step.check
      ? done
        ? 'This step looks done. Continue when you are ready.'
        : 'The board does not match this step yet.'
      : 'Read this, then continue.';
    back.disabled = index === 0;
    next.disabled = index >= current.steps.length - 1 && done;
    next.textContent = index >= current.steps.length - 1 ? 'Finish' : 'Next';
    if (index >= current.steps.length - 1 && done) {
      status.textContent = 'Lesson complete. Load the finished demo, or keep experimenting.';
    }
  };

  const start = async (id: string): Promise<void> => {
    const lesson = LESSON_BY_ID[id];
    if (!lesson) return;
    current = lesson;
    index = 0;
    menu.value = lesson.id;
    await host.start(lesson);
    render();
  };

  menu.addEventListener('change', () => {
    if (menu.value) void start(menu.value);
  });
  back.addEventListener('click', () => {
    if (index > 0) index--;
    render();
  });
  next.addEventListener('click', () => {
    if (!current) return;
    if (index < current.steps.length - 1) index++;
    else {
      current = null;
      menu.value = '';
    }
    render();
  });
  finished.addEventListener('click', () => {
    if (current) void host.showFinished(current.demo);
  });
  close.addEventListener('click', () => {
    current = null;
    menu.value = '';
    render();
  });

  render();
  return { start, refresh: render };
}
