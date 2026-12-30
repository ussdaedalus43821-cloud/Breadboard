// Guided lessons built on the same command lists as the demos. Each lesson is
// a sequence of steps with a plain-language electrical note and a progress
// check over the circuit and the latest sim result. The UI (ui/panels/lessons)
// only displays this data and runs the checks.

import { SEGMENTS_FOR_DIGIT } from './chips/sequential';
import type { Circuit } from './circuit/circuit';
import { getPartDef } from './parts/registry';
import type { PartState, SimWarning } from './sim/solver';
import type { BoardSize } from './breadboard/spec';

export interface LessonWorld {
  readonly circuit: Circuit;
  readonly parts: Readonly<Record<string, PartState>>;
  readonly warnings: readonly SimWarning[];
}

export interface LessonStep {
  readonly title: string;
  /** What to do, and why it matters electrically. */
  readonly body: string;
  /** True when this step is done. Absent: the learner advances with Next. */
  readonly check?: (world: LessonWorld) => boolean;
}

export interface Lesson {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  /** Board size the lesson is laid out for (default half). */
  readonly size?: BoardSize;
  /** Demo key that shows the finished circuit. */
  readonly demo: string;
  readonly steps: readonly LessonStep[];
}

const partsOf = (c: Circuit, kind: string) =>
  c.parts.filter((p) => getPartDef(p.type).kind === kind);

const hasType = (c: Circuit, type: string) => c.parts.some((p) => p.type === type);

const countType = (c: Circuit, type: string) => c.parts.filter((p) => p.type === type).length;

const ledStates = (world: LessonWorld) =>
  partsOf(world.circuit, 'led').map((p) => ({ id: p.id, state: world.parts[p.id] }));

const noBurntLed = (world: LessonWorld) =>
  ledStates(world).every((l) => l.state?.burnt !== true) &&
  !world.warnings.some((w) => w.code === 'LED_BURNT');

const chipPowered = (world: LessonWorld) =>
  !world.warnings.some((w) => w.code === 'CHIP_UNPOWERED');

/** Digit a common-cathode display is showing, or null if blank / not a digit. */
export function displayDigit(state: PartState | undefined): number | null {
  const lit = Object.entries(state?.segments ?? {})
    .filter(([name, s]) => s.lit && name !== 'dp')
    .map(([name]) => name)
    .sort()
    .join('');
  if (lit === '') return null;
  const d = SEGMENTS_FOR_DIGIT.findIndex((s) => [...s].sort().join('') === lit);
  return d >= 0 ? d : null;
}

const LED_LESSON: Lesson = {
  id: 'led',
  title: 'Light an LED safely',
  summary: 'A resistor limits the current so the LED lights without burning out.',
  demo: 'led-series',
  steps: [
    {
      title: 'Meet the bench',
      body: 'The red rails are already at +5 V and the blue rails at ground (0 V). Holes a–e in one numbered row are joined inside the board, and so are f–j. An LED only lets current flow one way: the anode (+) must sit toward +5 V, the cathode (−) toward ground.',
    },
    {
      title: 'Place an LED',
      body: 'Pick LED, then click a hole. The hole you click is the anode; the next hole in that row is the cathode. The board marks them + and −. Do not wire the LED straight across the rails yet: with no resistor it draws far more than its 20 mA rating and burns out.',
      check: (w) => partsOf(w.circuit, 'led').length >= 1,
    },
    {
      title: 'Add a 330 Ω resistor',
      body: 'Pick 330 Ω and click a hole. The resistor will span four holes. It does not care which way round it goes. In series with the LED it drops most of the 5 V, so only about 9 mA flows — under the LED’s 20 mA rating.',
      check: (w) => partsOf(w.circuit, 'resistor').length >= 1,
    },
    {
      title: 'Wire +5 V → resistor → LED → ground',
      body: 'Pick Wire and drag from one hole to another. A working chain is: red rail to one resistor lead, the other resistor lead to the LED anode, and the LED cathode to a blue rail. Same-row holes already share a connection, so you only wire between different rows or to a rail.',
      check: (w) => w.circuit.wires.length >= 2,
    },
    {
      title: 'Check that it lights safely',
      body: 'The LED should glow. Hover a lead: about 8–9 mA is healthy. If it stays dark, the LED may be backwards — swap the anode and cathode. If it burnt out, the warning says so: remove it, add the resistor, and place a new LED. A burnt LED stays dead until you replace it.',
      check: (w) =>
        noBurntLed(w) &&
        ledStates(w).some(
          (l) =>
            l.state?.lit === true && (l.state.milliamps ?? 0) > 1 && (l.state.milliamps ?? 0) <= 20,
        ),
    },
  ],
};

