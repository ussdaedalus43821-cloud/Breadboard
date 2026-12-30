// Guided lessons: definitions, progress checks, and that the finished demos
// satisfy the last step of each build lesson.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { benchCircuit, type Circuit } from '../../src/domain/circuit/circuit';
import { applyCommand, type Command } from '../../src/domain/circuit/commands';
import { DECADE_COUNTER_CLOCKED } from '../../src/domain/demos/counter';
import { HALF_ADDER } from '../../src/domain/demos/half-adder';
import { LED_SERIES } from '../../src/domain/demos/led-series';
import { DEMOS } from '../../src/domain/demos';
import {
  LESSONS,
  LESSON_BY_ID,
  displayDigit,
  lessonProgress,
  type LessonWorld,
} from '../../src/domain/lessons';
import { Simulation } from '../../src/domain/sim/engine';

function build(base: Circuit, cmds: readonly Command[]): Circuit {
  return cmds.reduce<Circuit>((c, cmd) => {
    const r = applyCommand(c, cmd);
    if (!r.ok) throw new Error(`${JSON.stringify(cmd)}: ${r.error.message}`);
    return r.circuit;
  }, base);
}

function worldOf(circuit: Circuit, sim = new Simulation(circuit)): LessonWorld {
  return { circuit, parts: sim.result.parts, warnings: sim.result.warnings };
}

describe('guided lessons', () => {
  it('offers the three release lessons from the start dialog and the Lessons menu', () => {
    expect(LESSONS.map((l) => l.id)).toEqual(['led', 'half-adder', 'decade-counter']);
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('id="lesson-list"');
    expect(html).toContain('value="lesson:led"');
    expect(html).toContain('value="lesson:half-adder"');
    expect(html).toContain('value="lesson:decade-counter"');
  });

  it('each lesson has step-by-step electrical notes and a finished demo', () => {
    for (const lesson of LESSONS) {
      expect(lesson.steps.length).toBeGreaterThanOrEqual(4);
      expect(lesson.steps.every((s) => s.title && s.body.length > 40)).toBe(true);
      expect(lesson.demo).toBeTruthy();
    }
    expect(LESSON_BY_ID['decade-counter']?.size).toBe('full');
    expect(DEMOS['led-series']).toBe(LED_SERIES);
    expect(LESSON_BY_ID.led?.demo).toBe('led-series');
  });

  it('the LED lesson stays incomplete on an empty bench and completes on a safe series circuit', () => {
    const empty = worldOf(benchCircuit());
    expect(LESSON_BY_ID.led!.steps[1]!.check!(empty)).toBe(false);

    const lit = build(benchCircuit(), LED_SERIES.commands);
    const world = worldOf(lit);
    expect(world.parts['D1']?.lit).toBe(true);
    expect(world.parts['D1']?.milliamps).toBeGreaterThan(1);
    expect(world.parts['D1']?.milliamps).toBeLessThanOrEqual(20);
    for (const step of LESSON_BY_ID.led!.steps) {
      if (step.check) expect(step.check(world)).toBe(true);
    }
  });

  it('a bare LED across the rails does not complete the safe-light step', () => {
    const burnt = build(benchCircuit(), [
      { op: 'place', type: 'led-red', at: 'hole:a20' },
      { op: 'wire', from: 'hole:b20', to: 'rail:bottom+:16' },
      { op: 'wire', from: 'hole:b21', to: 'rail:bottom-:21' },
    ]);
    const world = worldOf(burnt);
    expect(world.warnings.some((w) => w.code === 'LED_BURNT')).toBe(true);
    expect(LESSON_BY_ID.led!.steps.at(-1)!.check!(world)).toBe(false);
  });

  it('the half-adder demo powers the chip and can light an LED', () => {
    const c = build(build(benchCircuit(), HALF_ADDER.commands), [
      { op: 'set', id: 'SW1', value: 1 },
      { op: 'set', id: 'SW2', value: 0 },
    ]);
    const sim = new Simulation(c);
    sim.step(8);
    const world = worldOf(c, sim);
    expect(world.warnings.some((w) => w.code === 'CHIP_UNPOWERED')).toBe(false);
    const last = LESSON_BY_ID['half-adder']!.steps.at(-1)!;
    expect(last.check!(world)).toBe(true);
  });

  it('the clocked decade-counter demo shows a digit on the full board', () => {
    const c = build(benchCircuit('full'), DECADE_COUNTER_CLOCKED.commands);
    const sim = new Simulation(c);
    sim.step(2);
    const world = worldOf(c, sim);
    expect(c.spec.size).toBe('full');
    expect(displayDigit(world.parts['DS1'])).toBe(0);
    for (const step of LESSON_BY_ID['decade-counter']!.steps) {
      if (step.check) expect(step.check(world)).toBe(true);
    }
    expect(lessonProgress(LESSON_BY_ID['decade-counter']!, world)).toBeGreaterThan(0);
  });
});
