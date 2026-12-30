// The first circuit in the LED lesson: +5 V → 330 Ω → LED → ground, default
// footprints only, so it can be built by hand from the palette.

import type { Demo } from './half-adder';

export const LED_SERIES: Demo = {
  title: 'LED with a 330 Ω series resistor',
  inputs: {},
  outputs: { led: 'D1' },
  commands: [
    { op: 'place', type: 'led-red', at: 'hole:a20' },
    { op: 'place', type: 'resistor', at: 'hole:c16' },
    { op: 'wire', from: 'hole:b16', to: 'rail:bottom+:16' },
    { op: 'wire', from: 'hole:b21', to: 'rail:bottom-:21' },
  ],
};