const HALF_ADDER_LESSON: Lesson = {
  id: 'half-adder',
  title: 'Build a half adder',
  summary: 'One 74HC00 adds two bits: sum is XOR, carry is AND.',
  demo: 'half-adder',
  steps: [
    {
      title: 'What a half adder does',
      body: 'Two bits A and B add to a sum bit and a carry bit. 0+0 = 0 carry 0; 0+1 or 1+0 = 1 carry 0; 1+1 = 0 carry 1. Sum is A XOR B. Carry is A AND B. A 74HC00 holds four NAND gates, and four NANDs make an XOR.',
    },
    {
      title: 'Place the 74HC00',
      body: 'Pick 74HC00 and click a hole in column e. The chip straddles the centre channel: pin 1 at the bottom-left, notch on the left, pins numbered counterclockwise. Pin 14 (top-left) is +5 V and pin 7 (bottom-right) is ground. A chip with those pins unwired is unpowered and does nothing.',
      check: (w) => hasType(w.circuit, 'chip74hc00'),
    },
    {
      title: 'Power the chip',
      body: 'Wire pin 14 to a red rail and pin 7 to a blue rail. 74HC inputs must not float: every input you use needs a firm 0 or 1. Unused inputs should be tied high or low as well.',
      check: (w) => hasType(w.circuit, 'chip74hc00') && chipPowered(w),
    },
    {
      title: 'Give A and B switches',
      body: 'An SPST switch is open or closed. Closed, it can feed +5 V into a row. Open, that row would float, so add a pull-down resistor from the input row to ground. Then the input is 0 until you close the switch. Place two switches (A and B) and two pull-downs.',
      check: (w) =>
        countType(w.circuit, 'switch-spst') >= 2 && partsOf(w.circuit, 'resistor').length >= 2,
    },
    {
      title: 'Wire the XOR and the carry',
      body: 'NAND(A, B) is high unless both inputs are 1. Feed A and B into the first NAND, then use that result with A and with B in the next two NANDs, and NAND those two outputs together: that last output is A XOR B, the sum. The first NAND is already NOT carry, so the carry LED can sit from +5 V through a resistor into that output: it lights when the NAND output is low, which is when A and B are both 1.',
      check: (w) =>
        hasType(w.circuit, 'chip74hc00') &&
        chipPowered(w) &&
        partsOf(w.circuit, 'led').length >= 2 &&
        partsOf(w.circuit, 'resistor').length >= 4 &&
        w.circuit.wires.length >= 8,
    },
    {
      title: 'Light the sum and carry LEDs safely',
      body: 'Each LED needs its own series resistor, anode toward the higher voltage. Click a switch with Select to flip it. Try 00, 01, 10 and 11. If an LED burns, replace it after you add the missing resistor. Load the half adder demo if you want the finished wiring, then come back and rebuild it yourself.',
      check: (w) =>
        noBurntLed(w) &&
        chipPowered(w) &&
        partsOf(w.circuit, 'led').length >= 2 &&
        ledStates(w).some((l) => l.state?.lit === true),
    },
  ],
};

const DECADE_LESSON: Lesson = {
  id: 'decade-counter',
  title: 'Build the decade counter',
  summary: 'Four flip-flops count 0–9, a decoder drives a 7-segment display.',
  size: 'full',
  demo: 'decade-counter-clocked',
  steps: [
    {
      title: 'What the counter is doing',
      body: 'A 74HC74 holds two bits. Each bit copies D when its clock rises, and ignores a falling clock. Tie D to Q′ (not-Q) and the bit toggles on every rising clock: that is a divide-by-two. Chain four of those and you get a 4-bit count: 0000, 0001, 0010, …',
    },
    {
      title: 'Use the full-size board',
      body: 'This circuit needs more than 30 rows, so the lesson starts on the full board. Place two 74HC74s (U1, U2), one 74HC00, one 74HC4511, and a 7-segment display. Every chip still needs pin 14 (or 16 on the 4511) at +5 V and its ground pin at 0 V. PRE′ and CLR′ on each flip-flop are active-low: tie PRE′ high so it does not preset.',
      check: (w) =>
        w.circuit.spec.size === 'full' &&
        countType(w.circuit, 'chip74hc74') >= 2 &&
        hasType(w.circuit, 'chip74hc00') &&
        hasType(w.circuit, 'chip74hc4511') &&
        hasType(w.circuit, 'display-7seg'),
    },
    {
      title: 'Reset at 10, not 16',
      body: 'A 4-bit counter would run 0–15. When the count reaches 10, bits Q1 and Q3 are both 1. NAND those two bits: the NAND output goes low, and feeding that into every CLR′ clears the flip-flops back to 0. Unused NAND inputs must be tied to ground so they do not float.',
      check: (w) =>
        countType(w.circuit, 'chip74hc74') >= 2 &&
        hasType(w.circuit, 'chip74hc00') &&
        chipPowered(w),
    },
    {
      title: 'Decode onto the display',
      body: 'The 74HC4511 turns a 4-bit number into the seven segment lines. Each segment is an LED and needs its own 330 Ω resistor. The display is common-cathode: both COM pins go to ground. Tie the 4511’s LT′ and BL′ high and LE low so it shows the live count.',
      check: (w) =>
        hasType(w.circuit, 'chip74hc4511') &&
        hasType(w.circuit, 'display-7seg') &&
        partsOf(w.circuit, 'resistor').length >= 7,
    },
    {
      title: 'Clock it and watch 0–9',
      body: 'A switch can clock the first flip-flop: it counts when you close the switch (the rising edge), not when you open it. A CLK lead is easier: it toggles 0/5 V by itself. Select the lead to change its frequency. The display should walk 0, 1, 2, … 9, 0. Load the clocked counter demo to see the finished board, then rebuild it.',
      check: (w) => {
        const display = w.circuit.parts.find((p) => p.type === 'display-7seg');
        if (!display) return false;
        return displayDigit(w.parts[display.id]) !== null && chipPowered(w) && noBurntLed(w);
      },
    },
  ],
};

export const LESSONS: readonly Lesson[] = [LED_LESSON, HALF_ADDER_LESSON, DECADE_LESSON];

export const LESSON_BY_ID: Readonly<Record<string, Lesson>> = Object.fromEntries(
  LESSONS.map((lesson) => [lesson.id, lesson]),
);

/** How many checked steps of `lesson` currently pass. */
export function lessonProgress(lesson: Lesson, world: LessonWorld): number {
  return lesson.steps.filter((step) => step.check?.(world)).length;
}
